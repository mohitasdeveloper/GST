import { notFound, redirect } from 'next/navigation';
import PurchaseForm from '@/components/PurchaseForm';
import { fyRange } from '@/lib/fy';
import { purchaseRowToFormItem } from '@/lib/purchase-form';
import type { IdType, PaymentMode } from '@/lib/purchase-meta';
import { createClient } from '@/lib/supabase/server';
import { CUSTOMER_COLS, type Customer } from '@/lib/types';
import { formatUnits } from '@/lib/num';

export const dynamic = 'force-dynamic';

export default async function EditPurchase({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from('purchases').select('*, purchase_items(*)').eq('id', id).single();
  if (!p) notFound();
  if (p.status !== 'active') redirect(`/purchases/${id}`); // cancelled bills are read-only

  const { data: customers } = await supabase.from('customers').select(CUSTOMER_COLS).order('name');
  const rows = [...p.purchase_items].sort((a, b) => a.sr - b.sr);
  const { min, max } = fyRange(p.purchase_date);
  return (
    <PurchaseForm
      customers={(customers ?? []) as Customer[]}
      initial={{
        customerId: p.customer_id, date: p.purchase_date, pan: p.seller_pan ?? '', idType: p.id_proof_type as IdType, idNo: p.id_proof_no,
        mode: p.payment_mode as PaymentMode, cash: p.payment_mode === 'mixed' ? formatUnits(p.cash_paise, 2) : '', ref: p.payment_ref ?? '',
        deduction: p.deduction_paise > 0 ? formatUnits(p.deduction_paise, 2) : '', deductionLabel: p.deduction_label ?? '',
        items: rows.map((r, i) => purchaseRowToFormItem(r, `e${i}`)),
      }}
      editing={{ id, purchaseNo: p.purchase_no, minDate: min, maxDate: max }}
    />
  );
}
