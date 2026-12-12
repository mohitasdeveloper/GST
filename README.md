# Laxmi Jewellers - GST Invoice App

Mobile-first GST invoicing for a jeweller: **Next.js 15 (App Router) + Supabase + Tailwind**, PDF bills rendered by headless Chromium so they match the original HTML bill.

## Features
- Customers with a one-tap **default address** (`Shivaji Nagar, Waldhuni / Kalyan - 421306`); name and address are mandatory.
- Invoice with **multiple items** (gold / silver / other, any purity), HSN default **7113**.
- Always **intra-state**: CGST 1.5% + SGST 1.5%, automatic **round-off** to the nearest rupee.
- **Auto-calculation per item** - fill any two, the third is calculated: `Total + Weight` (finds rate), `Weight x Rate` (finds total), `Total + Rate` (finds weight).
- Invoice number = FY quarter of the invoice date + running count that resets every financial year (`Q4-025`). Generated inside the database transaction, so there are no duplicates or gaps.
- **PAN mandatory when invoice total is above Rs 2,00,000** (checked in the form, the API and the database). Consignee is always the same as billed-to.
- **Edit any bill, before or after generating the PDF** (Edit invoice button): the invoice number never changes, the PDF is regenerated, and the invoice shows an "Edited Nx" badge. Cancelled bills are read-only.
- **Numbers only go up**: the next bill is always one higher than the highest number already used in that financial year - even after edits, cancellations, failed saves, or a manual database change. The New Invoice screen shows the upcoming number.
- **GST-compliant Tax Invoice** with every Rule 46 particular (see the checklist below), buyer GSTIN / state, and **Original / Duplicate / Triplicate** copies.
- **QR code on every bill**: scan it and the invoice PDF opens straight away, no login. The QR holds only a **random token**, never the invoice number (see "QR code" below).
- **Purchase bills** for old jewellery you buy from customers: weight, purity and stone deduction, priced on this purity or on pure metal, with the cash limits, PAN rule and seller ID built in (see "Purchase bills" below). Private: no QR or public link.
- PDF: view, download (single or all 3 copies), **share on WhatsApp** (phone share sheet), duplicate an invoice, cancel (invoices are never deleted).
- Single owner login. Row-level security on every table. Money is stored as integer paise (no floating-point errors).

## 1. Supabase setup
1. Create a project at supabase.com.
2. **SQL Editor** - pick ONE of these:
   - **New / empty project (the usual case):** open `supabase/setup_all.sql`, copy **all** of it into the SQL Editor and press **Run** once. It creates every table and function (it is 0001 to 0006 in one file). If Supabase shows a "potential issue / destructive" warning, choose *Run this query*: the only thing it drops is one of its own access rules, which it re-creates on the very next line. Nothing of yours is deleted.
   - **Project that already ran 0001-0003:** run `supabase/migrations/0004_gst_recipient_and_qr.sql`, then `0005_purchase_bills.sql`, then `0006_purchase_deduction.sql`.
   - **Project that already ran 0001-0004:** run `0005_purchase_bills.sql`, then `0006_purchase_deduction.sql`.
   - **Project that already ran 0001-0005:** run only `supabase/migrations/0006_purchase_deduction.sql`.
   - Run new migrations **before** you deploy this version of the app. They are safe to re-run (0004 also gives every existing invoice its own QR token).

   *Not sure which one you have?* Run `select to_regclass('public.customers') as customers, to_regclass('public.invoices') as invoices;` - if both columns say `null`, the tables don't exist yet: use `setup_all.sql`. (The error `relation "invoices" does not exist` means exactly that: a later migration was run before the tables from `0001_init.sql` existed.)
3. **Authentication -> Users -> Add user**: create your login (email + password, tick *Auto confirm*).
4. **Authentication -> Sign In / Providers**: turn **off** "Allow new users to sign up" (this is a single-owner app).
5. **Project Settings -> API**: copy the *Project URL* and the *anon / publishable key*.

## 2. Deploy on Vercel
1. Push this folder to a GitHub repository.
2. Vercel -> *Add New Project* -> import the repo (framework: Next.js is auto-detected).
3. Add environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and **`NEXT_PUBLIC_SITE_URL`** (your permanent domain, e.g. `https://bills.yourshop.in`: it is what gets printed in the QR codes).
4. Deploy, open the site, sign in. Open any invoice: the line under the buttons shows the exact address its QR opens - click it once to confirm it works.

The first PDF after a idle period takes a few seconds (Chromium cold start); later ones are quicker. The PDF route is set to `maxDuration = 60`, which the free Hobby plan allows.

## 3. Local development
```bash
npm install
cp .env.example .env.local        # fill in the two Supabase values
# PDFs locally need Chrome: set CHROME_PATH in .env.local (e.g. C:\Program Files\Google\Chrome\Application\chrome.exe)
npm run dev                       # http://localhost:3000
npm test                          # calculation tests (your sample bill is one of them)
npm run sample:pdf                # writes sample.pdf of the Q4-025 bill (needs CHROME_PATH on Windows/Mac)
```

## Shop details, logo and fonts
- Shop name, address, state + state code, bank, GSTIN, PAN, default address, purity buttons, optional extra terms: `src/config/shop.ts`. (A test checks that your GSTIN is valid and that its state code and PAN match the rest of this file.)
- Logo / shop-name / BIS images are downloaded from your original links and **embedded at build time** (`scripts/fetch-brand.mjs`), so PDFs never depend on other websites. Check the build log for `[brand] embedded ...`. To use your own files, drop `logo.png`, `name.png`, `bis.png` in `brand/` (see `brand/README.txt`).
- The PDF template is `src/lib/invoice-html.ts` - your original bill's look (fonts, bordered tables, grey header cells, header artwork) with A4 page rules, a per-page footer (`Invoice Q4-025 - Page 1 of 2`) and the compliance fields below. Server Linux has no Arial, so **Arimo** (same character widths as Arial) is embedded; it looks nearly identical.

## GST compliance checklist (what the bill now prints)
Mapped to Rule 46 of the CGST Rules, 2017 (tax invoice) and Rule 48 (copies). `src/lib/invoice-html.test.ts` fails if any of these is dropped from the bill.

| Requirement | On the bill |
|---|---|
| Document is a **Tax Invoice** | Title `TAX INVOICE` (it used to say `GST INVOICE`) |
| (a) Supplier name, address, GSTIN | Address, mobile, GSTIN, PAN and state under the logos; the shop name is the logo image, and also real text in the signature block (`For LAXMI JEWELLERS`) |
| (b) Consecutive serial no., max 16 chars, unique per FY | `Q4-025` (database-generated, never reused) |
| (c) Date of issue | `Invoice Date` |
| (d) Recipient name, address, **GSTIN if registered** | Receiver box; `GSTIN / UIN: <number>` or `Unregistered` (new customer field) |
| (e) Recipient **state name + code** (mandatory for unregistered buyers at Rs 50,000+), delivery address | `State: Maharashtra  State Code: 27` for billed-to and consignee (new customer field, default Maharashtra) |
| (f)(g)(h) HSN, description, quantity + unit | HSN column, particulars, weights with `GMS` |
| (i)-(l) Value, taxable value, CGST/SGST rate and amount | Per line and in the totals row |
| (n) Place of supply | `Place of Supply: Maharashtra (State Code: 27)` |
| (o) **Whether tax is payable on reverse charge** | `Tax payable on Reverse Charge: No` (was missing) |
| (p) Signature of supplier | `For LAXMI JEWELLERS ... Authorised Signatory` |
| Rule 48: invoice for goods in **triplicate**, each copy marked | `ORIGINAL FOR RECIPIENT`, `DUPLICATE FOR TRANSPORTER`, `TRIPLICATE FOR SUPPLIER`. The normal PDF is the Original; **Download all 3 copies** gives the full set |

Layout fixes at the same time: sender details were printed twice (header and again in a "Details of Sender" box); the round-off sat inside the last item's row; the total showed `60,000` while every other figure showed paise; the weight and rate columns had no units; an empty `PAN No.:` label printed for buyers without a PAN; and the rupee sign in the bold table headers could show as an empty box on the server (the bold font slice that holds it was not embedded). The amount column now reads `60,000.01 / Round off -0.01 / Total 60,000.00`.

## QR code
- Every bill carries a QR code. Scanning it opens `https://<your-site>/b/<token>`, which returns the invoice **PDF directly** (no login, no page in between). On iPhones it shows in the browser; Android Chrome usually downloads it and opens it in the PDF viewer.
- The `<token>` is **random** (122 random bits, made by the database) and is the *only* thing in the QR: no invoice number, name or amount. Nobody can guess or count their way to another bill, and a wrong token is a plain 404 that never even starts the PDF engine.
- The link is permanent for that invoice. If you **edit** the bill, the QR printed earlier still works and shows the corrected PDF; a **cancelled** bill opens with the CANCELLED watermark.
- Security model: the database tables stay closed to the public (row-level security). The only public door is the function `get_invoice_by_token`, which returns the printed fields of one invoice to someone who holds its exact token. The page itself is `src/app/b/[token]/route.ts`; the login check skips only paths under `/b/`.
- **Set `NEXT_PUBLIC_SITE_URL` to your permanent domain** and keep it. Printed QR codes keep pointing at the domain they were made with.
- To cut off one bill's link (for example a photo of a bill was shared publicly), run in the SQL editor: `update invoices set public_token = replace(gen_random_uuid()::text, '-', '') where invoice_no = 'Q4-025' and fy = '2025-26';`. The old QR stops working; the new PDF gets the new QR.
- This QR is **not** the GST *e-invoice* QR (see below).

## Purchase bills (old jewellery bought from customers)
Open **Purchases -> + New**. Pick the seller from your customers (or add one), fill in the items and how you paid, and print the bill for the seller to sign.

- **It is not a tax invoice and carries no GST.** The Finance Ministry's 2017 clarification is that old jewellery sold by an individual to a jeweller is not a supply made in the course of business, so there is no GST and no reverse charge on that purchase. The bill says so under its title. If the seller is selling as a business (for example another jeweller), they must give you *their* tax invoice instead; the form shows a note when the chosen customer has a GSTIN.
- **Numbers:** `PB-001`, `PB-002`... its own series, restarting each financial year. A cancelled bill keeps its number, and numbers are never reused.
- **Seller ID:** every bill records an ID proof (Aadhaar, voter ID, driving licence, passport, PAN card or other). For Aadhaar only the **last 4 digits** are accepted and stored, and the bill prints `XXXX XXXX 1234`.
- **The maths** (all done on the server, in exact whole numbers; the browser's totals are never trusted): net weight = gross - stones / other; fine weight = net x purity; amount = net x rate **or** fine x rate, whichever basis you choose per item (*rate for this purity*, or *rate for pure metal* such as the 24K rate). An optional **Less: melting / testing charges** line (you type the amount and the name) is taken off the item total and printed as its own line; the bill total is then rounded to the nearest rupee and shown as a Round off line. The printed columns always re-add: items - deduction + round off = total.
- **Rules the app enforces for you** (they use the amount you actually pay, after the deduction):

| Rule | What happens |
|---|---|
| Seller's **PAN above Rs 2,00,000** (Income-tax Rule 114B) | PAN becomes mandatory (a registered seller's GSTIN already contains the PAN) |
| **Cash above Rs 10,000** to one person in a day (Income-tax Sec 40A(3)) | A warning: such a payment can be disallowed as your business expense. Not blocked |
| **Cash of Rs 2,00,000 or more** (Income-tax Sec 269ST) | **Refused.** Cash paid earlier the same day to the same seller on other bills is added up. The database enforces it too |

- **Payment:** cash, UPI / bank, cheque, *against new jewellery*, or part cash. Only the cash part counts towards the limits above.
- **Printing:** the normal PDF is the **Seller's copy**; *Download both copies* adds the **Shop copy**. The seller signs (or gives a thumb impression) under a declaration that they own the jewellery and sell it freely; the wording is `PURCHASE.declaration` in `src/config/shop.ts`.
- **Private by design:** purchase bills hold the seller's ID details, so they have **no QR and no public link**. The PDF opens only while you are signed in.
- **Edit and cancel** work like invoices: an edit keeps the number and shows "Edited Nx"; a cancelled bill stays on record with a CANCELLED watermark.

## Needs your CA's decision (not changed by code)
- **E-invoicing**: if your aggregate turnover is above **Rs 5 crore**, B2B invoices must be reported to the government invoice portal and carry the IRN and the QR code it signs. This app does not do that, and the QR here cannot replace it.
- **Inter-state sales**: the app is intra-state only (CGST+SGST). If you ever *ship* goods to another state, that sale needs IGST 3% and the buyer's state as place of supply. A customer from another state who takes delivery at your counter is still a Maharashtra supply, which is what the bill prints.
- **HSN digits**: 4 digits are enough for turnover up to Rs 5 crore; above that, 6 digits are required on B2B invoices (e.g. `711319` gold jewellery). Change the default in `src/config/shop.ts` (`DEFAULT_HSN`) if that applies.
- **Hallmarking (BIS)**: BIS rules also expect bills for hallmarked articles to show the description, net weight, purity (carat and fineness) and hallmarking charges. Purity is printed in the particulars (e.g. `GOLD RING 91.6`); hallmarking charges as a separate line, and the HUID, are not captured yet.
- **Old jewellery given in exchange for new:** choose *Against new jewellery* and note the new invoice number. The app records the purchase only and does **not** reduce the new invoice. How GST applies to the new invoice when old gold is exchanged against it is a point where published views differ, so ask your CA how to value it.
- **Purchase-bill declaration:** the seller's declaration wording is a sensible default, not legal advice. Have it approved, and ask whether any local record-keeping rule applies to buying old gold.
- **One GST rate**: every item is taxed at 3% (CGST 1.5% + SGST 1.5%). Items with another rate (for example diamonds, or a separately billed service) are not supported.

## Good to know
- GST threshold/PAN rule and invoice-series rules should be confirmed with your CA; the PAN limit is one constant (`PAN_THRESHOLD_PAISE` in `src/lib/calc.ts`, plus the `20000000` check in `0001_init.sql`).
- When editing, the date can move only within the same quarter (so `Q4-025` still matches its date), and the customer details on the bill are refreshed from the customer record. Totals are always recalculated on the server.
- Cancelled invoices keep their number and print a CANCELLED watermark. Editing an already-issued GST invoice is your call - ask your CA whether corrections should instead be a credit/debit note.
- Dates and "today" use India time (IST).
