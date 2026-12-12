// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const state: { dayRows: { id: string; cash_paise: number }[] } = { dayRows: [] };
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: () => Promise.resolve({ data: 'PB-008' }),
    from: () => { const q: Record<string, unknown> = { select: () => q, eq: () => q, then: (res: (v: unknown) => unknown) => res({ data: state.dayRows }) }; return q; },
  }),
}));
const pushMock = vi.fn();
import PurchaseForm from '@/components/PurchaseForm';

const customers = [
  { id: 'c1', name: 'KAVITA VIJAY', address: 'Kalyan - 421306', phone: '9820012345', pan: null, gstin: null, state_code: '27' },
  { id: 'c2', name: 'REGISTERED TRADER', address: 'Bengaluru', phone: null, pan: 'AAGCR4375J', gstin: '29AAGCR4375J1ZU', state_code: '29' },
];
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  cleanup(); state.dayRows = []; pushMock.mockClear();
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'abc', purchaseNo: 'PB-008' }) }));
  vi.stubGlobal('fetch', fetchMock);
});

async function pickSeller(u: ReturnType<typeof userEvent.setup>, name = 'KAV') {
  await u.click(screen.getByPlaceholderText(/Search seller/));
  await u.type(screen.getByPlaceholderText(/Search seller/), name);
  await u.click(await screen.findByText(name === 'KAV' ? 'KAVITA VIJAY' : 'REGISTERED TRADER'));
}
async function fillItem(u: ReturnType<typeof userEvent.setup>, gross: string, rate: string, name = 'RING') {
  await u.type(screen.getByPlaceholderText('OLD BANGLE'), name);
  await u.type(screen.getByPlaceholderText('12.480'), gross);
  await u.type(screen.getByPlaceholderText('10500'), rate);
}
const panInput = () => screen.getByText(/^Seller's PAN/, { selector: 'label' }).parentElement!.querySelector('input') as HTMLInputElement;
const submitBtn = () => screen.getByRole('button', { name: /Generate purchase bill|Saving/ }) as HTMLButtonElement;

describe('PurchaseForm (real component, simulated browser)', () => {
  it('cannot be submitted until everything is filled, and says what is missing', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    expect(submitBtn().disabled).toBe(true); expect(screen.getByText('Select the seller')).toBeTruthy();
    await pickSeller(u);
    expect(screen.getByText('Item 1: enter the item name')).toBeTruthy();
    await fillItem(u, '5.220', '10500');
    expect(screen.getByText(/Enter the ID proof number|last 4 digits/)).toBeTruthy(); expect(submitBtn().disabled).toBe(true);
    await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    expect(submitBtn().disabled).toBe(false);
  });

  it('calculates live: net / fine weight, line amount and the bill total', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '12.480', '10500');
    await u.type(screen.getAllByPlaceholderText('0')[0], '0.640'); // stones (the first "0" box; the deduction box is further down)
    // net 11.840 ; fine = 11.840 x 91.6% = 10.846 ; amount (rate for this purity) = 11.840 x 10500 = 124,320
    expect(screen.getByDisplayValue('11.840')).toBeTruthy(); expect(screen.getByDisplayValue('10.845')).toBeTruthy();
    expect(screen.getByText('Amount ₹ 1,24,320.00')).toBeTruthy(); expect(screen.getByText('₹ 1,24,320')).toBeTruthy();
    // switch to "rate for pure metal": amount = fine 10.845 x 10500 = 113,872.50 -> total rounds to 113,873
    await u.click(screen.getByRole('button', { name: 'Rate for pure metal' }));
    expect(screen.getByText('Amount ₹ 1,13,872.50')).toBeTruthy(); expect(screen.getByText('₹ 1,13,873')).toBeTruthy(); expect(screen.getByText('Round off 0.50')).toBeTruthy();
  });

  it('sends exactly the typed inputs (no totals - the server recalculates)', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '5.220', '10500');
    await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    await u.click(submitBtn());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0]; const body = JSON.parse(init.body);
    expect(url).toBe('/api/purchases'); expect(init.method).toBe('POST');
    expect(body).toEqual({
      customerId: 'c1', purchaseDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), pan: null, idProofType: 'aadhaar', idProofNo: '4821',
      paymentMode: 'cash', cashPaise: null, paymentRef: '', deductionPaise: 0, deductionLabel: '',
      items: [{ name: 'RING', metal: 'gold', purityBp: 9160, grossWtMg: 5220, lessWtMg: 0, rateBasis: 'purity', ratePaise: 1_050_000 }],
    });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/purchases/abc?new=1'));
  });

  it('deduction: shown on its own, taken off the total, sent to the server, and cannot be as big as the items', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '5.220', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    expect(screen.getByText('₹ 54,810')).toBeTruthy(); expect(screen.queryByText(/^Less \d/)).toBeNull();
    const amount = screen.getByText('Amount (₹)', { selector: 'label' }).parentElement!.querySelector('input') as HTMLInputElement;
    await u.type(amount, '1000.50');
    expect(screen.getByText('₹ 53,810')).toBeTruthy();            // 54,810.00 - 1,000.50 = 53,809.50 -> rounds to 53,810
    expect(screen.getByText('Less 1,000.50')).toBeTruthy(); expect(screen.getByText('Round off 0.50')).toBeTruthy();
    await u.type(screen.getByPlaceholderText('Melting / testing charges'), 'Melting loss');
    await u.click(submitBtn()); await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ deductionPaise: 100_050, deductionLabel: 'Melting loss' });
    cleanup(); fetchMock.mockClear();
    const v = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(v); await fillItem(v, '5.220', '10500'); await v.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    const amount2 = screen.getByText('Amount (₹)', { selector: 'label' }).parentElement!.querySelector('input') as HTMLInputElement;
    await v.type(amount2, '54810');
    expect(screen.getByText(/deduction must be less than the total/)).toBeTruthy(); expect(submitBtn().disabled).toBe(true);
  });

  it('with no deduction the payload says so', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '5.220', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    await u.click(submitBtn()); await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ deductionPaise: 0, deductionLabel: '' });
  });

  it('Aadhaar field accepts only 4 digits', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    const box = screen.getByPlaceholderText('last 4 digits only') as HTMLInputElement;
    await u.type(box, '12ab3456789'); expect(box.value).toBe('1234');
  });

  it('warns above Rs 10,000 cash (Sec 40A(3)) and the warning goes away when paid by UPI', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '5.220', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    expect(screen.getByText(/40A\(3\)/)).toBeTruthy(); expect(submitBtn().disabled).toBe(false); // a warning, not a block
    await u.click(screen.getByRole('button', { name: 'UPI / Bank' }));
    expect(screen.queryByText(/40A\(3\)/)).toBeNull();
  });

  it('blocks cash of Rs 2,00,000 or more (Sec 269ST), and PAN becomes mandatory above Rs 2,00,000', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '20', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821'); // Rs 2,10,000
    expect(screen.getByText(/PAN is mandatory above/)).toBeTruthy();
    await u.type(panInput(), 'ABCDE1234F');
    expect(screen.getAllByText(/269ST/).length).toBeGreaterThan(0); expect(submitBtn().disabled).toBe(true);
    await u.click(screen.getByRole('button', { name: 'UPI / Bank' }));
    expect(submitBtn().disabled).toBe(false);
  });

  it('part cash: needs a cash amount, and only that part counts towards the limits', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '20', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    await u.type(panInput(), 'ABCDE1234F');
    await u.click(screen.getByRole('button', { name: 'Part cash' }));
    expect(screen.getByText(/enter the cash amount/)).toBeTruthy(); expect(submitBtn().disabled).toBe(true);
    await u.type(screen.getByPlaceholderText('5000'), '9000');
    expect(submitBtn().disabled).toBe(false); expect(screen.queryByText(/40A\(3\)/)).toBeNull(); // 9,000 cash is under Rs 10,000
    await u.click(submitBtn()); await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ paymentMode: 'mixed', cashPaise: 900_000, pan: 'ABCDE1234F' });
  });

  it('adds up cash already paid to the same seller today (from earlier bills)', async () => {
    state.dayRows = [{ id: 'other', cash_paise: 14_000_000 }]; // Rs 1,40,000 earlier today
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '6', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821'); // Rs 63,000 cash => 2,03,000
    await waitFor(() => expect(screen.getAllByText(/269ST/).length).toBeGreaterThan(0)); expect(submitBtn().disabled).toBe(true);
  });

  it('a GST-registered customer gets the "ask for their tax invoice" note, and their PAN is filled in', async () => {
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u, 'REG');
    expect(screen.getByText(/ask for their tax invoice/)).toBeTruthy(); expect(panInput().value).toBe('AAGCR4375J');
  });

  it('shows the next bill number; edit mode keeps the number and sends PUT', async () => {
    const u = userEvent.setup(); const { unmount } = render(<PurchaseForm customers={customers} />);
    await waitFor(() => expect(screen.getByText(/Bill number will be PB-008/)).toBeTruthy()); unmount();
    render(<PurchaseForm customers={customers} editing={{ id: 'e1', purchaseNo: 'PB-003', minDate: '2026-04-01', maxDate: '2027-03-31' }}
      initial={{ customerId: 'c1', date: '2026-12-11', idType: 'voter', idNo: 'ABC1234567', mode: 'upi_bank', ref: 'UTR 9',
        deduction: '150.00', deductionLabel: 'Testing',
        items: [{ key: 'x', name: 'CHAIN', metal: 'gold', purity: '91.6', gross: '2.000', less: '', basis: 'purity', rate: '10000' }] }} />);
    expect(screen.getByText('Edit purchase bill PB-003')).toBeTruthy(); expect(screen.getByText(/Bill number PB-003 stays the same/)).toBeTruthy();
    await u.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/api/purchases/e1'); expect(fetchMock.mock.calls[0][1].method).toBe('PUT');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ idProofType: 'voter', idProofNo: 'ABC1234567', paymentMode: 'upi_bank', paymentRef: 'UTR 9', deductionPaise: 15_000, deductionLabel: 'Testing' });
  });

  it('shows the server\'s message if saving fails, and lets the user retry', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Cash of ₹2,00,000 or more...' }) });
    const u = userEvent.setup(); render(<PurchaseForm customers={customers} />);
    await pickSeller(u); await fillItem(u, '5.220', '10500'); await u.type(screen.getByPlaceholderText('last 4 digits only'), '4821');
    await u.click(submitBtn());
    expect(await screen.findByText(/Cash of ₹2,00,000 or more/)).toBeTruthy(); expect(pushMock).not.toHaveBeenCalled(); expect(submitBtn().disabled).toBe(false);
  });
});
