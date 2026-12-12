import { describe, it, expect } from 'vitest';
import { calcLine, calcInvoice, requiresPan, fmtINR } from './calc';
import { rupeesInWords } from './words';
import { fyInfo, formatInvoiceNo, quarterRange } from './fy';

describe('sample bill Q4-025 (5.22 g, total 60,000)', () => {
  const expected = { taxablePaise: 5_825_243, cgstPaise: 87_379, sgstPaise: 87_379, amountPaise: 6_000_001, ratePaise: 1_115_947 };
  it('total + weight', () => {
    const l = calcLine({ mode: 'total_weight', netWtMg: 5220, amountPaise: 6_000_000 });
    expect(l).toMatchObject(expected);
    expect(calcInvoice([l])).toMatchObject({ roundOffPaise: -1, totalPaise: 6_000_000 });
    expect([fmtINR(l.taxablePaise), fmtINR(l.cgstPaise), fmtINR(l.amountPaise)]).toEqual(['58,252.43', '873.79', '60,000.01']);
  });
  it('weight + rate gives the same bill', () => {
    expect(calcLine({ mode: 'weight_rate', netWtMg: 5220, ratePaise: 1_115_947 })).toMatchObject(expected);
  });
  it('total + rate recovers 5.220 g', () => {
    expect(calcLine({ mode: 'total_rate', ratePaise: 1_115_947, amountPaise: 6_000_000 }).netWtMg).toBe(5220);
  });
});

describe('invoice totals', () => {
  it('multi-line total is whole rupees and balances', () => {
    const a = calcLine({ mode: 'weight_rate', netWtMg: 10_000, ratePaise: 700_050 });
    const b = calcLine({ mode: 'total_weight', netWtMg: 2_345, amountPaise: 1_234_567 });
    const t = calcInvoice([a, b]);
    expect(t.totalPaise % 100).toBe(0);
    expect(t.subtotalPaise + t.roundOffPaise).toBe(t.totalPaise);
    expect(Math.abs(t.roundOffPaise)).toBeLessThanOrEqual(50);
  });
});

describe('helpers', () => {
  it('words (Indian system)', () => {
    expect(rupeesInWords(60000)).toBe('Sixty Thousand Rupees Only.');
    expect(rupeesInWords(1234567)).toBe('Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Rupees Only.');
  });
  it('Indian grouping', () => expect(fmtINR(10_000_000)).toBe('1,00,000.00'));
  it('FY quarter + invoice no', () => {
    expect(fyInfo('2026-02-01')).toEqual({ fy: '2025-26', quarter: 4 });
    expect(fyInfo('2026-04-01')).toEqual({ fy: '2026-27', quarter: 1 });
    expect(formatInvoiceNo(4, 25)).toBe('Q4-025');
  });
  it('quarter range (dates allowed when editing)', () => {
    expect(quarterRange('2026-02-10')).toEqual({ min: '2026-01-01', max: '2026-03-31' });
    expect(quarterRange('2026-04-15')).toEqual({ min: '2026-04-01', max: '2026-06-30' });
    expect(quarterRange('2025-12-31')).toEqual({ min: '2025-10-01', max: '2025-12-31' });
  });
  it('PAN needed only above 2,00,000', () => {
    expect(requiresPan(20_000_000)).toBe(false);
    expect(requiresPan(20_000_100)).toBe(true);
  });
});
