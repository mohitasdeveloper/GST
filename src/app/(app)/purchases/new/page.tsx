import PurchaseForm from '@/components/PurchaseForm';
import { createClient } from '@/lib/supabase/server';
import { CUSTOMER_COLS, type Customer } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function NewPurchase() {
  const supabase = await createClient();
  const { data: customers } = await supabase.from('customers').select(CUSTOMER_COLS).order('name');
  return <PurchaseForm customers={(customers ?? []) as Customer[]} />;
}
