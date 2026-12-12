'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function InvoiceActions({ id, invoiceNo, status, publicUrl }: { id: string; invoiceNo: string; status: string; publicUrl: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState('');
  const url = `/api/invoices/${id}/pdf`;

  async function share() {
    setBusy('share'); setMsg('');
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `${invoiceNo}.pdf`, { type: 'application/pdf' });
      const text = `Invoice ${invoiceNo} - Laxmi Jewellers`;
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: text, text });
      else {
        // desktop fallback: download the PDF and open WhatsApp with a message to attach it to
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg('Could not share. Use Download instead.');
    }
    setBusy('');
  }
  async function cancel() {
    if (!confirm(`Cancel invoice ${invoiceNo}? This cannot be undone.`)) return;
    setBusy('cancel');
    const r = await fetch(`/api/invoices/${id}/cancel`, { method: 'POST' });
    setBusy('');
    if (!r.ok) return setMsg((await r.json().catch(() => ({}))).error ?? 'Could not cancel');
    router.refresh();
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <a className="btn-primary" href={url} target="_blank" rel="noreferrer">View PDF</a>
        <a className="btn-ghost" href={`${url}?download=1`}>Download</a>
        <a className="btn-ghost col-span-2" href={`${url}?copies=all&download=1`}>Download all 3 copies (Original / Duplicate / Triplicate)</a>
        <button className="btn-ghost col-span-2 !border-green-600 !text-green-700" disabled={busy === 'share'} onClick={share}>
          {busy === 'share' ? 'Preparing PDF...' : 'Share on WhatsApp'}
        </button>
        {status === 'active' && <Link className="btn-ghost col-span-2 !border-amber-600 !text-amber-800" href={`/invoices/${id}/edit`}>Edit invoice</Link>}
        <Link className="btn-ghost" href={`/invoices/new?from=${id}`}>Duplicate</Link>
        {status === 'active' && <button className="btn-danger" disabled={busy === 'cancel'} onClick={cancel}>Cancel invoice</button>}
      </div>
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      <p className="break-all text-center text-xs text-stone-500">QR code on this bill opens: <a className="underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a></p>
    </div>
  );
}
