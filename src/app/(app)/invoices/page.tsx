import Link from 'next/link';
import { fmtINR } from '@/lib/calc';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from('invoices').select('id, invoice_no, invoice_date, customer_name, total_paise, status')
    .order('created_at', { ascending: false }).limit(100);
  const term = (q ?? '').replace(/[,()%*]/g, ' ').trim();
  if (term) query = query.or(`invoice_no.ilike.%${term}%,customer_name.ilike.%${term}%`);
  const { data } = await query;

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">Invoices</h1>
        <Link className="btn-primary" href="/invoices/new">＋ New</Link>
      </div>
      <form className="mb-3"><input name="q" defaultValue={q ?? ''} className="input" placeholder="Search invoice no. / customer" /></form>
      <div className="space-y-2">
        {(data ?? []).map((i) => (
          <Link key={i.id} href={`/invoices/${i.id}`} className="card block">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-800">{i.invoice_no}</span>
              <span className="font-semibold">₹ {fmtINR(i.total_paise).replace(/\.00$/, '')}</span>
            </div>
            <div className="flex items-center justify-between text-sm text-stone-600">
              <span>{i.customer_name}</span><span>{dmy(i.invoice_date)}</span>
            </div>
            {i.status === 'cancelled' && <span className="mt-1 inline-block rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">CANCELLED</span>}
          </Link>
        ))}
        {!(data ?? []).length && <p className="py-8 text-center text-sm text-stone-500">No invoices found.</p>}
      </div>
    </>
  );
}
