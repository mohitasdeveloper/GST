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
