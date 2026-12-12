import { notFound, redirect } from 'next/navigation';
import InvoiceForm from '@/components/InvoiceForm';
import { rowToFormItem } from '@/lib/form-item';
import { quarterRange } from '@/lib/fy';
import { createClient } from '@/lib/supabase/server';
import { CUSTOMER_COLS, type Customer } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function EditInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: inv } = await supabase.from('invoices').select('*, invoice_items(*)').eq('id', id).single();
  if (!inv) notFound();
  if (inv.status !== 'active') redirect(`/invoices/${id}`); // cancelled invoices are read-only

  const { data: customers } = await supabase.from('customers').select(CUSTOMER_COLS).order('name');
  const rows = [...inv.invoice_items].sort((a, b) => a.sr - b.sr);
  const { min, max } = quarterRange(inv.invoice_date);
  return (
    <InvoiceForm
      customers={(customers ?? []) as Customer[]}
      initial={{ customerId: inv.customer_id, date: inv.invoice_date, pan: inv.customer_pan ?? '', items: rows.map((r, i) => rowToFormItem(r, `e${i}`)) }}
      editing={{ id, invoiceNo: inv.invoice_no, minDate: min, maxDate: max }}
    />
  );
}
