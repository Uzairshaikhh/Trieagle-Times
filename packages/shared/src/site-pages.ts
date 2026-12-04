/**
 * Website pages (About, policies, contact) and the publisher's contact details.
 *
 * Page text may contain two kinds of placeholders:
 *  - `{{field}}`            — filled from Settings → Contact details (edited without code). A page
 *                             cannot be published while a field it uses is empty.
 *  - `[[TO PROVIDE: …]]`    — something only the publisher can write (e.g. the company's history).
 *                             A page cannot be published while any of these remain.
 * Legal pages also need an explicit confirmation that the text was reviewed by the
 * publisher's legal adviser before they can be published.
 */

export const SITE_PAGE_KEYS = ['about', 'contact', 'advertise', 'ethics', 'corrections', 'grievance', 'privacy', 'terms', 'disclaimer'] as const;
export type SitePageKey = (typeof SITE_PAGE_KEYS)[number];

/** Pages whose wording has legal effect: publishing them needs a recorded legal review. */
export const LEGAL_PAGE_KEYS: readonly SitePageKey[] = ['privacy', 'terms', 'disclaimer', 'grievance', 'corrections', 'ethics'];

export const SITE_PAGE_NAMES: Record<SitePageKey, { en: string; hi: string }> = {
  about: { en: 'About Us', hi: 'हमारे बारे में' },
  contact: { en: 'Contact Us', hi: 'संपर्क करें' },
  advertise: { en: 'Advertise with Us', hi: 'हमारे साथ विज्ञापन दें' },
  ethics: { en: 'Editorial Standards', hi: 'संपादकीय मानक' },
  corrections: { en: 'Corrections and Complaints Policy', hi: 'सुधार और शिकायत नीति' },
  grievance: { en: 'Grievance Redressal', hi: 'शिकायत निवारण' },
  privacy: { en: 'Privacy Policy', hi: 'गोपनीयता नीति' },
  terms: { en: 'Terms and Conditions', hi: 'नियम और शर्तें' },
  disclaimer: { en: 'Disclaimer', hi: 'अस्वीकरण' },
};

/** Footer order for the policy column (Contact and Advertise have their own links). */
export const FOOTER_PAGE_ORDER: readonly SitePageKey[] = ['about', 'ethics', 'corrections', 'grievance', 'privacy', 'terms', 'disclaimer'];

export interface ContactFieldDef {
  key: string;
  label: string;
  hint?: string;
  kind: 'text' | 'email' | 'phone' | 'multiline' | 'url';
  group: 'Organisation' | 'Newsroom' | 'Advertising' | 'Grievance Officer' | 'Privacy';
}

/**
 * Contact details the publisher fills in (Settings → Contact details). Nothing here has a
 * default: the platform never invents names, addresses, emails or registrations.
 */
export const CONTACT_FIELDS: readonly ContactFieldDef[] = [
  { key: 'org.legalName', label: 'Legal name of the publishing entity', hint: 'Exactly as registered (company, firm or proprietor).', kind: 'text', group: 'Organisation' },
  { key: 'org.registration', label: 'Registration details', hint: 'As shown on your certificates (e.g. PRGI registration, CIN/LLPIN, GSTIN) — only what you hold.', kind: 'multiline', group: 'Organisation' },
  { key: 'org.address', label: 'Registered / office address', kind: 'multiline', group: 'Organisation' },
  { key: 'org.email', label: 'General contact email', kind: 'email', group: 'Organisation' },
  { key: 'org.phone', label: 'General contact phone', kind: 'phone', group: 'Organisation' },
  { key: 'org.hours', label: 'Office hours', hint: 'e.g. Monday to Saturday, 10:00–18:00 IST', kind: 'text', group: 'Organisation' },
  { key: 'editor.name', label: 'Editor’s name', hint: 'The person responsible for editorial content.', kind: 'text', group: 'Newsroom' },
  { key: 'editor.email', label: 'Editorial / news desk email', kind: 'email', group: 'Newsroom' },
  { key: 'corrections.email', label: 'Corrections email', hint: 'Can be the same as the editorial email.', kind: 'email', group: 'Newsroom' },
  { key: 'ads.email', label: 'Advertising email', kind: 'email', group: 'Advertising' },
  { key: 'ads.phone', label: 'Advertising phone', kind: 'phone', group: 'Advertising' },
  { key: 'grievance.name', label: 'Grievance Officer — name', hint: 'The person you have formally appointed. Must be resident in India.', kind: 'text', group: 'Grievance Officer' },
  { key: 'grievance.designation', label: 'Grievance Officer — designation', kind: 'text', group: 'Grievance Officer' },
  { key: 'grievance.email', label: 'Grievance Officer — email', kind: 'email', group: 'Grievance Officer' },
  { key: 'grievance.phone', label: 'Grievance Officer — phone', kind: 'phone', group: 'Grievance Officer' },
  { key: 'grievance.address', label: 'Grievance Officer — postal address', kind: 'multiline', group: 'Grievance Officer' },
  { key: 'grievance.appeal', label: 'Appeal body (if any)', hint: 'Name and contact of the self-regulating body you are a member of, if you have joined one. Leave empty if none — the page then says so.', kind: 'multiline', group: 'Grievance Officer' },
  { key: 'privacy.email', label: 'Privacy / data requests email', hint: 'Where readers send access, correction or deletion requests.', kind: 'email', group: 'Privacy' },
  { key: 'privacy.hosting', label: 'Hosting and email providers', hint: 'Describe what you actually use, e.g. “a virtual private server provided by Hostinger, located in India; email by Zoho Mail”.', kind: 'multiline', group: 'Privacy' },
  { key: 'privacy.retention', label: 'How long you keep complaints and enquiries', hint: 'Your decision, ideally with legal advice, e.g. “complaints and correction requests: 3 years after closure; advertising enquiries: 2 years”.', kind: 'multiline', group: 'Privacy' },
  { key: 'legal.jurisdiction', label: 'Courts with jurisdiction (city)', hint: 'For the Terms and Conditions, as advised by your lawyer (e.g. Mumbai).', kind: 'text', group: 'Organisation' },
];
export const CONTACT_FIELD_KEYS = CONTACT_FIELDS.map((f) => f.key);
/** Fields that may stay empty, and the wording shown instead when they are. */
export const OPTIONAL_CONTACT_FIELDS: Record<string, { en: string; hi: string }> = {
  'grievance.appeal': {
    en: 'Details of an appeal body will be published here if we become a member of one. Until then, you remain free to pursue any other remedy available to you under law.',
    hi: 'यदि हम किसी अपील निकाय के सदस्य बनते हैं, तो उसका विवरण यहाँ प्रकाशित किया जाएगा। तब तक, आप क़ानून के तहत उपलब्ध किसी भी अन्य उपाय का सहारा लेने के लिए स्वतंत्र हैं।',
  },
  'org.hours': { en: 'Please write to us at any time; we reply on working days.', hi: 'आप हमें कभी भी लिख सकते हैं; हम कार्य दिवसों पर उत्तर देते हैं।' },
  'org.phone': { en: 'Not available — please write to us.', hi: 'उपलब्ध नहीं — कृपया हमें लिखें।' },
  'ads.phone': { en: 'Not available — please use the form or email.', hi: 'उपलब्ध नहीं — कृपया फ़ॉर्म या ईमेल का उपयोग करें।' },
  'grievance.phone': { en: 'Not available — please write to the Grievance Officer.', hi: 'उपलब्ध नहीं — कृपया शिकायत अधिकारी को लिखें।' },
};
export type SiteContact = Partial<Record<string, string>>;

const TOKEN = /\{\{\s*([a-z]+\.[a-zA-Z]+)\s*\}\}/g;
const HAS_TOKEN = /\{\{\s*[a-z]+\.[a-zA-Z]+\s*\}\}/;
const MARKER = /\[\[\s*TO PROVIDE:([^\]]*)\]\]/g;

/** Every piece of text in a TipTap document. */
function texts(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  const n = node as { text?: unknown; content?: unknown[] };
  if (typeof n.text === 'string') out.push(n.text);
  if (Array.isArray(n.content)) n.content.forEach((c) => texts(c, out));
  return out;
}

export interface PageGaps {
  /** Contact fields used by the page but not filled in yet. */
  missingFields: string[];
  /** `[[TO PROVIDE: …]]` notes still in the page. */
  toProvide: string[];
  /** Unknown `{{…}}` names (typos). */
  unknownFields: string[];
}

export function pageGaps(body: unknown, title: string, contact: SiteContact): PageGaps {
  const all = [title, ...texts(body)].join('\n');
  const used = new Set<string>();
  for (const m of all.matchAll(TOKEN)) used.add(m[1]!);
  const toProvide = [...all.matchAll(MARKER)].map((m) => m[1]!.trim());
  const known = new Set(CONTACT_FIELD_KEYS);
  return {
    missingFields: [...used].filter((k) => known.has(k) && !(k in OPTIONAL_CONTACT_FIELDS) && !contact[k]?.trim()),
    toProvide,
    unknownFields: [...used].filter((k) => !known.has(k)),
  };
}
export const hasGaps = (g: PageGaps) => g.missingFields.length + g.toProvide.length + g.unknownFields.length > 0;

const fill = (s: string, contact: SiteContact, lang: 'en' | 'hi') =>
  s.replace(TOKEN, (_, k: string) => contact[k]?.trim() || OPTIONAL_CONTACT_FIELDS[k]?.[lang] || '—');

/**
 * Replace `{{field}}` with the publisher's details. Email addresses and phone numbers become
 * mailto:/tel: links. Empty optional fields get their standard wording.
 */
export function fillContact<T>(body: T, contact: SiteContact, lang: 'en' | 'hi'): T {
  const kind = new Map(CONTACT_FIELDS.map((f) => [f.key, f.kind]));
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.flatMap((c) => splitText(c));
    if (!node || typeof node !== 'object') return node;
    const n = { ...(node as Record<string, unknown>) };
    if (Array.isArray(n.content)) n.content = walk(n.content);
    return n;
  };
  // A text node with tokens becomes several nodes so emails/phones can carry a link mark.
  const splitText = (node: unknown): unknown[] => {
    const n = node as { type?: string; text?: string; marks?: unknown[] };
    if (n?.type !== 'text' || typeof n.text !== 'string' || !HAS_TOKEN.test(n.text)) return [walk(node)];
    const out: unknown[] = [];
    let last = 0;
    for (const m of n.text.matchAll(TOKEN)) {
      if (m.index! > last) out.push({ ...n, text: n.text.slice(last, m.index) });
      const k = m[1]!;
      const v = contact[k]?.trim();
      const shown = v || OPTIONAL_CONTACT_FIELDS[k]?.[lang] || '—';
      const k2 = kind.get(k);
      const href = v && k2 === 'email' ? `mailto:${v}` : v && k2 === 'phone' ? `tel:${v.replace(/[^\d+]/g, '')}` : null;
      out.push(href ? { ...n, text: shown, marks: [...(n.marks ?? []), { type: 'link', attrs: { href } }] } : { ...n, text: shown });
      last = m.index! + m[0].length;
    }
    if (last < n.text.length) out.push({ ...n, text: n.text.slice(last) });
    return out;
  };
  return walk(body) as T;
}
export const fillContactText = (s: string, contact: SiteContact, lang: 'en' | 'hi') => fill(s, contact, lang);

/** Kinds of reader request the contact / grievance form accepts. */
export const GRIEVANCE_CATEGORIES = ['COMPLAINT', 'CORRECTION', 'PRIVACY', 'OTHER'] as const;
export type GrievanceCategory = (typeof GRIEVANCE_CATEGORIES)[number];
export const GRIEVANCE_CATEGORY_LABEL: Record<GrievanceCategory, { en: string; hi: string }> = {
  COMPLAINT: { en: 'Complaint about our content', hi: 'हमारी सामग्री के बारे में शिकायत' },
  CORRECTION: { en: 'Correction request', hi: 'सुधार का अनुरोध' },
  PRIVACY: { en: 'Privacy or personal data request', hi: 'गोपनीयता या व्यक्तिगत डेटा अनुरोध' },
  OTHER: { en: 'Other', hi: 'अन्य' },
};
