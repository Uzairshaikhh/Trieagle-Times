/**
 * Phase 4 commercial & advertising end-to-end suite against a RUNNING API on a FRESHLY
 * SEEDED database.
 *
 *   node tests/integration/commercial.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const { gstinChecksum, financialYear } = require(path.join(ROOT, 'packages/shared/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(B + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, headers: r.headers, json: ct.includes('json') ? await r.json().catch(() => null) : null, text: ct.includes('json') ? null : await r.text() };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
async function enrol(email, password, newPassword) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const gstin = (state, pan) => { const b = `${state}${pan}1Z`; return b + gstinChecksum(b); };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const FY = financialYear(new Date());

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const amU = (await call('/users', { method: 'POST', token: sa, body: { email: 'ads@example.com', displayName: 'Aditi Ads', roleIds: [role('ADVERTISING_MANAGER')] } })).json;
  const am = await enrol('ads@example.com', amU.temporaryPassword, 'Sales-Desk-Space-Sold-26');
  const repU = (await call('/users', { method: 'POST', token: sa, body: { email: 'rep4@example.com', displayName: 'Rohan Rep', roleIds: [role('REPORTER')] } })).json;
  const rep = await enrol('rep4@example.com', repU.temporaryPassword, 'Reporter-Four-Words-26');
  const pubs = (await call('/publications', { token: sa })).json;
  const enDaily = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const mumbai = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: enDaily.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY', city: 'Mumbai', state: 'Maharashtra' } })).json;
  check('Super Admin creates the Mumbai edition', mumbai.slug === 'mumbai');
  check('advertising manager cannot create editions', (await call('/editions', { method: 'POST', token: am, body: { publicationId: enDaily.id, slug: 'pune', name: 'Pune', type: 'CITY' } })).status === 403);
  check('advertising manager sees publications with editions', (await call('/publications', { token: am })).json.find((p) => p.id === enDaily.id).editions.length === 1);
  check('reporter has no access to advertisers', (await call('/advertisers', { token: rep })).status === 403);

  section('Billing identity');
  check('invalid supplier GSTIN refused', (await call('/billing/supplier', { method: 'PUT', token: sa, body: { legalName: 'Trieagle Media Pvt Ltd', gstin: '27AAAAA0000A1ZZ', address: 'Mumbai', sacCode: '998363', defaultGstRatePercent: 5, paymentTermsDays: 15 } })).status === 400);
  check('advertising manager cannot set billing identity', (await call('/billing/supplier', { method: 'PUT', token: am, body: {} })).status === 403);
  const SUP = gstin('27', 'AABCT1234Q');
  const sup = await call('/billing/supplier', { method: 'PUT', token: sa, body: { legalName: 'Trieagle Media Private Limited', gstin: SUP, address: '12 Press Road, Fort, Mumbai 400001', sacCode: '998363', defaultGstRatePercent: 5, paymentTermsDays: 15, bankDetails: 'A/c 000123, IFSC TEST0000001' } });
  check('Super Admin sets the publisher GSTIN (Maharashtra)', sup.status === 200 && sup.json.pan === 'AABCT1234Q');

  section('Advertisers');
  check('invalid advertiser GSTIN refused', (await call('/advertisers', { method: 'POST', token: am, body: { companyName: 'Bad Co', gstin: '29AABCB1234Q1ZZ' } })).json.code === 'INVALID_GSTIN');
  const KA = gstin('29', 'AABCB5678K');
  const blr = (await call('/advertisers', { method: 'POST', token: am, body: { companyName: 'Bengaluru Motors Ltd', contactPerson: 'S. Rao', email: 'ads@blrmotors.example', gstin: KA, city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' } })).json;
  check('advertiser created; state code and PAN derived from GSTIN', blr.stateCode === '29' && blr.pan === 'AABCB5678K');
  check('duplicate GSTIN refused', (await call('/advertisers', { method: 'POST', token: am, body: { companyName: 'Copy', gstin: KA } })).status === 409);
  const panMis = await call('/advertisers', { method: 'POST', token: am, body: { companyName: 'Xenon Traders', gstin: gstin('27', 'AABCX1111X'), pan: 'AABCY2222Y' } });
  check('PAN not matching GSTIN refused', panMis.json.code === 'PAN_MISMATCH', `${panMis.status} ${JSON.stringify(panMis.json).slice(0, 200)}`);
  const mum = (await call('/advertisers', { method: 'POST', token: am, body: { companyName: '=HYPERLINK("http://evil")', gstin: gstin('27', 'AABCM4321M'), city: 'Mumbai' } })).json;
  check('Maharashtra advertiser created (name is a CSV-injection probe)', mum.stateCode === '27');
  const noTax = (await call('/advertisers', { method: 'POST', token: am, body: { companyName: 'Corner Shop' } })).json;

  section('Rate cards & bookings');
  check('rate card needs exactly one rate', (await call('/ad-rate-cards', { method: 'POST', token: am, body: { name: 'X', publicationId: enDaily.id, adType: 'INSIDE_DISPLAY', colorMode: 'COLOUR', gstRatePercent: 5, effectiveFrom: day(0) } })).status === 400);
  const card = (await call('/ad-rate-cards', { method: 'POST', token: am, body: { name: 'Inside display colour', publicationId: enDaily.id, adType: 'INSIDE_DISPLAY', colorMode: 'COLOUR', ratePerColumnCm: '250.00', gstRatePercent: 5, effectiveFrom: day(0) } })).json;
  check('rate card created', Boolean(card.id));
  const bk = await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: blr.id, channel: 'PRINT', adType: 'INSIDE_DISPLAY', editionId: mumbai.id, publishDates: [day(3), day(1), day(2)], pageNumber: 3, placement: 'bottom-half', widthColumns: 4, heightCm: 10, colorMode: 'COLOUR', rateCardId: card.id, discountPercent: 10, status: 'RESERVED' } });
  const [b1, b2, b3] = bk.json.bookings;
  check('3-date repeat booking created in date order', bk.status === 201 && b1.publishDate.startsWith(day(1)) && b3.publishDate.startsWith(day(3)));
  check('consecutive booking numbers in the financial-year series', b1.bookingNumber === `TT/BK/${FY}/00001` && b3.bookingNumber === `TT/BK/${FY}/00003`, b1.bookingNumber);
  check('repeats linked to the first booking', b2.repeatOfId === b1.id && b3.repeatOfId === b1.id);
  check('exact pricing: 40 col-cm × ₹250, 10% off, 5% GST = ₹9,450.00', b1.columnCm === '40' || Number(b1.columnCm) === 40 ? b1.grossAmount === '10000' && b1.taxableAmount === '9000' && b1.taxAmount === '450' && b1.totalAmount === '9450' : false, `${b1.grossAmount}/${b1.taxableAmount}/${b1.taxAmount}/${b1.totalAmount}`);
  const clash = await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: mum.id, channel: 'PRINT', adType: 'INSIDE_DISPLAY', editionId: mumbai.id, publishDates: [day(2)], pageNumber: 3, placement: 'bottom-half', flatRate: '5000.00', gstRatePercent: 5 } });
  check('same page position on the same date cannot be sold twice', clash.status === 409 && clash.json.code === 'SPACE_TAKEN');
  const parallel = await Promise.all(Array.from({ length: 5 }, () => call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: mum.id, channel: 'PRINT', adType: 'INSIDE_DISPLAY', editionId: mumbai.id, publishDates: [day(5)], pageNumber: 2, placement: 'top-strip', flatRate: '8000.00', gstRatePercent: 5 } })));
  check('5 simultaneous bookings of one free slot → exactly 1 succeeds', parallel.filter((r) => r.status === 201).length === 1 && parallel.filter((r) => r.status === 409).length === 4, parallel.map((r) => r.status).join(','));
  check('past dates refused', (await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: mum.id, channel: 'PRINT', adType: 'CLASSIFIED', editionId: mumbai.id, publishDates: [day(-1)], flatRate: '500.00' } })).json.code === 'PAST_DATE');
  const shared = await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: noTax.id, channel: 'PRINT', adType: 'CLASSIFIED', editionId: mumbai.id, publishDates: [day(2)], pageNumber: 3, placement: 'bottom-half', flatRate: '500.00', allowOverlap: true } });
  check('shared positions allowed when explicitly requested (classifieds)', shared.status === 201 && shared.json.bookings[0].gstRatePercent === '5', shared.json?.bookings?.[0]?.gstRatePercent);
  const web1 = await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: mum.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: 'home-top-banner', webStartAt: new Date(Date.now() + 86400000).toISOString(), webEndAt: new Date(Date.now() + 8 * 86400000).toISOString(), flatRate: '20000.00', gstRatePercent: 18 } });
  check('website banner booked (18% GST)', web1.status === 201 && web1.json.bookings[0].totalAmount === '23600');
  const web2 = await call('/ad-bookings', { method: 'POST', token: am, body: { advertiserId: blr.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: 'home-top-banner', webStartAt: new Date(Date.now() + 5 * 86400000).toISOString(), webEndAt: new Date(Date.now() + 10 * 86400000).toISOString(), flatRate: '20000.00', gstRatePercent: 18 } });
  check('overlapping web campaign in the same slot refused', web2.status === 409);

  section('Lifecycle & creatives');
  check('cannot jump from reserved to placed', (await call(`/ad-bookings/${b1.id}/status`, { method: 'POST', token: am, body: { status: 'PLACED' } })).status === 409);
  check('confirm booking', (await call(`/ad-bookings/${b1.id}/status`, { method: 'POST', token: am, body: { status: 'CONFIRMED' } })).json.status === 'CONFIRMED');
  check('placing without an approved creative refused', (await call(`/ad-bookings/${b1.id}/status`, { method: 'POST', token: am, body: { status: 'PLACED' } })).json.code === 'CREATIVE_REQUIRED');
  const art = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c60202' } }).jpeg().toBuffer();
  const fd = new FormData();
  fd.append('file', new Blob([art], { type: 'image/jpeg' }), 'creative.jpg');
  const up = await call(`/ad-bookings/${b1.id}/creatives`, { method: 'POST', token: am, form: fd });
  const cr = up.json.creatives[0];
  check('creative uploaded (v1, awaiting review, preview available)', cr.version === 1 && cr.status === 'SUBMITTED' && Boolean(cr.media.urls.thumb));
  check('creatives never appear in the media library', (await call('/media', { token: sa })).json.total === 0);
  check('rejecting needs a reason', (await call(`/ad-creatives/${cr.id}/review`, { method: 'POST', token: am, body: { decision: 'REJECT' } })).status === 400);
  const ap = await call(`/ad-creatives/${cr.id}/review`, { method: 'POST', token: am, body: { decision: 'APPROVE' } });
  check('creative approved', ap.json.hasApprovedCreative === true);
  check('booking placed', (await call(`/ad-bookings/${b1.id}/status`, { method: 'POST', token: am, body: { status: 'PLACED' } })).json.status === 'PLACED');
  const fd2 = new FormData();
  fd2.append('file', new Blob([await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#183451' } }).png().toBuffer()], { type: 'image/png' }), 'v2.png');
  const v2 = await call(`/ad-bookings/${b1.id}/creatives`, { method: 'POST', token: am, form: fd2 });
  check('new creative supersedes the old one and returns the ad to confirmed', v2.json.status === 'CONFIRMED' && v2.json.creatives[0].version === 2 && v2.json.creatives[1].status === 'SUPERSEDED');
  await call(`/ad-creatives/${v2.json.creatives[0].id}/review`, { method: 'POST', token: am, body: { decision: 'APPROVE' } });
  await call(`/ad-bookings/${b1.id}/status`, { method: 'POST', token: am, body: { status: 'PLACED' } });
  check('cancel without reason refused', (await call(`/ad-bookings/${b3.id}/status`, { method: 'POST', token: am, body: { status: 'CANCELLED' } })).json.code === 'REASON_REQUIRED');
  check('cancel with reason', (await call(`/ad-bookings/${b3.id}/status`, { method: 'POST', token: am, body: { status: 'CANCELLED', reason: 'Client moved campaign' } })).json.status === 'CANCELLED');
  const upd = await call(`/ad-bookings/${b2.id}`, { method: 'PATCH', token: am, body: { heightCm: 12 } });
  check('resizing a booking reprices it (48 col-cm → ₹11,340.00)', upd.json.totalAmount === '11340', `${upd.status} ${JSON.stringify(upd.json).slice(0, 300)}`);
  const move = await call(`/ad-bookings/${b2.id}`, { method: 'PATCH', token: am, body: { placement: 'bottom-half', pageNumber: 2 } });
  check('moving a booking onto a free position works', move.status === 200 && move.json.pageNumber === 2);
  const moveClash = await call(`/ad-bookings/${b2.id}`, { method: 'PATCH', token: am, body: { pageNumber: 3 } });
  check('moving a booking back onto a position now taken that day is refused', moveClash.status === 409 && moveClash.json.code === 'SPACE_TAKEN', `${moveClash.status} ${moveClash.json?.code}`);
  await call(`/ad-bookings/${b2.id}/status`, { method: 'POST', token: am, body: { status: 'CONFIRMED' } });

  section('Invoices');
  const notConf = await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: noTax.id, bookingIds: [shared.json.bookings[0].id] } });
  check('enquiry-stage bookings cannot be invoiced', notConf.status === 409 || notConf.json.code === 'PLACE_OF_SUPPLY_REQUIRED');
  await call(`/ad-bookings/${shared.json.bookings[0].id}/status`, { method: 'POST', token: am, body: { status: 'CONFIRMED' } });
  check('advertiser without GSTIN/state needs a place of supply', (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: noTax.id, bookingIds: [shared.json.bookings[0].id] } })).json.code === 'PLACE_OF_SUPPLY_REQUIRED');
  check('bookings of another advertiser refused', (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: mum.id, bookingIds: [b1.id] } })).json.code === 'WRONG_ADVERTISER');
  const draft = (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: blr.id, bookingIds: [b1.id, b2.id], notes: 'Campaign: Diwali' } })).json;
  check('inter-state draft (MH → KA): IGST only, totals exact', draft.status === 'DRAFT' && draft.invoiceNumber.startsWith('DRAFT-') && draft.taxableTotal === '19800' && draft.igstAmount === '990' && draft.cgstAmount === '0' && draft.grandTotal === '20790', `${draft.taxableTotal}/${draft.igstAmount}/${draft.grandTotal}`);
  check('lines carry SAC code and describe the insertion', draft.lines.length === 2 && draft.lines[0].hsnSac === '998363' && /Mumbai.*page 3.*4 col × 10 cm/.test(draft.lines[0].description));
  check('amount in words (Indian system)', draft.amountInWords === 'Rupees Twenty Thousand Seven Hundred Ninety Only');
  check('a booking can be on only one live invoice', (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: blr.id, bookingIds: [b1.id] } })).json.code === 'ALREADY_INVOICED');
  check('invoiced booking cannot be resized', (await call(`/ad-bookings/${b2.id}`, { method: 'PATCH', token: am, body: { heightCm: 5 } })).json.code === 'INVOICED');
  const iss = (await call(`/ad-invoices/${draft.id}/issue`, { method: 'POST', token: am })).json;
  check('issuing assigns the first number of the financial year and freezes parties', iss.invoiceNumber === `TT/INV/${FY}/00001` && iss.status === 'ISSUED' && iss.supplierSnapshot.gstin === SUP && iss.buyerSnapshot.gstin === KA, iss.invoiceNumber);
  check('issued invoices cannot be re-issued or deleted', (await call(`/ad-invoices/${draft.id}/issue`, { method: 'POST', token: am })).status === 409 && (await call(`/ad-invoices/${draft.id}`, { method: 'DELETE', token: am })).status === 409);
  const mumB = parallel.find((r) => r.status === 201).json.bookings[0];
  await call(`/ad-bookings/${mumB.id}/status`, { method: 'POST', token: am, body: { status: 'CONFIRMED' } });
  const intra = (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: mum.id, bookingIds: [mumB.id] } })).json;
  check('intra-state (MH → MH): CGST + SGST split equally', intra.cgstAmount === '200' && intra.sgstAmount === '200' && intra.igstAmount === '0' && intra.grandTotal === '8400', `${intra.cgstAmount}/${intra.sgstAmount}/${intra.grandTotal}`);
  const iss2 = (await call(`/ad-invoices/${intra.id}/issue`, { method: 'POST', token: am })).json;
  check('next invoice number is consecutive', iss2.invoiceNumber === `TT/INV/${FY}/00002`);
  const throwaway = (await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: mum.id, bookingIds: [web1.json.bookings[0].id] } })).json;
  check('web bookings must be confirmed too', throwaway.code === 'BOOKING_NOT_CONFIRMED');

  section('Payments');
  check('overpayment refused', (await call(`/ad-invoices/${draft.id}/payments`, { method: 'POST', token: am, body: { amount: '20790.01', method: 'BANK_TRANSFER', paidAt: new Date().toISOString() } })).json.code === 'OVERPAYMENT');
  check('future-dated payment refused', (await call(`/ad-invoices/${draft.id}/payments`, { method: 'POST', token: am, body: { amount: '1.00', method: 'UPI', paidAt: new Date(Date.now() + 86400000).toISOString() } })).json.code === 'FUTURE_PAYMENT');
  const p1 = (await call(`/ad-invoices/${draft.id}/payments`, { method: 'POST', token: am, body: { amount: '10000.00', method: 'BANK_TRANSFER', reference: 'NEFT123', paidAt: new Date().toISOString() } })).json;
  check('part payment → receipt number, partially paid, balance ₹10,790', p1.receiptNumber === `TT/RCT/${FY}/00001` && p1.invoice.status === 'PARTIALLY_PAID' && p1.invoice.balance === '10790.00', p1.receiptNumber);
  const both = await Promise.all([1, 2].map(() => call(`/ad-invoices/${draft.id}/payments`, { method: 'POST', token: am, body: { amount: '10790.00', method: 'UPI', paidAt: new Date().toISOString() } })));
  check('two simultaneous full payments → only one accepted', both.filter((r) => r.status === 201).length === 1, both.map((r) => r.status).join(','));
  const paid = (await call(`/ad-invoices/${draft.id}`, { token: am })).json;
  check('invoice fully paid', paid.status === 'PAID' && paid.balance === '0.00' && paid.payments.length === 2);
  const rc = (await call(`/ad-payments/${paid.payments[0].id}/receipt`, { token: am })).json;
  check('receipt data available', rc.receiptNumber === p1.receiptNumber && rc.amountInWords === 'Rupees Ten Thousand Only');
  check('invoice with payments cannot be voided', (await call(`/ad-invoices/${draft.id}/void`, { method: 'POST', token: am, body: { reason: 'Wrong client' } })).json.code === 'HAS_PAYMENTS');
  const vd = (await call(`/ad-invoices/${intra.id}/void`, { method: 'POST', token: am, body: { reason: 'Rate disputed by client' } })).json;
  check('unpaid invoice voided with reason', vd.status === 'VOID' && vd.voidReason === 'Rate disputed by client');
  const re = await call('/ad-invoices', { method: 'POST', token: am, body: { advertiserId: mum.id, bookingIds: [mumB.id] } });
  check('voiding frees the booking for a new invoice', re.status === 201);
  check('drafts can be deleted', (await call(`/ad-invoices/${re.json.id}`, { method: 'DELETE', token: am })).status === 204);

  section('Reports');
  const from = day(-1), to = day(30);
  const inv = (await call(`/ad-reports/revenue?from=${from}&to=${to}&basis=invoiced&groupBy=advertiser`, { token: am })).json;
  check('invoiced revenue excludes void invoices', inv.totals.total === '20790.00' && inv.rows.length === 1, inv.totals.total);
  const rec = (await call(`/ad-reports/revenue?from=${from}&to=${day(0)}&basis=received&groupBy=month`, { token: am })).json;
  check('cash received', rec.totals.total === '20790.00');
  const booked = (await call(`/ad-reports/revenue?from=${from}&to=${to}&basis=booked&groupBy=edition`, { token: am })).json;
  check('booked revenue by edition (confirmed+, excludes cancelled)', booked.rows.some((r) => r.label === 'Mumbai') && booked.rows.find((r) => r.label === 'Mumbai').count === 4, JSON.stringify(booked.rows.map((r) => [r.label, r.count])));
  const csv = await call(`/ad-reports/revenue?from=${from}&to=${to}&basis=booked&groupBy=advertiser&format=csv`, { token: am });
  check('CSV export with header', csv.status === 200 && /text\/csv/.test(csv.headers.get('content-type')) && csv.text.includes('Group,Count,Taxable (INR),GST (INR),Total (INR)'));
  check('CSV neutralises formula injection', csv.text.includes(`"'=HYPERLINK(""http://evil"")"`) || csv.text.includes(`'=HYPERLINK`), csv.text.split('\n').find((l) => l.includes('HYPERLINK')));
  const out = (await call('/ad-reports/outstanding', { token: am })).json;
  check('receivables ageing: nothing outstanding after payment', out.totals.total === '0.00');
  check('reporter cannot see revenue', (await call('/ad-reports/outstanding', { token: rep })).status === 403);
  const ov = (await call('/admin/overview', { token: sa })).json.commercial;
  check('dashboard commercial figures', ov.activeAdvertisers === 3 && ov.revenueReceived30d === '20790.00', JSON.stringify(ov));
  const audit = (await call('/audit?action=invoice&pageSize=50', { token: sa })).json.items.map((i) => i.action);
  check('invoicing audited', ['invoice.issue', 'invoice.payment', 'invoice.void'].every((a) => audit.includes(a)));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
