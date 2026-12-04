import { describe, expect, it } from 'vitest';
import { amountInWordsINR, financialYear, formatDocumentNumber, fromPaise, gstinChecksum, isValidGstin, isValidPan, priceAd, splitGst, toPaise } from './index.js';

describe('money', () => {
  it('converts rupees and paise exactly', () => {
    expect(toPaise('1234.5')).toBe(123450);
    expect(toPaise('0.07')).toBe(7);
    expect(toPaise(19.99)).toBe(1999);
    expect(fromPaise(123450)).toBe('1234.50');
    expect(() => toPaise('12.345')).toThrow();
    // 0.1 + 0.2 problem does not arise
    expect(fromPaise(toPaise('0.1') + toPaise('0.2'))).toBe('0.30');
  });
});

describe('priceAd', () => {
  it('prices column-centimetre display ads with discount and GST', () => {
    // 4 cols × 10 cm = 40 col-cm × ₹250 = ₹10,000; 10% off → ₹9,000; GST 5% → ₹450
    const r = priceAd({ widthColumns: 4, heightCm: 10, ratePerColumnCmPaise: 25000, discountPercent: 10, gstRatePercent: 5 });
    expect(r).toEqual({ columnCm: 40, grossPaise: 1000000, discountPaise: 100000, taxablePaise: 900000, taxPaise: 45000, totalPaise: 945000 });
  });
  it('multiplies by insertions and supports flat rates', () => {
    const r = priceAd({ flatRatePaise: 1500000, insertions: 3, discountPaise: 500000, gstRatePercent: 18 });
    expect(r.grossPaise).toBe(4500000);
    expect(r.taxPaise).toBe(720000);
    expect(r.totalPaise).toBe(4720000);
  });
  it('rounds half-up to the paisa', () => {
    // 2.5 × 3.3 = 8.25 col-cm × ₹99.99 = ₹824.9175 → ₹824.92
    expect(priceAd({ widthColumns: 2.5, heightCm: 3.3, ratePerColumnCmPaise: 9999, gstRatePercent: 0 }).grossPaise).toBe(82492);
  });
  it('rejects bad inputs', () => {
    expect(() => priceAd({ ratePerColumnCmPaise: 100, gstRatePercent: 5 })).toThrow(/width/);
    expect(() => priceAd({ flatRatePaise: 100, discountPaise: 200, gstRatePercent: 5 })).toThrow(/Discount/);
    expect(() => priceAd({ flatRatePaise: 100, discountPercent: 5, discountPaise: 1, gstRatePercent: 5 })).toThrow(/either/);
    expect(() => priceAd({ gstRatePercent: 5 })).toThrow(/rate/);
  });
});

describe('GST', () => {
  it('splits intra-state into CGST + SGST and inter-state into IGST', () => {
    expect(splitGst(900000, 5, '27', '27')).toEqual({ cgstPaise: 22500, sgstPaise: 22500, igstPaise: 0 });
    expect(splitGst(900000, 5, '27', '29')).toEqual({ cgstPaise: 0, sgstPaise: 0, igstPaise: 45000 });
  });
  it('validates GSTIN structure and checksum', () => {
    const body = '27AAPFU0939F1Z';
    const valid = body + gstinChecksum(body);
    expect(isValidGstin(valid)).toBe(true);
    expect(isValidGstin(valid.toLowerCase())).toBe(true);
    const wrong = body + (valid.endsWith('A') ? 'B' : 'A');
    expect(isValidGstin(wrong)).toBe(false);
    expect(isValidGstin('99AAPFU0939F1ZV'.replace('99', '45'))).toBe(false); // no such state
    expect(isValidGstin('27AAPFU0939F1Z')).toBe(false);
  });
  it('validates PAN', () => {
    expect(isValidPan('AAPFU0939F')).toBe(true);
    expect(isValidPan('AAPF0939FU')).toBe(false);
  });
});

describe('documents', () => {
  it('uses the Indian financial year (April–March, IST)', () => {
    expect(financialYear(new Date('2026-11-26T10:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T18:30:00Z'))).toBe('2027-28'); // 00:00 on 1 April IST
    expect(financialYear(new Date('2027-03-31T18:29:00Z'))).toBe('2026-27');
    expect(formatDocumentNumber('invoice', '2026-27', 42)).toBe('TT/INV/2026-27/00042');
  });
  it('writes amounts in words in the Indian system', () => {
    expect(amountInWordsINR(12500050)).toBe('Rupees One Lakh Twenty-Five Thousand and Fifty Paise Only');
    expect(amountInWordsINR(1234567890)).toBe('Rupees One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight and Ninety Paise Only');
    expect(amountInWordsINR(100)).toBe('Rupees One Only');
  });
});
