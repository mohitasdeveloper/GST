import CustomersClient from '@/components/CustomersClient';
import { createClient } from '@/lib/supabase/server';
import { CUSTOMER_COLS, type Customer } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function CustomersPage() {
  const supabase = await createClient();
  const { data } = await supabase.from('customers').select(CUSTOMER_COLS).order('name');
  return <CustomersClient initial={(data ?? []) as Customer[]} />;
}
