'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import CustomerSheet from './CustomerSheet';
import { PURITIES } from '@/config/shop';
import { PAN_REGEX, fmtINR, requiresPan } from '@/lib/calc';
import { panFromGstin } from '@/lib/gstin';
import { formatUnits, parseUnits } from '@/lib/num';
import {
  CASH_LIMIT_PAISE, CASH_WARN_PAISE, cashPartOf, computePurchase, lineOfPurchase, purityToBp, roundToRupee,
  type PurchaseItemInput, type RateBasis,
} from '@/lib/purchase-calc';
import { blankPurchaseItem, type PurchaseFormItem, type PurchaseInitial } from '@/lib/purchase-form';
import { DEFAULT_DEDUCTION_LABEL, ID_TYPES, PAYMENT_MODES, idProofError, type IdType, type PaymentMode } from '@/lib/purchase-meta';
import { createClient } from '@/lib/supabase/client';
import type { Customer } from '@/lib/types';

const toInput = (f: PurchaseFormItem): PurchaseItemInput => ({
  name: f.name, metal: f.metal, purityBp: purityToBp(f.purity), grossWtMg: parseUnits(f.gross, 3),
  lessWtMg: parseUnits(f.less, 3) ?? 0, rateBasis: f.basis, ratePaise: parseUnits(f.rate, 2),
});
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const isNum = (v: string) => /^\d*\.?\d*$/.test(v);
const BASES: { id: RateBasis; label: string }[] = [
  { id: 'purity', label: 'Rate for this purity' },
  { id: 'pure', label: 'Rate for pure metal' },
];

function Field({ label, value, onChange, auto, placeholder }: {
  label: string; value: string; onChange?: (v: string) => void; auto?: boolean; placeholder?: string;
}) {
  return (
    <div>
      <label className="label">{label}{auto && <span className="ml-1 text-amber-700">(auto)</span>}</label>
      <input className="input" inputMode="decimal" readOnly={auto} placeholder={auto ? '' : placeholder} value={value}
        onChange={(e) => !auto && onChange && isNum(e.target.value) && onChange(e.target.value)} />
    </div>
  );
}

function ItemCard({ f, index, onChange, onRemove, canRemove }: {
  f: PurchaseFormItem; index: number; onChange: (f: PurchaseFormItem) => void; onRemove: () => void; canRemove: boolean;
}) {
  const inp = toInput(f);
  const line = lineOfPurchase(inp);
  const set = (patch: Partial<PurchaseFormItem>) => onChange({ ...f, ...patch });
  const presets = PURITIES[f.metal];
  const lessTooBig = (inp.lessWtMg ?? 0) > 0 && !!inp.grossWtMg && (inp.lessWtMg ?? 0) >= inp.grossWtMg;
  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-amber-800">Item {index + 1}</h3>
        {canRemove && <button type="button" className="text-sm text-red-600" onClick={onRemove}>Remove</button>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Metal</label>
          <select className="input" value={f.metal} onChange={(e) => {
            const metal = e.target.value as PurchaseFormItem['metal'];
            set({ metal, purity: PURITIES[metal][0] ?? '' });
          }}>
            <option value="gold">Gold</option><option value="silver">Silver</option><option value="other">Other</option>
          </select>
        </div>
        <div><label className="label">Item *</label><input className="input uppercase" placeholder="OLD BANGLE" value={f.name} onChange={(e) => set({ name: e.target.value })} /></div>
      </div>

      <div>
        <label className="label">Purity % (as tested)</label>
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => set({ purity: p })}
              className={`rounded-full border px-3 py-1.5 text-sm ${f.purity === p ? 'border-amber-600 bg-amber-100 font-semibold text-amber-800' : 'border-stone-300 bg-white'}`}>{p}</button>
          ))}
          <input className="input !w-24 !py-1.5" inputMode="decimal" placeholder="e.g. 87.3" value={presets.includes(f.purity) ? '' : f.purity}
            onChange={(e) => isNum(e.target.value) && set({ purity: e.target.value })} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Gross wt (g) *" value={f.gross} onChange={(v) => set({ gross: v })} placeholder="12.480" />
        <Field label="Less: stones / other (g)" value={f.less} onChange={(v) => set({ less: v })} placeholder="0" />
        <Field label="Net wt (g)" value={line ? formatUnits(line.netWtMg, 3) : ''} auto />
        <Field label="Fine (pure) wt (g)" value={line ? formatUnits(line.fineWtMg, 3) : ''} auto />
      </div>
      {lessTooBig && <p className="text-xs text-red-600">Stone / other weight must be less than the gross weight.</p>}

      <div>
        <div className="flex rounded-lg bg-stone-100 p-1 text-xs font-semibold">
          {BASES.map((b) => (
            <button key={b.id} type="button" onClick={() => set({ basis: b.id })}
              className={`flex-1 rounded-md py-2 ${f.basis === b.id ? 'bg-white text-amber-800 shadow' : 'text-stone-600'}`}>{b.label}</button>
          ))}
        </div>
        <p className="mt-1 text-xs text-stone-500">
          {f.basis === 'purity' ? 'Amount = net weight × rate (the rate you quote for this purity).' : 'Amount = fine (pure) weight × rate (e.g. the 24K rate).'}
        </p>
      </div>

      <div className="flex items-end gap-3">
        <div className="w-40"><Field label="Rate / g (₹) *" value={f.rate} onChange={(v) => set({ rate: v })} placeholder="10500" /></div>
        {line && <div className="flex-1 text-right"><b className="text-sm text-stone-900">Amount ₹ {fmtINR(line.amountPaise)}</b></div>}
      </div>
    </div>
  );
}

export default function PurchaseForm({ customers: initialCustomers, initial, editing }: {
  customers: Customer[]; initial?: PurchaseInitial;
  editing?: { id: string; purchaseNo: string; minDate: string; maxDate: string };
}) {
  const router = useRouter();
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState<string | null>(initial?.customerId ?? null);
  const [search, setSearch] = useState(''), [open, setOpen] = useState(false), [sheet, setSheet] = useState(false);
  const [date, setDate] = useState(() => initial?.date ?? todayIST());
  const [nextNo, setNextNo] = useState('');
  const [items, setItems] = useState<PurchaseFormItem[]>(initial?.items?.length ? initial.items : [blankPurchaseItem()]);
  const [pan, setPan] = useState(() => initial?.pan ?? initialCustomers.find((c) => c.id === initial?.customerId)?.pan ?? '');
  const [idType, setIdType] = useState<IdType>(initial?.idType ?? 'aadhaar');
  const [idNo, setIdNo] = useState(initial?.idNo ?? '');
  const [mode, setMode] = useState<PaymentMode>(initial?.mode ?? 'cash');
  const [cashTyped, setCashTyped] = useState(initial?.cash ?? '');
  const [ref, setRef] = useState(initial?.ref ?? '');
  const [ded, setDed] = useState(initial?.deduction ?? '');            // optional: melting / testing charges taken off
  const [dedLabel, setDedLabel] = useState(initial?.deductionLabel ?? '');
  const [dayCash, setDayCash] = useState(0); // cash already paid to this seller on this date (other active bills)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');

  // show the number the next purchase bill will get
  useEffect(() => {
    if (editing || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let alive = true;
    createClient().rpc('peek_purchase_no', { p_date: date }).then(({ data }) => { if (alive && typeof data === 'string') setNextNo(data); });
    return () => { alive = false; };
  }, [date, editing]);

  // cash already paid to the same person on the same day counts towards the limits
  useEffect(() => {
    if (!customerId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { setDayCash(0); return; }
    let alive = true;
    createClient().from('purchases').select('id, cash_paise').eq('customer_id', customerId).eq('purchase_date', date).eq('status', 'active')
      .then(({ data }) => {
        if (alive) setDayCash((data ?? []).filter((r) => r.id !== editing?.id).reduce((s, r) => s + Number(r.cash_paise), 0));
      });
    return () => { alive = false; };
  }, [customerId, date, editing?.id]);

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const inputs = useMemo(() => items.map(toInput), [items]);
  const dedPaise = parseUnits(ded, 2) ?? 0;
  const result = useMemo(() => computePurchase(inputs, dedPaise), [inputs, dedPaise]);
  const totals = useMemo(() => {
    if (!('error' in result)) return result.totals;
    const sub = inputs.map(lineOfPurchase).reduce((s, l) => s + (l?.amountPaise ?? 0), 0);
    const payable = Math.max(sub - dedPaise, 0), total = roundToRupee(payable);
    return { subtotalPaise: sub, deductionPaise: Math.min(dedPaise, sub), roundOffPaise: total - payable, totalPaise: total };
  }, [result, inputs, dedPaise]);

  const needPan = requiresPan(totals.totalPaise);
  const panUp = pan.trim().toUpperCase();
  const panOk = panUp ? PAN_REGEX.test(panUp) : !needPan;
  const idErr = idProofError(idType, idNo);
  const cash = cashPartOf(mode, totals.totalPaise, parseUnits(cashTyped, 2));
  const cashPaise = typeof cash === 'number' ? cash : 0;
  const cashToday = dayCash + cashPaise;

  const problem = !customer ? 'Select the seller'
    : 'error' in result ? result.error
    : idErr ? idErr
    : !panOk ? (needPan ? 'Seller\'s PAN is mandatory above ₹2,00,000' : 'PAN format is invalid')
    : typeof cash !== 'number' ? cash.error
    : cashToday >= CASH_LIMIT_PAISE ? 'Cash of ₹2,00,000 or more to one person in a day is not allowed (Sec 269ST) - pay part by UPI / bank / cheque'
    : '';
  const warning = !problem && cashToday > CASH_WARN_PAISE
    ? `Cash above ₹10,000 paid to one person in a day (${dayCash ? `₹${fmtINR(cashToday).replace(/\.00$/, '')} incl. earlier bills today` : `₹${fmtINR(cashToday).replace(/\.00$/, '')}`}) can be disallowed as a business expense (Sec 40A(3)). Consider paying by UPI / bank transfer.`
    : '';
  const matches = customers.filter((c) => (c.name + ' ' + (c.phone ?? '')).toLowerCase().includes(search.toLowerCase())).slice(0, 6);
  const refLabel = PAYMENT_MODES.find((m) => m.id === mode)?.refLabel ?? 'Reference';

  function pick(c: Customer) { setCustomerId(c.id); setPan(c.pan ?? (c.gstin ? panFromGstin(c.gstin) : '')); setOpen(false); setSearch(''); }
  const update = (i: number, f: PurchaseFormItem) => setItems((l) => l.map((x, k) => (k === i ? f : x)));

  async function submit() {
    if (problem || !customer) return;
    setBusy(true); setErr('');
    const res = await fetch(editing ? `/api/purchases/${editing.id}` : '/api/purchases', {
      method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: customer.id, purchaseDate: date, pan: panUp || null, idProofType: idType, idProofNo: idNo.trim().toUpperCase(),
        paymentMode: mode, cashPaise: mode === 'mixed' ? cashPaise : null, paymentRef: ref.trim(),
        deductionPaise: dedPaise, deductionLabel: dedPaise > 0 ? dedLabel.trim() : '', items: inputs,
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(j.error ?? 'Could not save the purchase bill'); setBusy(false); return; }
    router.push(`/purchases/${j.id}?${editing ? 'edited' : 'new'}=1`);
  }

  return (
    <div className="pb-44">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">{editing ? `Edit purchase bill ${editing.purchaseNo}` : 'New purchase bill'}</h1>
        {editing && <Link href={`/purchases/${editing.id}`} className="text-sm font-semibold text-amber-700">Back</Link>}
      </div>

      <div className="card mb-3 space-y-3">
        <div>
          <label className="label">Seller (customer) *</label>
          {customer ? (
            <div className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 p-3">
              <div>
                <div className="font-semibold">{customer.name}</div>
                <div className="whitespace-pre-line text-xs text-stone-600">{customer.address}</div>
                {customer.phone && <div className="text-xs text-stone-600">Mob.: {customer.phone}</div>}
              </div>
              <button type="button" className="text-sm font-semibold text-amber-700" onClick={() => setCustomerId(null)}>Change</button>
            </div>
          ) : (
            <div className="relative">
              <input className="input" placeholder="Search seller by name / mobile" value={search} onFocus={() => setOpen(true)} onChange={(e) => { setSearch(e.target.value); setOpen(true); }} />
              {open && (
                <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-stone-200 bg-white shadow-lg">
                  {matches.map((c) => (
                    <button key={c.id} type="button" className="block w-full border-b border-stone-100 px-3 py-2 text-left hover:bg-amber-50" onClick={() => pick(c)}>
                      <div className="font-medium">{c.name}</div><div className="text-xs text-stone-500">{c.address.replace(/\n/g, ', ')}</div>
                    </button>
                  ))}
                  <button type="button" className="block w-full px-3 py-3 text-left font-semibold text-amber-700" onClick={() => setSheet(true)}>＋ New customer</button>
                </div>
              )}
            </div>
          )}
          {customer?.gstin && (
            <p className="mt-1 rounded bg-amber-50 p-2 text-xs text-amber-900">This customer has a GSTIN. This bill is for old jewellery sold by an individual. If they sell as a business, ask for their tax invoice instead.</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Date</label><input className="input" type="date" value={date} min={editing?.minDate} max={editing?.maxDate} onChange={(e) => setDate(e.target.value)} /></div>
          {(needPan || customer?.pan || pan) && (
            <div><label className="label">Seller&apos;s PAN{needPan ? ' * (above ₹2,00,000)' : ''}</label><input className="input uppercase" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} /></div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">ID proof *</label>
            <select className="input" value={idType} onChange={(e) => { setIdType(e.target.value as IdType); setIdNo(''); }}>
              {ID_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{idType === 'aadhaar' ? 'Last 4 digits *' : 'ID number *'}</label>
            <input className="input uppercase" inputMode={idType === 'aadhaar' ? 'numeric' : 'text'} maxLength={idType === 'aadhaar' ? 4 : 20}
              placeholder={ID_TYPES.find((t) => t.id === idType)?.hint} value={idNo}
              onChange={(e) => setIdNo(idType === 'aadhaar' ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value.toUpperCase())} />
          </div>
        </div>
        <p className="text-xs text-stone-500">
          {editing ? `Bill number ${editing.purchaseNo} stays the same. Date must stay in the same financial year.` : `Bill number${nextNo ? ` will be ${nextNo}` : ' is generated automatically'}. Keep a copy of the seller's ID with the shop copy of the bill.`}
        </p>
      </div>

      <div className="space-y-3">
        {items.map((f, i) => (
          <ItemCard key={f.key} f={f} index={i} onChange={(x) => update(i, x)} canRemove={items.length > 1}
            onRemove={() => setItems((l) => l.filter((_, k) => k !== i))} />
        ))}
        <button type="button" className="btn-ghost w-full" onClick={() => setItems((l) => [...l, blankPurchaseItem()])}>＋ Add another item</button>
      </div>

      <div className="card mt-3 space-y-3">
        <h3 className="font-bold text-amber-800">Less: melting / testing charges <span className="text-xs font-normal text-stone-500">(optional)</span></h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)" value={ded} onChange={setDed} placeholder="0" />
          <div><label className="label">Name on the bill</label><input className="input" maxLength={40} placeholder={DEFAULT_DEDUCTION_LABEL} value={dedLabel} onChange={(e) => setDedLabel(e.target.value)} /></div>
        </div>
        <p className="text-xs text-stone-500">Shown as its own line on the bill and taken off the item total. Leave blank if there is none.</p>
      </div>

      <div className="card mt-3 space-y-3">
        <h3 className="font-bold text-amber-800">Payment to seller</h3>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_MODES.map((m) => (
            <button key={m.id} type="button" onClick={() => setMode(m.id)}
              className={`rounded-full border px-3 py-1.5 text-sm ${mode === m.id ? 'border-amber-600 bg-amber-100 font-semibold text-amber-800' : 'border-stone-300 bg-white'}`}>{m.label}</button>
          ))}
        </div>
        {mode === 'mixed' && (
          <Field label="Cash part (₹) *" value={cashTyped} onChange={setCashTyped} placeholder="5000" />
        )}
        <div><label className="label">{refLabel}</label><input className="input" maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} /></div>
        {warning && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">{warning}</p>}
      </div>

      <div className="fixed inset-x-0 bottom-14 z-20 border-t border-stone-200 bg-white px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,.06)]">
        <div className="mx-auto max-w-2xl">
          <div className="flex flex-wrap justify-between gap-x-3 text-xs text-stone-600">
            <span>Subtotal {fmtINR(totals.subtotalPaise)}</span>
            {totals.deductionPaise > 0 && <span>Less {fmtINR(totals.deductionPaise)}</span>}
            <span>Round off {fmtINR(totals.roundOffPaise)}</span>
            {cashPaise > 0 && <span>Cash {fmtINR(cashPaise).replace(/\.00$/, '')}</span>}
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <div className="text-lg font-bold">₹ {fmtINR(totals.totalPaise).replace(/\.00$/, '')}</div>
            <button className="btn-primary flex-1" disabled={busy || !!problem} onClick={submit}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Generate purchase bill'}</button>
          </div>
          {(problem || err) && <p className="mt-1 text-xs text-red-600">{err || problem}</p>}
        </div>
      </div>

      {sheet && <CustomerSheet customer={null} onClose={() => setSheet(false)} onSaved={(c) => { setCustomers((l) => [...l, c]); pick(c); setSheet(false); }} />}
    </div>
  );
}
