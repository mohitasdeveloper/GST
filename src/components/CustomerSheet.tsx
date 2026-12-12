'use client';
import { useState } from 'react';
import { DEFAULT_ADDRESS, SHOP } from '@/config/shop';
import { GST_STATES, isStateCode } from '@/config/states';
import { PAN_REGEX } from '@/lib/calc';
import { gstinError, panFromGstin } from '@/lib/gstin';
import { createClient } from '@/lib/supabase/client';
import type { Customer } from '@/lib/types';

export default function CustomerSheet({ customer, onClose, onSaved }: {
  customer: Customer | null; onClose: () => void; onSaved: (c: Customer) => void;
}) {
  const [name, setName] = useState(customer?.name ?? '');
  const [address, setAddress] = useState(customer ? customer.address : DEFAULT_ADDRESS);
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [pan, setPan] = useState(customer?.pan ?? '');
  const [gstin, setGstin] = useState(customer?.gstin ?? '');
  const [stateCode, setStateCode] = useState(customer?.state_code ?? SHOP.stateCode);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);

  // typing a GSTIN fills in the state (first two digits) and the PAN (characters 3-12) for you
  function onGstin(v: string) {
    const g = v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
    setGstin(g);
    if (g.length >= 2 && isStateCode(g.slice(0, 2))) setStateCode(g.slice(0, 2));
    if (g.length === 15 && !gstinError(g) && !pan.trim()) setPan(panFromGstin(g));
  }

  async function save() {
    const n = name.trim(), a = address.trim(), p = pan.trim().toUpperCase(), g = gstin.trim().toUpperCase();
    if (!n) return setErr('Customer name is required');
    if (!a) return setErr('Address is mandatory');
    if (p && !PAN_REGEX.test(p)) return setErr('PAN should look like ABCDE1234F');
    if (g) {
      const ge = gstinError(g);
      if (ge) return setErr(ge);
      if (g.slice(0, 2) !== stateCode) return setErr('State must match the first two digits of the GSTIN');
      if (p && p !== panFromGstin(g)) return setErr('PAN does not match the GSTIN (a GSTIN contains the PAN)');
    }
    setBusy(true); setErr('');
    const row = { name: n, address: a, phone: phone.trim() || null, pan: p || (g ? panFromGstin(g) : null), gstin: g || null, state_code: stateCode };
    const sb = createClient();
    const res = customer
      ? await sb.from('customers').update({ ...row, updated_at: new Date().toISOString() }).eq('id', customer.id).select().single()
      : await sb.from('customers').insert(row).select().single();
    setBusy(false);
    if (res.error) return setErr(res.error.message);
    onSaved(res.data as Customer);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="max-h-[92vh] w-full overflow-auto rounded-t-2xl bg-white p-4 sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{customer ? 'Edit customer' : 'New customer'}</h2>
          <button className="text-2xl leading-none text-stone-500" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="space-y-3">
          <div><label className="label">Name *</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
          <div>
            <div className="flex items-center justify-between">
              <label className="label">Address *</label>
              <button type="button" className="mb-1 text-xs font-semibold text-amber-700" onClick={() => setAddress(DEFAULT_ADDRESS)}>Use default address</button>
            </div>
            <textarea className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Mobile</label><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            <div><label className="label">PAN (optional)</label><input className="input uppercase" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} /></div>
          </div>
          <div>
            <label className="label">GSTIN <span className="font-normal text-stone-500">(only if the customer is GST-registered)</span></label>
            <input className="input uppercase" maxLength={15} placeholder="27ABCDE1234F1Z5" value={gstin} onChange={(e) => onGstin(e.target.value)} />
          </div>
          <div>
            <label className="label">State (printed on the bill)</label>
            <select className="input" value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
              {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
            </select>
          </div>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button className="btn-primary w-full" disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save customer'}</button>
        </div>
      </div>
    </div>
  );
}
