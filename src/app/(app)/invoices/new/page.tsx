import InvoiceForm from '@/components/InvoiceForm';
import { rowToFormItem } from '@/lib/form-item';
import { createClient } from '@/lib/supabase/server';
import { CUSTOMER_COLS, type Customer } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  const supabase = await createClient();
  const { data: customers } = await supabase.from('customers').select(CUSTOMER_COLS).order('name');

  let initial;
  if (from) {
    const { data: src } = await supabase.from('invoices').select('customer_id, invoice_items(*)').eq('id', from).single();
    if (src) {
      const rows = [...src.invoice_items].sort((a, b) => a.sr - b.sr);
      const items = rows.map((r, i) => rowToFormItem(r, `dup${i}`));
      initial = { customerId: src.customer_id as string | null, items };
    }
  }
  return <InvoiceForm customers={(customers ?? []) as Customer[]} initial={initial} />;
}
