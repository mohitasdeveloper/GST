import { notFound } from 'next/navigation';
import PurchaseActions from '@/components/PurchaseActions';
import { fmtINR } from '@/lib/calc';
import { formatUnits } from '@/lib/num';
import { formatPurity } from '@/lib/purchase-calc';
import { DEFAULT_DEDUCTION_LABEL, PAYMENT_MODES, idProofDisplay } from '@/lib/purchase-meta';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export default async function PurchasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; edited?: string }> }) {
  const { id } = await params;
  const { new: isNew, edited } = await searchParams;
  const supabase = await createClient();
  const { data: p } = await supabase.from('purchases').select('*, purchase_items(*)').eq('id', id).single();
  if (!p) notFound();
  const items = [...p.purchase_items].sort((a, b) => a.sr - b.sr);
  const mode = PAYMENT_MODES.find((m) => m.id === p.payment_mode)?.label ?? p.payment_mode;

  return (
    <div className="space-y-3">
      {isNew && <div className="rounded-lg bg-green-50 p-3 text-sm font-medium text-green-800">Purchase bill {p.purchase_no} saved. Print it, get the seller&apos;s signature, and keep the shop copy with their ID.</div>}
      {edited && <div className="rounded-lg bg-green-50 p-3 text-sm font-medium text-green-800">Changes saved. Bill {p.purchase_no} keeps its number and the PDF below is updated.</div>}
      <div className="card">
        <div className="flex items-start justify-between">
          <div><div className="text-xl font-bold text-amber-800">{p.purchase_no}</div><div className="text-sm text-stone-600">{dmy(p.purchase_date)} · FY {p.fy}</div></div>
          <div className="flex flex-col items-end gap-1">
            {p.status === 'cancelled' && <span className="rounded bg-red-100 px-2 py-1 text-xs font-bold text-red-700">CANCELLED</span>}
            {p.revision > 0 && <span className="rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Edited {p.revision}x</span>}
          </div>
        </div>
        <div className="mt-3 text-sm">
          <b>{p.seller_name}</b>
          <div className="whitespace-pre-line text-stone-600">{p.seller_address}</div>
          {p.seller_phone && <div className="text-stone-600">Mob.: {p.seller_phone}</div>}
          {p.seller_pan && <div className="text-stone-600">PAN: {p.seller_pan}</div>}
          <div className="text-stone-600">{idProofDisplay(p.id_proof_type, p.id_proof_no)}</div>
        </div>
      </div>
      <div className="card space-y-2 text-sm">
        {items.map((it) => (
          <div key={it.id} className="flex justify-between gap-2 border-b border-stone-100 pb-2 last:border-0 last:pb-0">
            <div>
              <div className="font-medium">{(it.metal === 'other' ? it.item_name : `${it.metal} ${it.item_name}`).toUpperCase()}</div>
              <div className="text-xs text-stone-500">
                {formatUnits(it.net_wt_mg, 3)} g net · {formatPurity(it.purity_bp)}% · fine {formatUnits(it.fine_wt_mg, 3)} g · ₹{fmtINR(it.rate_paise)}/g on {it.rate_basis === 'pure' ? 'fine wt' : 'net wt'}
              </div>
            </div>
            <div className="font-semibold">₹ {fmtINR(it.amount_paise)}</div>
          </div>
        ))}
        <div className="space-y-1 border-t border-stone-200 pt-2 text-stone-600">
          <div className="flex justify-between"><span>Subtotal</span><span>{fmtINR(p.subtotal_paise)}</span></div>
          {p.deduction_paise > 0 && <div className="flex justify-between"><span>Less: {p.deduction_label || DEFAULT_DEDUCTION_LABEL}</span><span>{fmtINR(-p.deduction_paise)}</span></div>}
          <div className="flex justify-between"><span>Round off</span><span>{fmtINR(p.roundoff_paise)}</span></div>
          <div className="flex justify-between text-base font-bold text-stone-900"><span>Total paid to seller</span><span>₹ {fmtINR(p.total_paise).replace(/\.00$/, '')}</span></div>
        </div>
        <div className="border-t border-stone-200 pt-2 text-stone-600">
          Payment: <b className="text-stone-800">{mode}</b>{p.cash_paise > 0 && <> · cash ₹{fmtINR(p.cash_paise).replace(/\.00$/, '')}</>}{p.payment_ref && <> · {p.payment_ref}</>}
        </div>
      </div>
      <PurchaseActions id={p.id} purchaseNo={p.purchase_no} status={p.status} />
    </div>
  );
}
