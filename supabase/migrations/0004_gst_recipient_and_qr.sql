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
