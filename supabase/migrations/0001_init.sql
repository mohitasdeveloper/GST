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
