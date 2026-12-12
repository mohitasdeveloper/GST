/** Financial-year info from an ISO date (YYYY-MM-DD). Apr-Jun=Q1 ... Jan-Mar=Q4. */
export function fyInfo(isoDate: string) {
  const [y, m] = isoDate.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  const quarter = m >= 10 ? 3 : m >= 7 ? 2 : m >= 4 ? 1 : 4;
  return { fy: `${start}-${String(start + 1).slice(2)}`, quarter };
}
export const formatInvoiceNo = (quarter: number, n: number) => `Q${quarter}-${String(n).padStart(3, '0')}`;

/** First and last day of the quarter that contains isoDate (Apr-Jun = Q1 ... Jan-Mar = Q4). */
export function quarterRange(isoDate: string): { min: string; max: string } {
  const { fy, quarter } = fyInfo(isoDate);
  const s = Number(fy.slice(0, 4));
  const r: Record<number, [string, string]> = {
    1: [`${s}-04-01`, `${s}-06-30`], 2: [`${s}-07-01`, `${s}-09-30`],
    3: [`${s}-10-01`, `${s}-12-31`], 4: [`${s + 1}-01-01`, `${s + 1}-03-31`],
  };
  return { min: r[quarter][0], max: r[quarter][1] };
}

/** First and last day of the financial year (1 Apr - 31 Mar) that contains isoDate. */
export function fyRange(isoDate: string): { min: string; max: string } {
  const s = Number(fyInfo(isoDate).fy.slice(0, 4));
  return { min: `${s}-04-01`, max: `${s + 1}-03-31` };
}
