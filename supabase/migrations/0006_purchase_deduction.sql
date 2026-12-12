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
