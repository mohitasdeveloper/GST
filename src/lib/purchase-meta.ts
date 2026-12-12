// Shared by the form, the server checks and the printed bill.
export type IdType = 'aadhaar' | 'voter' | 'driving' | 'passport' | 'pan' | 'other';
export const ID_TYPES: { id: IdType; label: string; hint: string }[] = [
  { id: 'aadhaar', label: 'Aadhaar', hint: 'last 4 digits only' },
  { id: 'voter', label: 'Voter ID', hint: 'EPIC number' },
  { id: 'driving', label: 'Driving licence', hint: 'licence number' },
  { id: 'passport', label: 'Passport', hint: 'passport number' },
  { id: 'pan', label: 'PAN card', hint: 'ABCDE1234F' },
  { id: 'other', label: 'Other', hint: 'ID number' },
];
export const isIdType = (t: unknown): t is IdType => ID_TYPES.some((x) => x.id === t);

/** Returns an error message, or null when the ID proof is acceptable. Aadhaar: only the last 4 digits are kept. */
export function idProofError(type: string, no: string): string | null {
  const n = no.trim().toUpperCase();
  if (!isIdType(type)) return 'Choose the seller\'s ID proof';
  if (!n) return 'Enter the ID proof number';
  if (type === 'aadhaar') return /^\d{4}$/.test(n) ? null : 'For Aadhaar enter only the last 4 digits (the full number is not stored)';
  if (type === 'pan') return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(n) ? null : 'PAN should look like ABCDE1234F';
  return /^[A-Z0-9][A-Z0-9 /-]{2,19}$/.test(n) ? null : 'ID number should be 3 to 20 letters / digits';
}
export function idProofDisplay(type: string, no: string): string {
  const label = ID_TYPES.find((x) => x.id === type)?.label ?? 'ID proof';
  return type === 'aadhaar' ? `${label}: XXXX XXXX ${no}` : `${label}: ${no}`;
}

export type PaymentMode = 'cash' | 'upi_bank' | 'cheque' | 'adjusted' | 'mixed';
export const PAYMENT_MODES: { id: PaymentMode; label: string; refLabel: string }[] = [
  { id: 'cash', label: 'Cash', refLabel: 'Note (optional)' },
  { id: 'upi_bank', label: 'UPI / Bank', refLabel: 'UPI / UTR reference' },
  { id: 'cheque', label: 'Cheque', refLabel: 'Cheque number' },
  { id: 'adjusted', label: 'Against new jewellery', refLabel: 'New invoice number' },
  { id: 'mixed', label: 'Part cash', refLabel: 'Reference for the non-cash part' },
];
export const isPaymentMode = (m: unknown): m is PaymentMode => PAYMENT_MODES.some((x) => x.id === m);

/** Printed when a deduction is entered without a name. */
export const DEFAULT_DEDUCTION_LABEL = 'Melting / testing charges';
