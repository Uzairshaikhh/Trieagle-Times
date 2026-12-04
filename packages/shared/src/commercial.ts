/**
 * Commercial maths for advertising: bookings, GST and invoices.
 * All money is handled as INTEGER PAISE to avoid floating-point errors; rupee strings
 * ("1234.50") are produced only at the edges. Rounding is half-up to the paisa.
 *
 * Tax rates, SAC codes and invoice wording are configuration — confirm them with the
 * publisher's tax adviser. Nothing here asserts a statutory rate.
 */

export const toPaise = (rupees: string | number): number => {
  const s = typeof rupees === 'number' ? rupees.toFixed(2) : rupees.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid amount: ${rupees}`);
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const p = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return s.startsWith('-') ? -p : p;
};
export const fromPaise = (p: number): string => {
  const sign = p < 0 ? '-' : '';
  const a = Math.abs(Math.round(p));
  return `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
};
/** Half-up rounding of a non-negative rational number of paise. */
const roundHalfUp = (x: number) => Math.floor(x + 0.5 + 1e-9);

export interface PricingInput {
  /** Column-centimetre pricing (print display ads). */
  widthColumns?: number | null;
  heightCm?: number | null;
  ratePerColumnCmPaise?: number | null;
  /** Flat pricing (front-page strips, web banners, classifieds packages). */
  flatRatePaise?: number | null;
  /** Number of insertions (dates) covered by this line. */
  insertions?: number;
  discountPercent?: number | null;
  discountPaise?: number | null;
  gstRatePercent: number;
}

export interface PricingResult {
  columnCm: number | null;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
}

export function priceAd(i: PricingInput): PricingResult {
  const insertions = i.insertions ?? 1;
  if (!Number.isInteger(insertions) || insertions < 1) throw new Error('Insertions must be a positive integer');
  let columnCm: number | null = null;
  let unit: number;
  if (i.ratePerColumnCmPaise != null) {
    if (!i.widthColumns || !i.heightCm || i.widthColumns <= 0 || i.heightCm <= 0) throw new Error('Column-centimetre pricing needs width (columns) and height (cm)');
    columnCm = Math.round(i.widthColumns * i.heightCm * 100) / 100;
    unit = roundHalfUp(columnCm * i.ratePerColumnCmPaise);
  } else if (i.flatRatePaise != null) {
    unit = i.flatRatePaise;
  } else throw new Error('A rate is required');
  const gross = unit * insertions;
  if (i.discountPercent != null && i.discountPaise != null) throw new Error('Use either a discount percentage or an amount, not both');
  const discount = i.discountPercent != null ? roundHalfUp((gross * i.discountPercent) / 100) : (i.discountPaise ?? 0);
  if (discount < 0 || discount > gross) throw new Error('Discount must be between zero and the gross amount');
  if (i.gstRatePercent < 0 || i.gstRatePercent > 28) throw new Error('GST rate out of range');
  const taxable = gross - discount;
  const tax = roundHalfUp((taxable * i.gstRatePercent) / 100);
  return { columnCm, grossPaise: gross, discountPaise: discount, taxablePaise: taxable, taxPaise: tax, totalPaise: taxable + tax };
}

/**
 * Splits GST for an invoice line. Intra-state supply (supplier state = place of supply)
 * → CGST + SGST at half the rate each; otherwise IGST.
 */
export function splitGst(taxablePaise: number, ratePercent: number, supplierStateCode: string, placeOfSupplyStateCode: string) {
  if (supplierStateCode === placeOfSupplyStateCode) {
    const half = roundHalfUp((taxablePaise * ratePercent) / 200);
    return { cgstPaise: half, sgstPaise: half, igstPaise: 0 };
  }
  return { cgstPaise: 0, sgstPaise: 0, igstPaise: roundHalfUp((taxablePaise * ratePercent) / 100) };
}

/** GSTIN: 2-digit state code + PAN + entity number + 'Z' + checksum (base-36 mod algorithm). */
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function gstinChecksum(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = B36.indexOf(first14[i]!);
    if (v < 0) throw new Error('Invalid GSTIN character');
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36]!;
}
export function isValidGstin(gstin: string): boolean {
  const g = gstin.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  const state = Number(g.slice(0, 2));
  if (state < 1 || (state > 38 && state !== 97 && state !== 99)) return false;
  return gstinChecksum(g.slice(0, 14)) === g[14];
}
export const isValidPan = (pan: string) => /^[A-Z]{5}\d{4}[A-Z]$/.test(pan.trim().toUpperCase());
export const gstinStateCode = (gstin: string) => gstin.trim().slice(0, 2);

/** Indian financial year label for a date (April–March, IST): 2026-11-26 → "2026-27". */
export function financialYear(d: Date = new Date()): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const DOCUMENT_PREFIX = { invoice: 'TT/INV', booking: 'TT/BK', receipt: 'TT/RCT', grievance: 'TT/GRV', submission: 'TT/SUB', enquiry: 'TT/ENQ' } as const;
export type DocumentKind = keyof typeof DOCUMENT_PREFIX;
/** e.g. TT/INV/2026-27/00042 — consecutive within a financial year (sequence kept in the DB). */
export const formatDocumentNumber = (kind: DocumentKind, fy: string, n: number) => `${DOCUMENT_PREFIX[kind]}/${fy}/${String(n).padStart(5, '0')}`;

/** Indian-system amount in words: 125000.50 → "Rupees One Lakh Twenty-Five Thousand and Fifty Paise Only". */
export function amountInWordsINR(paise: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number) => (n < 20 ? ones[n]! : tens[Math.floor(n / 10)]! + (n % 10 ? `-${ones[n % 10]}` : ''));
  const three = (n: number) => [n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred` : '', n % 100 ? two(n % 100) : ''].filter(Boolean).join(' ');
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 1e7);
    if (crore) parts.push(`${words(crore)} Crore`);
    n %= 1e7;
    const lakh = Math.floor(n / 1e5);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    n %= 1e5;
    const thousand = Math.floor(n / 1000);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    n %= 1000;
    if (n) parts.push(three(n));
    return parts.join(' ');
  };
  const p = Math.round(Math.abs(paise));
  const r = Math.floor(p / 100);
  const ps = p % 100;
  return `Rupees ${words(r)}${ps ? ` and ${two(ps)} Paise` : ''} Only`;
}

/** Booking lifecycle. */
export const BOOKING_TRANSITIONS: Record<string, readonly string[]> = {
  ENQUIRY: ['RESERVED', 'CONFIRMED', 'CANCELLED'],
  RESERVED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PLACED', 'CANCELLED'],
  PLACED: ['PUBLISHED', 'CONFIRMED', 'CANCELLED'],
  PUBLISHED: [],
  CANCELLED: [],
};

/** GST state / union-territory codes (first two digits of a GSTIN). */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};
export const placeOfSupplyLabel = (code: string | null | undefined) => (code ? `${code}${GST_STATES[code] ? ` – ${GST_STATES[code]}` : ''}` : '—');
