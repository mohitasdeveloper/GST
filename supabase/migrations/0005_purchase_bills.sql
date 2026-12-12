-- 0005: Purchase bills = old jewellery bought from the public. Run after 0004. Safe to re-run.
-- Money in paise, weight in milligrams, purity in basis points (91.6% = 9160). No GST on these (see README).

create table if not exists purchase_counters (fy text primary key, last_no int not null default 0);

create table if not exists purchases (
  id uuid primary key default gen_random_uuid(),
  fy text not null,
  purchase_no text not null,                           -- e.g. PB-001 (own series, restarts every financial year)
  purchase_date date not null,
  customer_id uuid references customers(id),
  -- snapshot of the seller: editing a customer later never changes an old bill
  seller_name text not null check (length(trim(seller_name)) > 0),
  seller_address text not null check (length(trim(seller_address)) > 0),
  seller_phone text,
  seller_pan text check (seller_pan is null or seller_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  id_proof_type text not null check (id_proof_type in ('aadhaar', 'voter', 'driving', 'passport', 'pan', 'other')),
  id_proof_no text not null check (length(trim(id_proof_no)) > 0),   -- Aadhaar: last 4 digits only
  subtotal_paise bigint not null,
  roundoff_paise int not null,
  total_paise bigint not null,
  payment_mode text not null check (payment_mode in ('cash', 'upi_bank', 'cheque', 'adjusted', 'mixed')),
  cash_paise bigint not null default 0,
  payment_ref text,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at timestamptz,
  revision int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (fy, purchase_no),
  check (total_paise = subtotal_paise + roundoff_paise),
  check (total_paise > 0 and total_paise % 100 = 0),
  check (total_paise <= 20000000 or seller_pan is not null),   -- PAN above Rs 2,00,000 (Income-tax Rule 114B)
  check (cash_paise >= 0 and cash_paise <= total_paise),
  check (cash_paise < 20000000),                                -- Sec 269ST: no cash of Rs 2,00,000 or more
  check ((payment_mode = 'cash' and cash_paise = total_paise)
      or (payment_mode in ('upi_bank', 'cheque', 'adjusted') and cash_paise = 0)
      or (payment_mode = 'mixed' and cash_paise > 0 and cash_paise < total_paise))
);

create table if not exists purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  sr int not null,
  item_name text not null check (length(trim(item_name)) > 0),
  metal text not null check (metal in ('gold', 'silver', 'other')),
  purity_bp int not null check (purity_bp between 1 and 10000),
  gross_wt_mg int not null check (gross_wt_mg > 0),
  less_wt_mg int not null default 0 check (less_wt_mg >= 0),   -- stones / lac / other deducted
  net_wt_mg int not null check (net_wt_mg > 0),
  fine_wt_mg int not null check (fine_wt_mg >= 0),             -- net weight x purity
  rate_basis text not null check (rate_basis in ('purity', 'pure')),   -- rate is per g of the item as tested / of 100% pure metal
  rate_paise bigint not null check (rate_paise > 0),
  amount_paise bigint not null check (amount_paise > 0),
  unique (purchase_id, sr),
  check (net_wt_mg = gross_wt_mg - less_wt_mg)
);

-- Row level security: same single-owner model as invoices. Purchase bills are NEVER public (they hold the seller's ID details).
alter table purchase_counters enable row level security;     -- no policies: only the numbering function touches it
alter table purchases enable row level security;
alter table purchase_items enable row level security;
drop policy if exists "owner read" on purchases;   create policy "owner read" on purchases for select to authenticated using (true);
drop policy if exists "owner insert" on purchases; create policy "owner insert" on purchases for insert to authenticated with check (true);
drop policy if exists "owner update" on purchases; create policy "owner update" on purchases for update to authenticated using (true) with check (true);
-- purchases cannot be deleted (no delete policy): cancel them instead
drop policy if exists "owner read" on purchase_items;   create policy "owner read" on purchase_items for select to authenticated using (true);
drop policy if exists "owner insert" on purchase_items; create policy "owner insert" on purchase_items for insert to authenticated with check (true);
drop policy if exists "owner delete" on purchase_items; create policy "owner delete" on purchase_items for delete to authenticated using (true);  -- editing replaces the items

-- Numbering: PB-<running count in the financial year>. Never goes backwards, never reuses a cancelled bill's number.
create or replace function next_purchase_no(p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fy text := fy_of(p_date);
  v_max int;
  n int;
begin
  select coalesce(max((substring(purchase_no from '(\d+)$'))::int), 0) into v_max from purchases where fy = v_fy;
  insert into purchase_counters (fy, last_no) values (v_fy, v_max + 1)
  on conflict (fy) do update set last_no = greatest(purchase_counters.last_no, v_max) + 1
  returning last_no into n;
  return 'PB-' || lpad(n::text, 3, '0');
end $$;

-- What the next number will be (does not use it up). Shown on the New Purchase screen.
create or replace function peek_purchase_no(p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_fy text := fy_of(p_date);
  v_max int;
  v_cnt int;
begin
  select coalesce(max((substring(purchase_no from '(\d+)$'))::int), 0) into v_max from purchases where fy = v_fy;
  select coalesce(last_no, 0) into v_cnt from purchase_counters where fy = v_fy;
  return 'PB-' || lpad((greatest(v_max, v_cnt) + 1)::text, 3, '0');
end $$;

create or replace function create_purchase(p_purchase jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_purchase->>'purchase_date')::date;
  v_no text;
  v_id uuid;
  v_items_total bigint;
begin
  v_no := next_purchase_no(v_date);

  insert into purchases (fy, purchase_no, purchase_date, customer_id, seller_name, seller_address, seller_phone, seller_pan,
    id_proof_type, id_proof_no, subtotal_paise, roundoff_paise, total_paise, payment_mode, cash_paise, payment_ref)
  values (fy_of(v_date), v_no, v_date, nullif(p_purchase->>'customer_id', '')::uuid,
    p_purchase->>'seller_name', p_purchase->>'seller_address', nullif(p_purchase->>'seller_phone', ''), nullif(p_purchase->>'seller_pan', ''),
    p_purchase->>'id_proof_type', p_purchase->>'id_proof_no',
    (p_purchase->>'subtotal_paise')::bigint, (p_purchase->>'roundoff_paise')::int, (p_purchase->>'total_paise')::bigint,
    p_purchase->>'payment_mode', (p_purchase->>'cash_paise')::bigint, nullif(p_purchase->>'payment_ref', ''))
  returning id into v_id;

  insert into purchase_items (purchase_id, sr, item_name, metal, purity_bp, gross_wt_mg, less_wt_mg, net_wt_mg, fine_wt_mg,
    rate_basis, rate_paise, amount_paise)
  select v_id, r.sr, r.item_name, r.metal, r.purity_bp, r.gross_wt_mg, r.less_wt_mg, r.net_wt_mg, r.fine_wt_mg,
    r.rate_basis, r.rate_paise, r.amount_paise
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, metal text, purity_bp int, gross_wt_mg int, less_wt_mg int,
    net_wt_mg int, fine_wt_mg int, rate_basis text, rate_paise bigint, amount_paise bigint);

  select coalesce(sum(amount_paise), 0) into v_items_total from purchase_items where purchase_id = v_id;
  if v_items_total <> (p_purchase->>'subtotal_paise')::bigint then
    raise exception 'Purchase total does not match items';
  end if;
  return jsonb_build_object('id', v_id, 'purchase_no', v_no);
end $$;

-- Edit: the number and financial year never change. Cancelled bills cannot be edited.
create or replace function update_purchase(p_id uuid, p_purchase jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_purchase->>'purchase_date')::date;
  v_status text;
  v_no text;
  v_fy text;
  v_items_total bigint;
begin
  select status, purchase_no, fy into v_status, v_no, v_fy from purchases where id = p_id for update;
  if not found then raise exception 'Purchase bill not found'; end if;
  if v_status <> 'active' then raise exception 'Cancelled purchase bills cannot be edited'; end if;
  if fy_of(v_date) <> v_fy then raise exception 'Date must stay inside the financial year of bill %', v_no; end if;

  update purchases set
    purchase_date = v_date,
    customer_id = nullif(p_purchase->>'customer_id', '')::uuid,
    seller_name = p_purchase->>'seller_name',
    seller_address = p_purchase->>'seller_address',
    seller_phone = nullif(p_purchase->>'seller_phone', ''),
    seller_pan = nullif(p_purchase->>'seller_pan', ''),
    id_proof_type = p_purchase->>'id_proof_type',
    id_proof_no = p_purchase->>'id_proof_no',
    subtotal_paise = (p_purchase->>'subtotal_paise')::bigint,
    roundoff_paise = (p_purchase->>'roundoff_paise')::int,
    total_paise = (p_purchase->>'total_paise')::bigint,
    payment_mode = p_purchase->>'payment_mode',
    cash_paise = (p_purchase->>'cash_paise')::bigint,
    payment_ref = nullif(p_purchase->>'payment_ref', ''),
    revision = revision + 1,
    updated_at = now()
  where id = p_id;

  delete from purchase_items where purchase_id = p_id;
  insert into purchase_items (purchase_id, sr, item_name, metal, purity_bp, gross_wt_mg, less_wt_mg, net_wt_mg, fine_wt_mg,
    rate_basis, rate_paise, amount_paise)
  select p_id, r.sr, r.item_name, r.metal, r.purity_bp, r.gross_wt_mg, r.less_wt_mg, r.net_wt_mg, r.fine_wt_mg,
    r.rate_basis, r.rate_paise, r.amount_paise
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, metal text, purity_bp int, gross_wt_mg int, less_wt_mg int,
    net_wt_mg int, fine_wt_mg int, rate_basis text, rate_paise bigint, amount_paise bigint);

  select coalesce(sum(amount_paise), 0) into v_items_total from purchase_items where purchase_id = p_id;
  if v_items_total <> (p_purchase->>'subtotal_paise')::bigint then
    raise exception 'Purchase total does not match items';
  end if;
  return jsonb_build_object('id', p_id, 'purchase_no', v_no);
end $$;

revoke execute on function next_purchase_no(date), peek_purchase_no(date), create_purchase(jsonb, jsonb), update_purchase(uuid, jsonb, jsonb) from public, anon;
grant execute on function next_purchase_no(date), peek_purchase_no(date), create_purchase(jsonb, jsonb), update_purchase(uuid, jsonb, jsonb) to authenticated;
