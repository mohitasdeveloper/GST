-- ============================================================================================
-- Laxmi Jewellers - COMPLETE database setup in ONE file (= migrations 0001 + 0002 + 0003 + 0004 + 0005 + 0006).
-- Use this on a NEW / EMPTY Supabase project: open SQL Editor, paste ALL of it, press Run, once.
-- Do NOT use it on a project that already has these tables (then run only the newest migrations - see README).
-- ============================================================================================

-- ################################ 0001_init ################################
-- Laxmi Jewellers - GST invoicing. Money in paise, weight in milligrams.

create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  address text not null check (length(trim(address)) > 0),   -- mandatory
  phone text,
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- one running counter per financial year (resets every FY)
create table invoice_counters (fy text primary key, last_no int not null default 0);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  fy text not null,
  invoice_no text not null,                      -- e.g. Q4-025
  invoice_date date not null,
  customer_id uuid references customers(id),
  -- snapshot: editing a customer later never changes an old bill
  customer_name text not null,
  customer_address text not null check (length(trim(customer_address)) > 0),
  customer_phone text,
  customer_pan text check (customer_pan is null or customer_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  taxable_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  roundoff_paise int not null,
  total_paise bigint not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (fy, invoice_no),
  check (total_paise = taxable_paise + cgst_paise + sgst_paise + roundoff_paise),
  check (total_paise % 100 = 0),
  check (total_paise <= 20000000 or customer_pan is not null)   -- PAN mandatory above Rs 2,00,000
);

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  sr int not null,
  item_name text not null default '',            -- e.g. RING (particulars = METAL + name + purity)
  particulars text not null,                     -- e.g. GOLD RING 91.6
  metal text not null default 'gold' check (metal in ('gold', 'silver', 'other')),
  purity text,
  hsn text not null default '7113',
  gross_wt_mg int not null check (gross_wt_mg >= 0),
  net_wt_mg int not null check (net_wt_mg >= 0),
  rate_paise bigint not null,
  taxable_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  amount_paise bigint not null,
  input_mode text not null check (input_mode in ('weight_rate', 'total_weight', 'total_rate')),
  unique (invoice_id, sr)
);

-- atomic, gap-free numbering: Q<FY quarter>-<running count in FY>
create or replace function next_invoice_no(p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare
  m int := extract(month from p_date)::int;
  y int := extract(year from p_date)::int;
  s int := case when m >= 4 then y else y - 1 end;
  v_fy text := s::text || '-' || lpad(((s + 1) % 100)::text, 2, '0');
  q int := case when m >= 10 then 3 when m >= 7 then 2 when m >= 4 then 1 else 4 end;
  n int;
begin
  insert into invoice_counters (fy, last_no) values (v_fy, 1)
  on conflict (fy) do update set last_no = invoice_counters.last_no + 1
  returning last_no into n;
  return 'Q' || q || '-' || lpad(n::text, 3, '0');
end $$;
revoke execute on function next_invoice_no(date) from public, anon;
grant execute on function next_invoice_no(date) to authenticated;

-- Row level security: single owner login. Turn OFF public sign-ups in Supabase Auth settings.
alter table customers enable row level security;
alter table invoices enable row level security;
alter table invoice_items enable row level security;
alter table invoice_counters enable row level security;   -- no policies: only the function touches it

create policy "owner all" on customers for all to authenticated using (true) with check (true);
-- invoices cannot be deleted (no delete policy): cancel them via status instead
create policy "owner read" on invoices for select to authenticated using (true);
create policy "owner insert" on invoices for insert to authenticated with check (true);
create policy "owner update" on invoices for update to authenticated using (true) with check (true);
create policy "owner read" on invoice_items for select to authenticated using (true);
create policy "owner insert" on invoice_items for insert to authenticated with check (true);

-- ################################ 0002_create_invoice ################################
-- Saves an invoice + its items in ONE transaction, so a failed save never burns an invoice number.
create or replace function fy_of(d date) returns text language sql immutable as $$
  select s::text || '-' || lpad(((s + 1) % 100)::text, 2, '0')
  from (select case when extract(month from d) >= 4 then extract(year from d)::int
                    else extract(year from d)::int - 1 end as s) t
$$;

create or replace function create_invoice(p_invoice jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_invoice->>'invoice_date')::date;
  v_no text;
  v_id uuid;
  v_items_total bigint;
begin
  v_no := next_invoice_no(v_date);

  insert into invoices (fy, invoice_no, invoice_date, customer_id, customer_name, customer_address,
    customer_phone, customer_pan, taxable_paise, cgst_paise, sgst_paise, roundoff_paise, total_paise)
  values (fy_of(v_date), v_no, v_date, nullif(p_invoice->>'customer_id', '')::uuid,
    p_invoice->>'customer_name', p_invoice->>'customer_address',
    nullif(p_invoice->>'customer_phone', ''), nullif(p_invoice->>'customer_pan', ''),
    (p_invoice->>'taxable_paise')::bigint, (p_invoice->>'cgst_paise')::bigint,
    (p_invoice->>'sgst_paise')::bigint, (p_invoice->>'roundoff_paise')::int,
    (p_invoice->>'total_paise')::bigint)
  returning id into v_id;

  insert into invoice_items (invoice_id, sr, item_name, particulars, metal, purity, hsn, gross_wt_mg,
    net_wt_mg, rate_paise, taxable_paise, cgst_paise, sgst_paise, amount_paise, input_mode)
  select v_id, r.sr, coalesce(r.item_name, ''), r.particulars, r.metal, r.purity, r.hsn, r.gross_wt_mg,
    r.net_wt_mg, r.rate_paise, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.amount_paise, r.input_mode
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, particulars text, metal text, purity text,
    hsn text, gross_wt_mg int, net_wt_mg int, rate_paise bigint, taxable_paise bigint, cgst_paise bigint,
    sgst_paise bigint, amount_paise bigint, input_mode text);

  select coalesce(sum(amount_paise), 0) into v_items_total from invoice_items where invoice_id = v_id;
  if v_items_total + (p_invoice->>'roundoff_paise')::bigint <> (p_invoice->>'total_paise')::bigint then
    raise exception 'Invoice total does not match items';
  end if;

  return jsonb_build_object('id', v_id, 'invoice_no', v_no);
end $$;

revoke execute on function create_invoice(jsonb, jsonb) from public, anon;
grant execute on function create_invoice(jsonb, jsonb) to authenticated;

-- ################################ 0003_edit_and_numbering ################################
-- 1) Edit support + exact input storage   2) numbering that can never go backwards   3) next-number preview

alter table invoices add column if not exists revision int not null default 0;      -- +1 on every edit
alter table invoices add column if not exists updated_at timestamptz;
alter table invoice_items add column if not exists inputs jsonb;                    -- what was typed: {netWtMg, ratePaise, amountPaise}

-- editing replaces an invoice's items (invoices themselves still cannot be deleted)
drop policy if exists "owner delete" on invoice_items;
create policy "owner delete" on invoice_items for delete to authenticated using (true);

create or replace function quarter_of(d date) returns int language sql immutable as $$
  select case when extract(month from d) >= 10 then 3 when extract(month from d) >= 7 then 2
              when extract(month from d) >= 4 then 1 else 4 end
$$;

-- Next number = (highest number already used in that FY, or the counter if higher) + 1.
create or replace function next_invoice_no(p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fy text := fy_of(p_date);
  v_max int;
  n int;
begin
  select coalesce(max((substring(invoice_no from '(\d+)$'))::int), 0) into v_max from invoices where fy = v_fy;
  insert into invoice_counters (fy, last_no) values (v_fy, v_max + 1)
  on conflict (fy) do update set last_no = greatest(invoice_counters.last_no, v_max) + 1
  returning last_no into n;
  return 'Q' || quarter_of(p_date) || '-' || lpad(n::text, 3, '0');
end $$;

-- What the next invoice number will be (does not use it up). Shown on the New Invoice screen.
create or replace function peek_invoice_no(p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_fy text := fy_of(p_date);
  v_max int;
  v_cnt int;
begin
  select coalesce(max((substring(invoice_no from '(\d+)$'))::int), 0) into v_max from invoices where fy = v_fy;
  select coalesce(last_no, 0) into v_cnt from invoice_counters where fy = v_fy;
  return 'Q' || quarter_of(p_date) || '-' || lpad((greatest(v_max, v_cnt) + 1)::text, 3, '0');
end $$;
revoke execute on function next_invoice_no(date), peek_invoice_no(date) from public, anon;
grant execute on function next_invoice_no(date), peek_invoice_no(date) to authenticated;

-- create_invoice (replaces 0002's version: now also stores the typed inputs)
create or replace function create_invoice(p_invoice jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_invoice->>'invoice_date')::date;
  v_no text;
  v_id uuid;
  v_items_total bigint;
begin
  v_no := next_invoice_no(v_date);

  insert into invoices (fy, invoice_no, invoice_date, customer_id, customer_name, customer_address,
    customer_phone, customer_pan, taxable_paise, cgst_paise, sgst_paise, roundoff_paise, total_paise)
  values (fy_of(v_date), v_no, v_date, nullif(p_invoice->>'customer_id', '')::uuid,
    p_invoice->>'customer_name', p_invoice->>'customer_address',
    nullif(p_invoice->>'customer_phone', ''), nullif(p_invoice->>'customer_pan', ''),
    (p_invoice->>'taxable_paise')::bigint, (p_invoice->>'cgst_paise')::bigint,
    (p_invoice->>'sgst_paise')::bigint, (p_invoice->>'roundoff_paise')::int,
    (p_invoice->>'total_paise')::bigint)
  returning id into v_id;

  insert into invoice_items (invoice_id, sr, item_name, particulars, metal, purity, hsn, gross_wt_mg,
    net_wt_mg, rate_paise, taxable_paise, cgst_paise, sgst_paise, amount_paise, input_mode, inputs)
  select v_id, r.sr, coalesce(r.item_name, ''), r.particulars, r.metal, r.purity, r.hsn, r.gross_wt_mg,
    r.net_wt_mg, r.rate_paise, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.amount_paise, r.input_mode, r.inputs
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, particulars text, metal text, purity text,
    hsn text, gross_wt_mg int, net_wt_mg int, rate_paise bigint, taxable_paise bigint, cgst_paise bigint,
    sgst_paise bigint, amount_paise bigint, input_mode text, inputs jsonb);

  select coalesce(sum(amount_paise), 0) into v_items_total from invoice_items where invoice_id = v_id;
  if v_items_total + (p_invoice->>'roundoff_paise')::bigint <> (p_invoice->>'total_paise')::bigint then
    raise exception 'Invoice total does not match items';
  end if;
  return jsonb_build_object('id', v_id, 'invoice_no', v_no);
end $$;

-- Edit an invoice in place: the number and FY never change; the date must stay in the same quarter.
create or replace function update_invoice(p_id uuid, p_invoice jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_invoice->>'invoice_date')::date;
  v_status text;
  v_no text;
  v_fy text;
  v_items_total bigint;
begin
  select status, invoice_no, fy into v_status, v_no, v_fy from invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if v_status <> 'active' then raise exception 'Cancelled invoices cannot be edited'; end if;
  if fy_of(v_date) <> v_fy or 'Q' || quarter_of(v_date) <> split_part(v_no, '-', 1) then
    raise exception 'Date must stay inside the quarter of invoice %', v_no;
  end if;

  update invoices set
    invoice_date = v_date,
    customer_id = nullif(p_invoice->>'customer_id', '')::uuid,
    customer_name = p_invoice->>'customer_name',
    customer_address = p_invoice->>'customer_address',
    customer_phone = nullif(p_invoice->>'customer_phone', ''),
    customer_pan = nullif(p_invoice->>'customer_pan', ''),
    taxable_paise = (p_invoice->>'taxable_paise')::bigint,
    cgst_paise = (p_invoice->>'cgst_paise')::bigint,
    sgst_paise = (p_invoice->>'sgst_paise')::bigint,
    roundoff_paise = (p_invoice->>'roundoff_paise')::int,
    total_paise = (p_invoice->>'total_paise')::bigint,
    revision = revision + 1,
    updated_at = now()
  where id = p_id;

  delete from invoice_items where invoice_id = p_id;
  insert into invoice_items (invoice_id, sr, item_name, particulars, metal, purity, hsn, gross_wt_mg,
    net_wt_mg, rate_paise, taxable_paise, cgst_paise, sgst_paise, amount_paise, input_mode, inputs)
  select p_id, r.sr, coalesce(r.item_name, ''), r.particulars, r.metal, r.purity, r.hsn, r.gross_wt_mg,
    r.net_wt_mg, r.rate_paise, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.amount_paise, r.input_mode, r.inputs
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, particulars text, metal text, purity text,
    hsn text, gross_wt_mg int, net_wt_mg int, rate_paise bigint, taxable_paise bigint, cgst_paise bigint,
    sgst_paise bigint, amount_paise bigint, input_mode text, inputs jsonb);

  select coalesce(sum(amount_paise), 0) into v_items_total from invoice_items where invoice_id = p_id;
  if v_items_total + (p_invoice->>'roundoff_paise')::bigint <> (p_invoice->>'total_paise')::bigint then
    raise exception 'Invoice total does not match items';
  end if;
  return jsonb_build_object('id', p_id, 'invoice_no', v_no);
end $$;

revoke execute on function create_invoice(jsonb, jsonb), update_invoice(uuid, jsonb, jsonb) from public, anon;
grant execute on function create_invoice(jsonb, jsonb), update_invoice(uuid, jsonb, jsonb) to authenticated;

-- ################################ 0004_gst_recipient_and_qr ################################
-- 0004: GST recipient details (Rule 46) + the random token behind the QR code on every bill.
-- Run this in the Supabase SQL editor AFTER 0003 and BEFORE deploying the matching app version. Safe to re-run.

-- 1) Recipient GSTIN (registered buyers) and recipient State code (unregistered buyers of Rs 50,000+) --------
alter table customers add column if not exists gstin text
  check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
alter table customers add column if not exists state_code text not null default '27'
  check (state_code ~ '^[0-9]{2}$');

-- snapshot on the invoice (editing a customer later never changes an old bill)
alter table invoices add column if not exists customer_gstin text
  check (customer_gstin is null or customer_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
alter table invoices add column if not exists customer_state_code text not null default '27'
  check (customer_state_code ~ '^[0-9]{2}$');

-- 2) Random public token (122 random bits) printed inside the QR code as  https://<site>/b/<token> ---------------
-- Existing invoices get their own token too (a volatile default is evaluated once per row).
alter table invoices add column if not exists public_token text not null
  default replace(gen_random_uuid()::text, '-', '')
  check (public_token ~ '^[0-9a-f]{32}$');
create unique index if not exists invoices_public_token_key on invoices (public_token);

-- create_invoice: now also stores the recipient GSTIN + state (replaces 0003's version)
create or replace function create_invoice(p_invoice jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_invoice->>'invoice_date')::date;
  v_no text;
  v_id uuid;
  v_items_total bigint;
begin
  v_no := next_invoice_no(v_date);

  insert into invoices (fy, invoice_no, invoice_date, customer_id, customer_name, customer_address,
    customer_phone, customer_pan, customer_gstin, customer_state_code,
    taxable_paise, cgst_paise, sgst_paise, roundoff_paise, total_paise)
  values (fy_of(v_date), v_no, v_date, nullif(p_invoice->>'customer_id', '')::uuid,
    p_invoice->>'customer_name', p_invoice->>'customer_address',
    nullif(p_invoice->>'customer_phone', ''), nullif(p_invoice->>'customer_pan', ''),
    nullif(p_invoice->>'customer_gstin', ''), coalesce(nullif(p_invoice->>'customer_state_code', ''), '27'),
    (p_invoice->>'taxable_paise')::bigint, (p_invoice->>'cgst_paise')::bigint,
    (p_invoice->>'sgst_paise')::bigint, (p_invoice->>'roundoff_paise')::int,
    (p_invoice->>'total_paise')::bigint)
  returning id into v_id;

  insert into invoice_items (invoice_id, sr, item_name, particulars, metal, purity, hsn, gross_wt_mg,
    net_wt_mg, rate_paise, taxable_paise, cgst_paise, sgst_paise, amount_paise, input_mode, inputs)
  select v_id, r.sr, coalesce(r.item_name, ''), r.particulars, r.metal, r.purity, r.hsn, r.gross_wt_mg,
    r.net_wt_mg, r.rate_paise, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.amount_paise, r.input_mode, r.inputs
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, particulars text, metal text, purity text,
    hsn text, gross_wt_mg int, net_wt_mg int, rate_paise bigint, taxable_paise bigint, cgst_paise bigint,
    sgst_paise bigint, amount_paise bigint, input_mode text, inputs jsonb);

  select coalesce(sum(amount_paise), 0) into v_items_total from invoice_items where invoice_id = v_id;
  if v_items_total + (p_invoice->>'roundoff_paise')::bigint <> (p_invoice->>'total_paise')::bigint then
    raise exception 'Invoice total does not match items';
  end if;
  return jsonb_build_object('id', v_id, 'invoice_no', v_no);
end $$;

-- update_invoice: now also refreshes the recipient GSTIN + state. The number, FY and public_token never change,
-- so a QR code already printed on a bill keeps working (and shows the latest, corrected PDF).
create or replace function update_invoice(p_id uuid, p_invoice jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_date date := (p_invoice->>'invoice_date')::date;
  v_status text;
  v_no text;
  v_fy text;
  v_items_total bigint;
begin
  select status, invoice_no, fy into v_status, v_no, v_fy from invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if v_status <> 'active' then raise exception 'Cancelled invoices cannot be edited'; end if;
  if fy_of(v_date) <> v_fy or 'Q' || quarter_of(v_date) <> split_part(v_no, '-', 1) then
    raise exception 'Date must stay inside the quarter of invoice %', v_no;
  end if;

  update invoices set
    invoice_date = v_date,
    customer_id = nullif(p_invoice->>'customer_id', '')::uuid,
    customer_name = p_invoice->>'customer_name',
    customer_address = p_invoice->>'customer_address',
    customer_phone = nullif(p_invoice->>'customer_phone', ''),
    customer_pan = nullif(p_invoice->>'customer_pan', ''),
    customer_gstin = nullif(p_invoice->>'customer_gstin', ''),
    customer_state_code = coalesce(nullif(p_invoice->>'customer_state_code', ''), '27'),
    taxable_paise = (p_invoice->>'taxable_paise')::bigint,
    cgst_paise = (p_invoice->>'cgst_paise')::bigint,
    sgst_paise = (p_invoice->>'sgst_paise')::bigint,
    roundoff_paise = (p_invoice->>'roundoff_paise')::int,
    total_paise = (p_invoice->>'total_paise')::bigint,
    revision = revision + 1,
    updated_at = now()
  where id = p_id;

  delete from invoice_items where invoice_id = p_id;
  insert into invoice_items (invoice_id, sr, item_name, particulars, metal, purity, hsn, gross_wt_mg,
    net_wt_mg, rate_paise, taxable_paise, cgst_paise, sgst_paise, amount_paise, input_mode, inputs)
  select p_id, r.sr, coalesce(r.item_name, ''), r.particulars, r.metal, r.purity, r.hsn, r.gross_wt_mg,
    r.net_wt_mg, r.rate_paise, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.amount_paise, r.input_mode, r.inputs
  from jsonb_to_recordset(p_items) as r(sr int, item_name text, particulars text, metal text, purity text,
    hsn text, gross_wt_mg int, net_wt_mg int, rate_paise bigint, taxable_paise bigint, cgst_paise bigint,
    sgst_paise bigint, amount_paise bigint, input_mode text, inputs jsonb);

  select coalesce(sum(amount_paise), 0) into v_items_total from invoice_items where invoice_id = p_id;
  if v_items_total + (p_invoice->>'roundoff_paise')::bigint <> (p_invoice->>'total_paise')::bigint then
    raise exception 'Invoice total does not match items';
  end if;
  return jsonb_build_object('id', p_id, 'invoice_no', v_no);
end $$;

revoke execute on function create_invoice(jsonb, jsonb), update_invoice(uuid, jsonb, jsonb) from public, anon;
grant execute on function create_invoice(jsonb, jsonb), update_invoice(uuid, jsonb, jsonb) to authenticated;

-- 3) What the QR code opens (called WITHOUT login) ------------------------------------------------------------
-- The ONLY door for the public: it returns the printed fields of ONE invoice, and only to someone who holds its
-- random token. The tables themselves stay closed to anonymous users (row level security, no anon policy).
create or replace function get_invoice_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'invoice_no', i.invoice_no, 'invoice_date', i.invoice_date, 'status', i.status, 'revision', i.revision,
    'customer_name', i.customer_name, 'customer_address', i.customer_address, 'customer_pan', i.customer_pan,
    'customer_gstin', i.customer_gstin, 'customer_state_code', i.customer_state_code,
    'taxable_paise', i.taxable_paise, 'cgst_paise', i.cgst_paise, 'sgst_paise', i.sgst_paise,
    'roundoff_paise', i.roundoff_paise, 'total_paise', i.total_paise,
    'invoice_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sr', t.sr, 'particulars', t.particulars, 'hsn', t.hsn, 'gross_wt_mg', t.gross_wt_mg, 'net_wt_mg', t.net_wt_mg,
        'rate_paise', t.rate_paise, 'taxable_paise', t.taxable_paise, 'cgst_paise', t.cgst_paise,
        'sgst_paise', t.sgst_paise, 'amount_paise', t.amount_paise) order by t.sr)
      from invoice_items t where t.invoice_id = i.id), '[]'::jsonb))
  from invoices i
  where p_token ~ '^[0-9a-f]{32}$' and i.public_token = p_token
$$;
revoke all on function get_invoice_by_token(text) from public;
grant execute on function get_invoice_by_token(text) to anon, authenticated;

-- ################################ 0005_purchase_bills ################################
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

-- ################################ 0006_purchase_deduction ################################
-- 0006: Optional deduction line on purchase bills (melting / testing / refining charges). Run after 0005. Safe to re-run.
-- subtotal_paise stays the SUM OF THE ITEMS. Bill total = subtotal - deduction + round off (whole rupees).

alter table purchases add column if not exists deduction_paise bigint not null default 0 check (deduction_paise >= 0);
alter table purchases add column if not exists deduction_label text;

-- the old rule "total = subtotal + round off" becomes "total = subtotal - deduction + round off"
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'purchases'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%subtotal_paise + roundoff_paise%'
  loop
    execute format('alter table purchases drop constraint %I', c.conname);
  end loop;
end $$;
alter table purchases drop constraint if exists purchases_total_check;
alter table purchases add constraint purchases_total_check check (total_paise = subtotal_paise - deduction_paise + roundoff_paise);
alter table purchases drop constraint if exists purchases_deduction_check;
alter table purchases add constraint purchases_deduction_check check (deduction_paise < subtotal_paise);

-- create / edit now carry the deduction (replace 0005's versions)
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
    id_proof_type, id_proof_no, subtotal_paise, roundoff_paise, total_paise, payment_mode, cash_paise, payment_ref,
    deduction_paise, deduction_label)
  values (fy_of(v_date), v_no, v_date, nullif(p_purchase->>'customer_id', '')::uuid,
    p_purchase->>'seller_name', p_purchase->>'seller_address', nullif(p_purchase->>'seller_phone', ''), nullif(p_purchase->>'seller_pan', ''),
    p_purchase->>'id_proof_type', p_purchase->>'id_proof_no',
    (p_purchase->>'subtotal_paise')::bigint, (p_purchase->>'roundoff_paise')::int, (p_purchase->>'total_paise')::bigint,
    p_purchase->>'payment_mode', (p_purchase->>'cash_paise')::bigint, nullif(p_purchase->>'payment_ref', ''),
    coalesce((p_purchase->>'deduction_paise')::bigint, 0), nullif(p_purchase->>'deduction_label', ''))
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
    deduction_paise = coalesce((p_purchase->>'deduction_paise')::bigint, 0),
    deduction_label = nullif(p_purchase->>'deduction_label', ''),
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

revoke execute on function create_purchase(jsonb, jsonb), update_purchase(uuid, jsonb, jsonb) from public, anon;
grant execute on function create_purchase(jsonb, jsonb), update_purchase(uuid, jsonb, jsonb) to authenticated;
