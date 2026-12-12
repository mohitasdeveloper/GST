export interface Customer {
  id: string; name: string; address: string; phone: string | null; pan: string | null;
  gstin: string | null; state_code: string;
}
/** Columns the screens need from the customers table. */
export const CUSTOMER_COLS = 'id, name, address, phone, pan, gstin, state_code';
