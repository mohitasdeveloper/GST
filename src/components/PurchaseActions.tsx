'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function PurchaseActions({ id, purchaseNo, status }: { id: string; purchaseNo: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState('');
  const url = `/api/purchases/${id}/pdf`;

  async function share() {
    setBusy('share'); setMsg('');
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `${purchaseNo}.pdf`, { type: 'application/pdf' });
      const text = `Purchase bill ${purchaseNo} - Laxmi Jewellers`;
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: text, text });
      else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg('Could not share. Use Download instead.');
    }
    setBusy('');
  }
  async function cancel() {
    if (!confirm(`Cancel purchase bill ${purchaseNo}? This cannot be undone.`)) return;
    setBusy('cancel');
    const r = await fetch(`/api/purchases/${id}/cancel`, { method: 'POST' });
    setBusy('');
    if (!r.ok) return setMsg((await r.json().catch(() => ({}))).error ?? 'Could not cancel');
    router.refresh();
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <a className="btn-primary" href={url} target="_blank" rel="noreferrer">View PDF</a>
        <a className="btn-ghost" href={`${url}?download=1`}>Download</a>
        <a className="btn-ghost col-span-2" href={`${url}?copies=all&download=1`}>Download both copies (Seller&apos;s / Shop)</a>
        <button className="btn-ghost col-span-2 !border-green-600 !text-green-700" disabled={busy === 'share'} onClick={share}>
          {busy === 'share' ? 'Preparing PDF...' : 'Share on WhatsApp'}
        </button>
        {status === 'active' && <Link className="btn-ghost col-span-2 !border-amber-600 !text-amber-800" href={`/purchases/${id}/edit`}>Edit purchase bill</Link>}
        {status === 'active' && <button className="btn-danger col-span-2" disabled={busy === 'cancel'} onClick={cancel}>Cancel purchase bill</button>}
      </div>
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      <p className="text-center text-xs text-stone-500">Purchase bills are private: they have no public QR link because they hold the seller&apos;s ID details.</p>
    </div>
  );
}
