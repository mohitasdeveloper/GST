// Money = integer paise. Weight = integer milligrams. Rate = integer paise per gram.
// No floats anywhere, so totals can never drift by a paisa.

export const GST_PER_MILLE = 15; // 1.5% each for CGST and SGST (always intra-state)
export const PAN_THRESHOLD_PAISE = 200_000 * 100; // PAN mandatory when total is above this
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Integer division, rounded half-up (non-negative inputs). */
export const divRound = (n: number, d: number): number => Math.floor((2 * n + d) / (2 * d));

export type Mode = 'weight_rate' | 'total_weight' | 'total_rate';
export interface LineInput { mode: Mode; netWtMg?: number; ratePaise?: number; amountPaise?: number }
export interface LineResult {
  netWtMg: number; ratePaise: number; taxablePaise: number;
  cgstPaise: number; sgstPaise: number; amountPaise: number;
}

const withTax = (taxable: number) => {
  const t = divRound(taxable * GST_PER_MILLE, 1000);
  return { cgstPaise: t, sgstPaise: t, amountPaise: taxable + 2 * t };
};

/** Fill any two of weight / rate / total (incl. GST) and get the third. */
export function calcLine(i: LineInput): LineResult {
  let netWtMg = i.netWtMg ?? 0;
  let ratePaise = i.ratePaise ?? 0;
  let taxablePaise: number;
  if (i.mode === 'weight_rate') {
    taxablePaise = divRound(netWtMg * ratePaise, 1000);
  } else {
    taxablePaise = divRound((i.amountPaise ?? 0) * 100, 103); // back out 3% GST
    if (i.mode === 'total_weight') ratePaise = netWtMg > 0 ? divRound(taxablePaise * 1000, netWtMg) : 0;
    else netWtMg = ratePaise > 0 ? divRound(taxablePaise * 1000, ratePaise) : 0;
  }
  return { netWtMg, ratePaise, taxablePaise, ...withTax(taxablePaise) };
}

export function calcInvoice(lines: LineResult[]) {
  const sum = (k: keyof LineResult) => lines.reduce((s, l) => s + l[k], 0);
  const subtotalPaise = sum('amountPaise');
  const totalPaise = Math.floor((subtotalPaise + 50) / 100) * 100; // nearest rupee, half-up
  return {
    taxablePaise: sum('taxablePaise'), cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'),
    subtotalPaise, roundOffPaise: totalPaise - subtotalPaise, totalPaise,
  };
}

export const requiresPan = (totalPaise: number) => totalPaise > PAN_THRESHOLD_PAISE;

/** 5825243 -> "58,252.43"; 10000000 -> "1,00,000.00" (Indian grouping) */
export function fmtINR(paise: number): string {
  const a = Math.abs(paise), s = String(Math.floor(a / 100));
  const head = s.length > 3 ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s;
  return `${paise < 0 ? '-' : ''}${head}.${String(a % 100).padStart(2, '0')}`;
}
