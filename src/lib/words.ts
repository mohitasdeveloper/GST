const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
  'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''));
const three = (n: number) =>
  (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : '');

/** Whole rupees -> Indian-system words, e.g. 60000 -> "Sixty Thousand Rupees Only." */
export function rupeesInWords(rupees: number): string {
  if (rupees === 0) return 'Zero Rupees Only.';
  const cr = Math.floor(rupees / 1e7), lk = Math.floor(rupees / 1e5) % 100;
  const th = Math.floor(rupees / 1e3) % 100, rest = rupees % 1000;
  const parts = [cr && three(cr) + ' Crore', lk && two(lk) + ' Lakh', th && two(th) + ' Thousand', rest && three(rest)];
  return parts.filter(Boolean).join(' ') + ' Rupees Only.';
}
