'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import CustomerSheet from './CustomerSheet';
import { PURITIES, SHOP } from '@/config/shop';
import { stateName } from '@/config/states';
import { PAN_REGEX, calcInvoice, fmtINR, requiresPan, type Mode } from '@/lib/calc';
import { panFromGstin } from '@/lib/gstin';
import { blankItem, type FormItem, type InitialForm } from '@/lib/form-item';
import { computeInvoice, inputsReady, lineOf, particulars, type ItemInput } from '@/lib/invoice-calc';
import { formatUnits, parseUnits } from '@/lib/num';
import { createClient } from '@/lib/supabase/client';
import type { Customer } from '@/lib/types';

const toInput = (f: FormItem): ItemInput => ({
  name: f.name, metal: f.metal, purity: f.purity, hsn: f.hsn, grossWtMg: parseUnits(f.gross, 3), mode: f.mode,
  netWtMg: parseUnits(f.net, 3), ratePaise: parseUnits(f.rate, 2), amountPaise: parseUnits(f.amount, 2),
});
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const isNum = (v: string) => /^\d*\.?\d*$/.test(v);
const MODES: { id: Mode; label: string }[] = [
  { id: 'total_weight', label: 'Total + Weight' },
  { id: 'weight_rate', label: 'Weight × Rate' },
  { id: 'total_rate', label: 'Total + Rate' },
];

function Field({ label, value, onChange, auto, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; auto?: boolean; placeholder?: string;
}) {
  return (
    <div>
      <label className="label">{label}{auto && <span className="ml-1 text-amber-700">(auto)</span>}</label>
      <input className="input" inputMode="decimal" readOnly={auto} placeholder={auto ? '' : placeholder} value={value}
        onChange={(e) => isNum(e.target.value) && onChange(e.target.value)} />
    </div>
  );
}

function ItemCard({ f, index, onChange, onRemove, canRemove }: {
  f: FormItem; index: number; onChange: (f: FormItem) => void; onRemove: () => void; canRemove: boolean;
}) {
  const inp = toInput(f);
  const line = inputsReady(inp) ? lineOf(inp) : null;
  const set = (patch: Partial<FormItem>) => onChange({ ...f, ...patch });
  const presets = PURITIES[f.metal];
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
            const metal = e.target.value as FormItem['metal'];
            set({ metal, purity: PURITIES[metal][0] ?? '' });
          }}>
            <option value="gold">Gold</option><option value="silver">Silver</option><option value="other">Other</option>
          </select>
        </div>
        <div><label className="label">Item name *</label><input className="input uppercase" placeholder="RING" value={f.name} onChange={(e) => set({ name: e.target.value })} /></div>
      </div>

      <div>
        <label className="label">Purity</label>
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => set({ purity: p })}
              className={`rounded-full border px-3 py-1.5 text-sm ${f.purity === p ? 'border-amber-600 bg-amber-100 font-semibold text-amber-800' : 'border-stone-300 bg-white'}`}>{p}</button>
          ))}
          <input className="input !w-24 !py-1.5" placeholder="custom" value={presets.includes(f.purity) ? '' : f.purity} onChange={(e) => set({ purity: e.target.value })} />
        </div>
        <p className="mt-1 text-xs text-stone-500">Bill shows: <b>{particulars(inp) || '-'}</b></p>
      </div>

      <div className="flex rounded-lg bg-stone-100 p-1 text-xs font-semibold">
        {MODES.map((m) => (
          <button key={m.id} type="button" onClick={() => set({ mode: m.id })}
            className={`flex-1 rounded-md py-2 ${f.mode === m.id ? 'bg-white text-amber-800 shadow' : 'text-stone-600'}`}>{m.label}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Gross wt (g)" value={f.gross} onChange={(v) => set({ gross: v })} placeholder="= net" />
        <Field label="Net wt (g)" value={f.mode === 'total_rate' ? (line ? formatUnits(line.netWtMg, 3) : '') : f.net} auto={f.mode === 'total_rate'} onChange={(v) => set({ net: v })} placeholder="5.220" />
        <Field label="Rate / g (₹)" value={f.mode === 'total_weight' ? (line ? formatUnits(line.ratePaise, 2) : '') : f.rate} auto={f.mode === 'total_weight'} onChange={(v) => set({ rate: v })} placeholder="11159.47" />
        <Field label="Total incl. GST (₹)" value={f.mode === 'weight_rate' ? (line ? formatUnits(line.amountPaise, 2) : '') : f.amount} auto={f.mode === 'weight_rate'} onChange={(v) => set({ amount: v })} placeholder="60000" />
      </div>

      <div className="flex items-end gap-3">
        <div className="w-28"><label className="label">HSN</label><input className="input" inputMode="numeric" value={f.hsn} onChange={(e) => set({ hsn: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></div>
        {line && (
          <div className="flex-1 text-right text-xs leading-5 text-stone-600">
            Taxable {fmtINR(line.taxablePaise)} · CGST {fmtINR(line.cgstPaise)} · SGST {fmtINR(line.sgstPaise)}<br />
            <b className="text-sm text-stone-900">Amount ₹ {fmtINR(line.amountPaise)}</b>
          </div>
        )}
      </div>
    </div>
  );
}

export default function InvoiceForm({ customers: initialCustomers, initial, editing }: {
  customers: Customer[]; initial?: InitialForm;
  editing?: { id: string; invoiceNo: string; minDate: string; maxDate: string };
}) {
  const router = useRouter();
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState<string | null>(initial?.customerId ?? null);
  const [search, setSearch] = useState(''), [open, setOpen] = useState(false), [sheet, setSheet] = useState(false);
  const [date, setDate] = useState(() => initial?.date ?? todayIST());
  const [nextNo, setNextNo] = useState('');
  const [items, setItems] = useState<FormItem[]>(initial?.items?.length ? initial.items : [blankItem()]);
  const [pan, setPan] = useState(() => initial?.pan ?? initialCustomers.find((c) => c.id === initial?.customerId)?.pan ?? '');

  // show the number the next invoice will get (never reuses or goes below an earlier number)
  useEffect(() => {
    if (editing || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let alive = true;
    createClient().rpc('peek_invoice_no', { p_date: date }).then(({ data }) => { if (alive && typeof data === 'string') setNextNo(data); });
    return () => { alive = false; };
  }, [date, editing]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const inputs = useMemo(() => items.map(toInput), [items]);
  const result = useMemo(() => computeInvoice(inputs), [inputs]);
  const totals = useMemo(() => ('error' in result ? calcInvoice(inputs.filter(inputsReady).map(lineOf)) : result.totals), [result, inputs]);
  const needPan = requiresPan(totals.totalPaise);
  const panUp = pan.trim().toUpperCase();
  const panOk = panUp ? PAN_REGEX.test(panUp) : !needPan;

  const problem = !customer ? 'Select a customer' : 'error' in result ? result.error : !panOk ? (needPan ? 'PAN is mandatory above ₹2,00,000' : 'PAN format is invalid') : '';
  const matches = customers.filter((c) => (c.name + ' ' + (c.phone ?? '')).toLowerCase().includes(search.toLowerCase())).slice(0, 6);

  function pick(c: Customer) { setCustomerId(c.id); setPan(c.pan ?? (c.gstin ? panFromGstin(c.gstin) : '')); setOpen(false); setSearch(''); }
  const update = (i: number, f: FormItem) => setItems((l) => l.map((x, k) => (k === i ? f : x)));

  async function submit() {
    if (problem || !customer) return;
    setBusy(true); setErr('');
    const res = await fetch(editing ? `/api/invoices/${editing.id}` : '/api/invoices', {
      method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerId: customer.id, invoiceDate: date, pan: panUp || null, items: inputs }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(j.error ?? 'Could not save the invoice'); setBusy(false); return; }
    router.push(`/invoices/${j.id}?${editing ? 'edited' : 'new'}=1`);
  }

  return (
    <div className="pb-40">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">{editing ? `Edit invoice ${editing.invoiceNo}` : 'New invoice'}</h1>
        {editing && <Link href={`/invoices/${editing.id}`} className="text-sm font-semibold text-amber-700">Back</Link>}
      </div>
      <div className="card mb-3 space-y-3">
        <div>
          <label className="label">Customer *</label>
          {customer ? (
            <div className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 p-3">
              <div>
                <div className="font-semibold">{customer.name}</div>
                <div className="whitespace-pre-line text-xs text-stone-600">{customer.address}</div>
                <div className="text-xs text-stone-600">{customer.gstin ? `GSTIN ${customer.gstin} · ` : 'Unregistered · '}{stateName(customer.state_code) ?? ''} ({customer.state_code}){customer.state_code !== SHOP.stateCode ? ' - other state' : ''}</div>
              </div>
              <button type="button" className="text-sm font-semibold text-amber-700" onClick={() => setCustomerId(null)}>Change</button>
            </div>
          ) : (
            <div className="relative">
              <input className="input" placeholder="Search customer by name / mobile" value={search} onFocus={() => setOpen(true)} onChange={(e) => { setSearch(e.target.value); setOpen(true); }} />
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
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Invoice date</label><input className="input" type="date" value={date} min={editing?.minDate} max={editing?.maxDate} onChange={(e) => setDate(e.target.value)} /></div>
          {(needPan || customer?.pan || pan) && (
            <div><label className="label">PAN{needPan ? ' * (above ₹2,00,000)' : ''}</label><input className="input uppercase" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} /></div>
          )}
        </div>
        <p className="text-xs text-stone-500">{editing ? `Invoice number ${editing.invoiceNo} stays the same. Date must stay in the same quarter. Customer details are refreshed from the customer record.` : `Invoice number${nextNo ? ` will be ${nextNo}` : ' is generated automatically'} - always the next one after the highest used. Consignee = billed-to.`}</p>
      </div>

      <div className="space-y-3">
        {items.map((f, i) => (
          <ItemCard key={f.key} f={f} index={i} onChange={(x) => update(i, x)} canRemove={items.length > 1}
            onRemove={() => setItems((l) => l.filter((_, k) => k !== i))} />
        ))}
        <button type="button" className="btn-ghost w-full" onClick={() => setItems((l) => [...l, blankItem()])}>＋ Add another item</button>
      </div>

      <div className="fixed inset-x-0 bottom-14 z-20 border-t border-stone-200 bg-white px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,.06)]">
        <div className="mx-auto max-w-2xl">
          <div className="flex justify-between text-xs text-stone-600">
            <span>Taxable {fmtINR(totals.taxablePaise)}</span><span>CGST+SGST {fmtINR(totals.cgstPaise + totals.sgstPaise)}</span><span>Round off {fmtINR(totals.roundOffPaise)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <div className="text-lg font-bold">₹ {fmtINR(totals.totalPaise).replace(/\.00$/, '')}</div>
            <button className="btn-primary flex-1" disabled={busy || !!problem} onClick={submit}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Generate invoice'}</button>
          </div>
          {(problem || err) && <p className="mt-1 text-xs text-red-600">{err || problem}</p>}
        </div>
      </div>

      {sheet && <CustomerSheet customer={null} onClose={() => setSheet(false)} onSaved={(c) => { setCustomers((l) => [...l, c]); pick(c); setSheet(false); }} />}
    </div>
  );
}
