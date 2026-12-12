'use client';
import { useState } from 'react';
import CustomerSheet from './CustomerSheet';
import type { Customer } from '@/lib/types';

export default function CustomersClient({ initial }: { initial: Customer[] }) {
  const [list, setList] = useState(initial);
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<{ customer: Customer | null } | null>(null);
  const shown = list.filter((c) => (c.name + ' ' + (c.phone ?? '')).toLowerCase().includes(q.toLowerCase()));

  function saved(c: Customer) {
    setList((l) => [...l.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)));
    setSheet(null);
  }
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">Customers</h1>
        <button className="btn-primary" onClick={() => setSheet({ customer: null })}>＋ Add</button>
      </div>
      <input className="input mb-3" placeholder="Search name / mobile" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="space-y-2">
        {shown.map((c) => (
          <button key={c.id} className="card w-full text-left" onClick={() => setSheet({ customer: c })}>
            <div className="font-semibold">{c.name}</div>
            <div className="whitespace-pre-line text-xs text-stone-600">{c.address}</div>
            {(c.phone || c.pan || c.gstin) && <div className="mt-1 text-xs text-stone-500">{[c.phone, c.pan, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).join(' · ')}</div>}
          </button>
        ))}
        {!shown.length && <p className="py-8 text-center text-sm text-stone-500">No customers yet.</p>}
      </div>
      {sheet && <CustomerSheet customer={sheet.customer} onClose={() => setSheet(null)} onSaved={saved} />}
    </>
  );
}
