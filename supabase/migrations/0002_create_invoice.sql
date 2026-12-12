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
