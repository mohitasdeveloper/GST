/** "5.22" -> 5220 when decimals = 3. Pure string maths (no floats). null if blank/invalid. */
export function parseUnits(s: string, decimals: number): number | null {
  const t = s.trim().replace(/,/g, '');
  if (t === '' || t === '.' || !/^\d*\.?\d*$/.test(t)) return null;
  const [i, f = ''] = t.split('.');
  const frac = (f + '0'.repeat(decimals)).slice(0, decimals);
  const roundUp = f.length > decimals && Number(f[decimals]) >= 5 ? 1 : 0;
  const v = Number(i || '0') * 10 ** decimals + Number(frac || '0') + roundUp;
  return Number.isSafeInteger(v) ? v : null;
}

/** 5220 -> "5.220" when decimals = 3 */
export function formatUnits(n: number, decimals: number): string {
  const s = String(Math.abs(n)).padStart(decimals + 1, '0');
  const body = decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s;
  return (n < 0 ? '-' : '') + body;
}
