export const SHOP = {
  name: 'Laxmi Jewellers',
  addr1: 'Shop no.3, Ashtvinayak Darshan, Kalyan-Ambernath Road,',
  addr2: 'Shivaji Nagar, Waldhuni, Kalyan (W) - 421306',
  mobile: '7506216322',
  gstin: '27AVAPM0937D1ZW',
  pan: 'AVAPM0937D',
  // GST state of the shop. MUST match the first two digits of the GSTIN (checked by a unit test).
  state: 'Maharashtra',
  stateCode: '27',
  bank: { name: 'KJSB Bank', branch: 'Rambaug Branch', account: '003011100003352', ifsc: 'KJSB0000003' },
  jurisdiction: 'Kalyan',
  /** Extra lines printed under "Terms" on every bill (return / exchange policy etc.). Leave empty if none. */
  terms: [] as string[],
} as const;

/**
 * Every sale is an over-the-counter / same-state supply: place of supply = the shop's state
 * (Sec. 10(1)(c) IGST Act - goods not moved), so CGST + SGST always apply.
 */
export const PLACE_OF_SUPPLY = { state: SHOP.state, code: SHOP.stateCode } as const;

/** Pre-filled (and one-tap) address for new customers. */
export const DEFAULT_ADDRESS = 'Shivaji Nagar, Waldhuni\nKalyan - 421306';
export const DEFAULT_HSN = '7113';

export const PURITIES: Record<'gold' | 'silver' | 'other', string[]> = {
  gold: ['91.6', '75', '99.9', '58.5'],
  silver: ['92.5', '99.9', '80'],
  other: [],
};

/** Purchase bills: old jewellery bought from the public. Edit the wording freely (ask your CA / lawyer to approve it). */
export const PURCHASE = {
  /** Printed under the title. States why there is no GST on this document. */
  notice: 'Old / used jewellery purchased from an individual. Not a tax invoice - no GST is charged on this purchase.',
  /** The seller signs under this (it also acts as their receipt). */
  declaration:
    'I declare that I am the lawful owner of the jewellery sold above, that it is not stolen, pledged or under any dispute, '
    + 'and that I am selling it of my own free will, not in the course of any business. I have received the amount shown on this bill.',
  /** Extra lines printed under the declaration. */
  terms: [] as string[],
};
