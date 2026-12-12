import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import InvoiceActions from '@/components/InvoiceActions';
import { fmtINR } from '@/lib/calc';
import { formatUnits } from '@/lib/num';
import { publicInvoiceUrl } from '@/lib/public-token';
import { originFromHeaders, siteBaseUrl } from '@/lib/site-url';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; edited?: string }> }) {
  const { id } = await params;
  const { new: isNew, edited } = await searchParams;
  const supabase = await createClient();
  const { data: inv } = await supabase.from('invoices').select('*, invoice_items(*)').eq('id', id).single();
  if (!inv) notFound();
  const items = [...inv.invoice_items].sort((a, b) => a.sr - b.sr);
  const publicUrl = publicInvoiceUrl(siteBaseUrl(originFromHeaders(await headers())), inv.public_token);

  return (
    <div className="space-y-3">
      {isNew && <div className="rounded-lg bg-green-50 p-3 text-sm font-medium text-green-800">Invoice {inv.invoice_no} saved. Your PDF is ready below - need to change something? Tap Edit invoice.</div>}
      {edited && <div className="rounded-lg bg-green-50 p-3 text-sm font-medium text-green-800">Changes saved. Invoice {inv.invoice_no} keeps its number and the PDF below is updated.</div>}
      <div className="card">
        <div className="flex items-start justify-between">
          <div><div className="text-xl font-bold text-amber-800">{inv.invoice_no}</div><div className="text-sm text-stone-600">{dmy(inv.invoice_date)} · FY {inv.fy}</div></div>
          <div className="flex flex-col items-end gap-1">
            {inv.status === 'cancelled' && <span className="rounded bg-red-100 px-2 py-1 text-xs font-bold text-red-700">CANCELLED</span>}
            {inv.revision > 0 && <span className="rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Edited {inv.revision}x</span>}
          </div>
        </div>
        <div className="mt-3 text-sm"><b>{inv.customer_name}</b><div className="whitespace-pre-line text-stone-600">{inv.customer_address}</div>{inv.customer_gstin && <div className="text-stone-600">GSTIN: {inv.customer_gstin}</div>}{inv.customer_pan && <div className="text-stone-600">PAN: {inv.customer_pan}</div>}</div>
      </div>
      <div className="card space-y-2 text-sm">
        {items.map((it) => (
          <div key={it.id} className="flex justify-between gap-2 border-b border-stone-100 pb-2 last:border-0 last:pb-0">
            <div><div className="font-medium">{it.particulars}</div><div className="text-xs text-stone-500">{formatUnits(it.net_wt_mg, 3)} g @ ₹{fmtINR(it.rate_paise)}</div></div>
            <div className="font-semibold">₹ {fmtINR(it.amount_paise)}</div>
          </div>
        ))}
        <div className="space-y-1 border-t border-stone-200 pt-2 text-stone-600">
          <div className="flex justify-between"><span>Taxable value</span><span>{fmtINR(inv.taxable_paise)}</span></div>
          <div className="flex justify-between"><span>CGST 1.5%</span><span>{fmtINR(inv.cgst_paise)}</span></div>
          <div className="flex justify-between"><span>SGST 1.5%</span><span>{fmtINR(inv.sgst_paise)}</span></div>
          <div className="flex justify-between"><span>Round off</span><span>{fmtINR(inv.roundoff_paise)}</span></div>
          <div className="flex justify-between text-base font-bold text-stone-900"><span>Total</span><span>₹ {fmtINR(inv.total_paise).replace(/\.00$/, '')}</span></div>
        </div>
      </div>
      <InvoiceActions id={inv.id} invoiceNo={inv.invoice_no} status={inv.status} publicUrl={publicUrl} />
    </div>
  );
}
