/**
 * TRIEAGLE TIMES starting drafts for the website's About, policy and contact pages, in English
 * and Hindi. They are seeded as DRAFTS only (never published automatically) and must be
 * reviewed by the publisher and its legal adviser before publication.
 *
 * Nothing here invents facts. Publisher details appear as `{{field}}` (filled from
 * Settings → Contact details) and anything only the publisher can write is marked
 * `[[TO PROVIDE: …]]`. The website refuses to publish a page while either is unresolved.
 *
 * Mini format: "## " heading, "### " sub-heading, "- " bullet, "1. " numbered item,
 * blank line between paragraphs, **bold**, [text](/link).
 */
import type { SitePageKey } from '@trieagle/shared';

type Lang = 'en' | 'hi';
type Mark = { type: 'bold' } | { type: 'link'; attrs: { href: string } };
type Inline = { type: 'text'; text: string; marks?: Mark[] };

function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push({ type: 'text', text: s.slice(last, m.index) });
    if (m[1]) out.push({ type: 'text', text: m[1], marks: [{ type: 'bold' }] });
    else out.push({ type: 'text', text: m[2]!, marks: [{ type: 'link', attrs: { href: m[3]! } }] });
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', text: s.slice(last) });
  return out.filter((n) => n.text.length > 0);
}

/** Converts the mini format to a TipTap document (the same format the page editor saves). */
export function draftToDoc(src: string) {
  const content: unknown[] = [];
  const item = (t: string) => ({ type: 'listItem', content: [{ type: 'paragraph', content: inline(t) }] });
  for (const raw of src.trim().split(/\n\s*\n/)) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    let para: string[] = [];
    const flush = () => {
      if (para.length) content.push({ type: 'paragraph', content: inline(para.join(' ')) });
      para = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      if (l.startsWith('### ') || l.startsWith('## ')) {
        flush();
        const level = l.startsWith('### ') ? 3 : 2;
        content.push({ type: 'heading', attrs: { level }, content: inline(l.slice(level + 1)) });
      } else if (l.startsWith('- ') || /^\d+\. /.test(l)) {
        flush();
        const ordered = !l.startsWith('- ');
        const items: unknown[] = [];
        while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i]!) : lines[i]!.startsWith('- '))) {
          items.push(item(ordered ? lines[i]!.replace(/^\d+\. /, '') : lines[i]!.slice(2)));
          i++;
        }
        i--;
        content.push({ type: ordered ? 'orderedList' : 'bulletList', content: items });
      } else para.push(l);
    }
    flush();
  }
  return { type: 'doc', content };
}

const EN: Record<SitePageKey, { title: string; body: string }> = {
  about: {
    title: 'About Us',
    body: `
**TRIEAGLE TIMES** is an independent Indian news organisation publishing in English and Hindi. Our motto, **News | Investigation | Analysis**, describes what we set out to do: report the news accurately, investigate matters of public interest, and explain what events mean for our readers.

[[TO PROVIDE: two or three sentences on when and why TRIEAGLE TIMES was founded, and the city or region it serves]]

## What we publish

- A daily printed newspaper and a free e-paper, in English and Hindi.
- A news website covering national affairs, politics, Maharashtra, the world, business, legal affairs, investigations, technology, sports, entertainment, lifestyle and education.
- Videos, short videos, photo stories, podcasts and live coverage of major events.

## Our commitments to readers

- **Accuracy first.** We verify before we publish and correct our mistakes openly. See our [Editorial Standards](/en/page/ethics) and our [Corrections and Complaints Policy](/en/page/corrections).
- **Independence.** Editorial decisions are taken by our journalists and editors, not by advertisers, sponsors or any political or commercial interest.
- **Transparency.** Advertisements and sponsored content are always labelled and kept separate from our journalism.
- **Accountability.** Readers can raise a complaint with our Grievance Officer at any time. See [Grievance Redressal](/en/page/grievance).

## Ownership and responsibility

TRIEAGLE TIMES is published by {{org.legalName}}.

{{org.registration}}

The Editor responsible for the selection of news is {{editor.name}}.

## Contact us

{{org.address}}

Email: {{org.email}}

For news tips and editorial matters write to {{editor.email}}. For advertising, see [Advertise with Us](/en/advertise). All other ways to reach us are on our [Contact Us](/en/contact) page.
`,
  },

  contact: {
    title: 'Contact Us',
    body: `
We welcome feedback, news tips, questions and complaints from our readers. Please use the address that best fits your message so that it reaches the right team quickly.

## General enquiries

{{org.legalName}}

{{org.address}}

Email: {{org.email}}

Phone: {{org.phone}}

Office hours: {{org.hours}}

## Newsroom and news tips

Email: {{editor.email}}

If you are sharing sensitive information, tell us in your first message and do not include confidential documents until we have agreed how to receive them safely. We protect confidential sources, as described in our [Editorial Standards](/en/page/ethics).

## Corrections

If you believe something we published is wrong, write to {{corrections.email}} or use the form on this page and choose "Correction request". Please include the link to the story and what you believe is incorrect. Our [Corrections and Complaints Policy](/en/page/corrections) explains what happens next.

## Grievance Officer

{{grievance.name}}, {{grievance.designation}}

Email: {{grievance.email}}

Phone: {{grievance.phone}}

Address: {{grievance.address}}

How complaints are handled is described in [Grievance Redressal](/en/page/grievance).

## Advertising

Email: {{ads.email}}

Phone: {{ads.phone}}

Or send an enquiry through [Advertise with Us](/en/advertise).

## Privacy requests

To access, correct or delete personal data you have given us, write to {{privacy.email}}. See our [Privacy Policy](/en/page/privacy).
`,
  },

  advertise: {
    title: 'Advertise with Us',
    body: `
TRIEAGLE TIMES reaches readers in English and Hindi across our printed newspaper, our free e-paper and our news website. We offer clearly labelled advertising and sponsored content that sits alongside, and never inside, our independent journalism.

## Advertising opportunities

### Homepage banners

- **Top banner** — the first advertisement on our homepage, below the main navigation.
- **Between sections** — banners placed between the homepage's news sections.
- **Beside the most-read list** — a sidebar position next to our most-read stories.
- **In the news feed** — a position within the homepage's list of latest stories.
- **Above the footer** — a wide banner at the end of the homepage.

### Article pages

- **After the story text** — a banner shown at the end of the article.
- **Article sidebar** — a position beside the story on larger screens.

### Category pages

- **Top of the section page** — a banner at the top of section pages such as National, Business or Sports.

### Video pages

- **Below the video player** — a banner on our video pages, directly below the player. We do not insert advertisements inside the videos themselves.

### Printed newspaper and e-paper

Display advertisements, classifieds and special pages in our printed editions, booked by edition, date, page and size. Printed advertisements also appear in the e-paper, which is free for readers.

### Sponsored content

Articles or features paid for by a sponsor, written by or with the sponsor. Sponsored content is always labelled **Sponsored** and is published separately from our news coverage.

## Our separation between advertising and journalism

- Every advertisement on our website is labelled **Advertisement**, and every sponsored article is labelled **Sponsored**.
- Advertisers and sponsors have no influence over our news coverage, editorial opinions or investigations, and buying advertising does not buy favourable coverage.
- Our journalists do not write advertisements or sponsored content presented as news.
- We may decline or remove any advertisement that is misleading, unlawful or inconsistent with our standards, including the Code for Self-Regulation in Advertising issued by the Advertising Standards Council of India (ASCI).

## Campaign requirements

- **Website banners:** artwork in JPG, PNG or WebP at the size we confirm for the chosen position, and a landing page link that starts with https://.
- **Print:** high-resolution, print-ready artwork in the size and colour mode confirmed in your booking.
- **Sponsored content:** text, images and the sponsor's name, supplied for our review before publication.
- **Advertiser details:** your organisation's name, billing address and GSTIN where applicable, for the invoice.
- **Lawful content:** you must hold the rights to all material you supply, and claims must be truthful and capable of substantiation. Advertisements in regulated categories (for example, health, financial products or real estate) must carry the disclosures required by law.

We confirm rates, available dates and artwork sizes in writing before any booking. We report genuine views and clicks for website advertisements, counted without tracking individual readers.

## Advertising contact

Email: {{ads.email}}

Phone: {{ads.phone}}

Or use the enquiry form on this page, and our advertising team will reply.
`,
  },

  ethics: {
    title: 'Editorial Standards',
    body: `
These standards describe how TRIEAGLE TIMES gathers, checks and presents the news. They apply to everything we publish — in print, in the e-paper, on our website, in videos and on social media — and to everyone who works for us. We also follow the Norms of Journalistic Conduct issued by the Press Council of India.

## Accuracy and fact-checking

- We aim to get every fact right, and to report it in context.
- Facts are checked before publication against reliable sources: documents, records, people with direct knowledge, and our own reporting.
- Figures, names, titles, dates and quotations are verified. Quotations are reproduced faithfully and are not altered in meaning.
- Where something cannot be confirmed, we say so clearly, or we do not publish it.
- Breaking news is updated as facts develop, and readers are told when a story has been updated.

## Source verification

- We identify our sources wherever possible, so that readers can judge their reliability.
- Information from a single unnamed source on a significant matter is published only with the approval of a senior editor, after corroboration.
- Material from social media, user-generated content and documents received from others is checked for authenticity before use.
- Press releases and statements are attributed and, where they make claims of public importance, checked.

## Editorial independence

- Editorial decisions are taken by our editors and journalists alone.
- Advertisers, sponsors, owners and political or commercial interests do not decide what we cover or how we cover it.
- Advertisements and sponsored content are always labelled and kept separate from news, as described on [Advertise with Us](/en/advertise).

## Fairness and impartiality

- We report without favour or prejudice, regardless of a person's religion, caste, community, gender, region, language or political affiliation.
- People and organisations who are the subject of serious allegations are given a fair opportunity to respond before publication, and their response is reported.
- We distinguish clearly between news reports, analysis and opinion. Opinion pieces are labelled and represent the views of their authors.
- Headlines, photographs and captions must fairly reflect the story.

## Responsible reporting

- We report crime, courts, conflict and tragedy with care and without sensationalism.
- We do not identify survivors of sexual offences, or children in conflict with the law or in need of care and protection, and we comply with the laws that prohibit such identification.
- We take care when reporting suicide, mental health, communal tensions and disasters, and avoid detail that could cause harm or incite violence.
- We respect privacy, and intrude into private lives only where there is a clear public interest.
- Court proceedings are reported accurately, without prejudging the outcome, and we respect orders restricting publication.

## Protection of confidential sources

- When we promise confidentiality to a source, we keep that promise.
- Confidential sources are used only where the information is of public interest and cannot be obtained on the record.
- The identity of a confidential source is known to the editor responsible, and is protected to the fullest extent the law allows.

## Conflict-of-interest disclosure

- Journalists must not report on matters in which they, their family or close associates have a personal, financial or political interest, and must declare any such interest to their editor.
- Journalists do not accept gifts, payments, hospitality or favours that could compromise, or appear to compromise, their independence.
- Where TRIEAGLE TIMES or its owners have an interest in a subject we report on, we disclose it in the report.

## Image and video integrity

- Photographs and videos presented as news are not altered in ways that mislead. Routine adjustments to exposure, colour, cropping and sharpness are acceptable; adding, removing or moving elements is not.
- Illustrations, reconstructions and file or representational images are labelled as such.
- Images and videos from other sources are credited, and are used only with permission or as permitted by law.

## Corrections and clarifications

We correct significant errors promptly and transparently. A note at the end of the story explains what was changed and when. Our [Corrections and Complaints Policy](/en/page/corrections) describes the process.

## Responsible use of AI in journalism

- Our news is reported, written and edited by people. Artificial intelligence tools may assist with tasks such as spelling and grammar checks, transcription of recordings, suggested summaries or headlines, photo-caption ideas and draft translations.
- Every AI-assisted output is checked, corrected and approved by an editor before publication. Editors remain fully responsible for what we publish.
- We do not publish AI-generated images or video as real photographs or footage of events.
- Machine-assisted translations of our stories are reviewed by editors and are labelled as translations.
- The AI tools we use run on our own systems; we do not send unpublished reporting or readers' personal data to external AI services.

## Questions about these standards

Write to {{editor.email}}. Complaints can be sent to our Grievance Officer, as described in [Grievance Redressal](/en/page/grievance).
`,
  },

  corrections: {
    title: 'Corrections and Complaints Policy',
    body: `
TRIEAGLE TIMES is committed to accuracy. When we make a mistake, we want to correct it quickly and openly. This policy explains how readers can tell us about errors or complain about our content, and what we do in response.

## How to request a correction or make a complaint

- Use the form below, or the form on our [Contact Us](/en/contact) page, and choose "Correction request" or "Complaint about our content".
- Or email {{corrections.email}}, or write to our Grievance Officer as described in [Grievance Redressal](/en/page/grievance).

Please include the link to the story (or the edition, date and page for print), what you believe is wrong, and any evidence or documents that support your request. You will receive a ticket number when you submit the form.

## What we do with your request

1. **Acknowledgement.** Every request is recorded with a ticket number, shown to you as soon as you submit the form.
2. **Review.** An editor who was not responsible for the original story reviews it, checks the facts and, where needed, contacts the people involved.
3. **Decision.** We aim to decide on every request within 15 days, and we tell you the outcome and our reasons.
4. **Action.** If we find an error, we correct it as described below.

## How we correct

- **Correction** — when we got a fact wrong. We fix the text and add a note at the end of the story saying what was wrong and when it was corrected.
- **Clarification** — when the story was accurate but could be misunderstood. We add a note explaining it.
- **Update** — when new information emerges after publication. We add it and note the update.
- **Right of reply** — when a person or organisation we reported on has a significant response, we may publish it with the story.

We do not quietly change published stories without saying so, except to fix minor spelling, grammar or formatting errors that do not change the meaning.

Errors in the printed newspaper are corrected in a later edition. Published e-paper editions are a record of what was printed and are not altered; the correction appears in a later edition and, where the story is also on our website, on the website version.

## Removing content

We very rarely remove a published story. We may do so where it is required by law or a court order, where it is seriously inaccurate and cannot be corrected, or where it puts someone at risk. Where we remove a story, we say so unless the law prevents us.

## If you are not satisfied

If you are not satisfied with our response, you may escalate your complaint to our Grievance Officer. See [Grievance Redressal](/en/page/grievance) for the process and timelines.

## Your personal data

We use the details you give us only to handle your request. See our [Privacy Policy](/en/page/privacy).
`,
  },

  grievance: {
    title: 'Grievance Redressal',
    body: `
TRIEAGLE TIMES has a grievance redressal mechanism for readers and anyone affected by our content. This page explains how to raise a grievance, how we handle it and how long it takes. It reflects our obligations as a publisher of news and current affairs content under the Information Technology Act, 2000 and the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, to the extent they apply to us.

## Grievance Officer

{{grievance.name}}, {{grievance.designation}}

Email: {{grievance.email}}

Phone: {{grievance.phone}}

Postal address: {{grievance.address}}

## How to submit a grievance

- Use the form on this page. Choose the type of request: a complaint about our content, a correction request, a privacy or personal data request, or other.
- Or email the Grievance Officer, or write to the postal address above.

Please include your name and contact details, the link to the content (or the edition, date and page for print), what your complaint is about, and what you would like us to do. Anonymous complaints may be reviewed, but we cannot reply to them.

## Acknowledgement

Every grievance submitted through the form receives a ticket number immediately, on screen. Grievances received by email or post are acknowledged within 24 hours of receipt.

## Review and resolution

1. **Registration.** The grievance is recorded with its ticket number and the date by which a decision is due.
2. **Assessment.** The Grievance Officer reviews the grievance and assigns it to an editor who was not involved in the content complained about.
3. **Investigation.** We check the facts, review the content against our [Editorial Standards](/en/page/ethics) and the law, and may contact you or the people involved.
4. **Decision.** We decide on the grievance and inform you of the decision, with reasons, within 15 days of receiving it.
5. **Action.** Where the grievance is upheld, we take appropriate action, such as a correction, clarification, update, right of reply or, in rare cases, removal, as described in our [Corrections and Complaints Policy](/en/page/corrections).

## Appeal

{{grievance.appeal}}

## Records

We keep a record of every grievance, the action taken and the decision, so that our handling can be reviewed. See our [Privacy Policy](/en/page/privacy) for how we handle your personal data.
`,
  },

  privacy: {
    title: 'Privacy Policy',
    body: `
This Privacy Policy explains what personal data {{org.legalName}} ("TRIEAGLE TIMES", "we", "us") collects through the TRIEAGLE TIMES website and e-paper, why we collect it, how long we keep it and the rights you have. We process personal data in accordance with the Information Technology Act, 2000 and the rules under it, and the Digital Personal Data Protection Act, 2023 and the rules under it, as they come into force.

## Summary

- You can read our website and e-paper without creating an account or giving us any personal data.
- We do not use advertising cookies, third-party analytics or tracking tools, and we do not sell or rent personal data.
- We collect personal data only when you choose to contact us, make a complaint, send an advertising enquiry, comment, vote in a poll or apply for a job, and only for that purpose.

## 1. When you read our website

**Readership counting.** To count how many people read our pages, our server briefly uses your IP address and browser information to create a scrambled, one-way code that changes every day. The code cannot be turned back into your IP address, and it is deleted after two days. We keep only daily totals (for example, the number of readers of a page). If your browser sends a "Do Not Track" or "Global Privacy Control" signal, your visits are not counted at all.

**Server security.** Our servers process IP addresses to deliver pages, prevent abuse and protect the website, for example by limiting how often a form can be submitted.

**Cookies and browser storage.** We do not use advertising or tracking cookies. We use only:
- **tt_edition** — a cookie set only if you choose a regional edition, to show you that edition's news. It lasts one year and can be removed by choosing "All India" or clearing your cookies.
- **Theme choice** — stored in your browser (not a cookie) if you choose light or dark mode.
- **Video view** — stored in your browser for the current session only, so a video view is counted once.

**Embedded videos.** Some videos are hosted on YouTube or Vimeo. We use YouTube's privacy-enhanced mode and Vimeo's "do not track" setting, but when you play such a video, or when a YouTube thumbnail image is shown, your browser connects to that service, which receives your IP address and is subject to its own privacy policy.

**Advertising.** Advertisements on our website are served from our own servers. We count views and clicks as daily totals per advertisement. We do not build profiles of readers or target advertisements to individuals.

## 2. When you contact us or make a complaint

When you use our contact, correction or grievance form, we collect your name, email address, phone number (optional), the type of request, subject, details and any link you provide. We also record your consent, the version of the notice you agreed to and a scrambled code derived from your IP address, to prevent abuse. We use this information only to handle your request, to communicate with you about it and to keep a record of how it was handled.

## 3. When you send an advertising enquiry

We collect your name, organisation (optional), email address, phone number (optional), where you want to advertise, editions, budget and message, together with your consent and a scrambled code derived from your IP address. We use this information only to reply to your enquiry and, if you become an advertiser, to manage your bookings and invoices.

## 4. Comments and polls

**Comments.** We collect the name you choose to display and your comment, and a scrambled code derived from your IP address to prevent abuse. Comments are reviewed before publication; published comments show the name you entered.

**Polls.** To allow one vote per reader, we store a scrambled code derived from your IP address and browser information. We do not record who you are.

## 5. When you apply for a job

Job applications are handled as described in the notice shown on the application form, which explains what we collect, why, and how long we keep it.

## 6. Who we share personal data with

We do not sell, rent or trade personal data. Personal data is accessible only to our authorised staff who need it to handle your request, and is processed by the service providers that host our systems: {{privacy.hosting}}. Backups are stored on our own equipment. We disclose personal data to authorities only where required by law.

The artificial-intelligence tools we use run on our own computers; we do not send readers' personal data to external AI services.

## 7. How long we keep personal data

- Readership codes: deleted after two days.
- Complaints, correction requests and advertising enquiries: {{privacy.retention}}
- Job applications: as stated in the notice on the application form.

After these periods, personal data is deleted or anonymised, unless the law requires us to keep it longer.

## 8. How we protect personal data

The website uses encrypted connections (HTTPS). Access to personal data is restricted to authorised staff, staff accounts are protected with two-factor authentication, and access to records is logged.

## 9. Your rights

Subject to applicable law, you may ask us to:
- give you a summary of the personal data we hold about you and how we process it;
- correct, complete or update your personal data;
- erase your personal data, where it is no longer needed or you withdraw your consent;
- withdraw your consent at any time (this does not affect processing already carried out);
- nominate another person to exercise these rights in the event of your death or incapacity.

To exercise these rights, write to {{privacy.email}} or use the form on our [Contact Us](/en/contact) page and choose "Privacy or personal data request". We may need to verify your identity before acting on a request. If you are not satisfied with our response, you may contact our Grievance Officer ([Grievance Redressal](/en/page/grievance)) and, once it is operational for such complaints, the Data Protection Board of India.

## 10. Children

Our forms are intended for adults. If you are under 18, please ask a parent or guardian to contact us on your behalf.

## 11. Changes to this policy

We will update this policy when our practices change. The date of the last update is shown at the top of this page.

## 12. Contact

{{org.legalName}}, {{org.address}}. Privacy requests: {{privacy.email}}.
`,
  },

  terms: {
    title: 'Terms and Conditions',
    body: `
These Terms and Conditions govern your use of the TRIEAGLE TIMES website, e-paper and related services (the "Services"), operated by {{org.legalName}} ("TRIEAGLE TIMES", "we", "us"). By using the Services, you agree to these terms. If you do not agree, please do not use the Services.

## 1. Use of the Services

You may use the Services for your personal, non-commercial information. You agree not to:
- use the Services in any way that breaks the law or infringes the rights of others;
- copy, republish, sell or systematically extract our content (including by automated scraping) without our written permission;
- attempt to gain unauthorised access to our systems, interfere with their security or operation, or introduce malicious code;
- misrepresent your identity or your connection with any person or organisation.

## 2. Our content

All content on the Services — including text, photographs, graphics, videos, audio, the e-paper, our logo and our design — is owned by TRIEAGLE TIMES or our licensors and is protected by the Copyright Act, 1957 and other applicable laws. The TRIEAGLE TIMES name and logo may not be used without our written permission.

You may share links to our stories and quote short extracts with clear attribution to TRIEAGLE TIMES and a link to the original. Any other reproduction requires our prior written permission; contact {{org.email}}.

## 3. The e-paper

The e-paper is free to read. You may read it and download issues for your personal use. You may not redistribute, sell or republish e-paper pages or files.

## 4. Comments and submissions

When you post a comment, send us a news tip or submit other material, you confirm that it is your own, that it is lawful and that it does not infringe anyone's rights. You must not submit content that is defamatory, obscene, hateful, threatening, misleading or that promotes enmity between groups.

Comments are reviewed before publication, and we may edit, decline or remove them at our discretion. By submitting a comment, you grant us a non-exclusive, royalty-free licence to publish it, with the name you provide, on the Services.

## 5. Advertising and sponsored content

Advertisements and sponsored content are labelled. Advertisers are responsible for the content of their advertisements. Our inclusion of an advertisement is not an endorsement of the product or service advertised.

## 6. Links to other websites

The Services may contain links to websites operated by others. We are not responsible for their content or practices, and a link does not imply endorsement.

## 7. Accuracy and availability

We work hard to make our content accurate and up to date, and we correct errors as described in our [Corrections and Complaints Policy](/en/page/corrections). However, the Services are provided "as is". To the extent permitted by law, we do not guarantee that the Services will be uninterrupted or error-free. Please read our [Disclaimer](/en/page/disclaimer).

## 8. Limitation of liability

To the extent permitted by law, TRIEAGLE TIMES is not liable for any indirect or consequential loss arising from your use of, or inability to use, the Services, or from reliance on their content. Nothing in these terms limits any liability that cannot be limited under applicable law.

## 9. Privacy

Our [Privacy Policy](/en/page/privacy) explains how we handle personal data.

## 10. Complaints

Complaints about our content can be made as described in [Grievance Redressal](/en/page/grievance).

## 11. Changes to these terms

We may update these terms from time to time. The date of the last update is shown at the top of this page. Continued use of the Services after changes means you accept the updated terms.

## 12. Governing law and jurisdiction

These terms are governed by the laws of India. Subject to applicable law, the courts at {{legal.jurisdiction}} have exclusive jurisdiction over any dispute arising from them.

## 13. Contact

{{org.legalName}}, {{org.address}}. Email: {{org.email}}.
`,
  },

  disclaimer: {
    title: 'Disclaimer',
    body: `
## General information

The content published by TRIEAGLE TIMES is for general information. While we take care to report accurately, as set out in our [Editorial Standards](/en/page/ethics), news develops and errors can occur. We correct errors as described in our [Corrections and Complaints Policy](/en/page/corrections).

## Not professional advice

Our reporting on legal, financial, business, health and other specialist subjects is journalism, not professional advice. It should not be relied upon as a substitute for advice from a qualified lawyer, financial adviser, doctor or other professional who knows your circumstances. Market data and figures may be delayed or approximate.

## Opinion

Opinion pieces, columns and analysis represent the views of their authors and do not necessarily represent the views of TRIEAGLE TIMES.

## Advertisements and sponsored content

Advertisements and sponsored content are labelled as such. They are the responsibility of the advertiser or sponsor, and their publication does not mean that TRIEAGLE TIMES endorses the products, services or claims they contain.

## Comments

Reader comments represent the views of the people who wrote them, not of TRIEAGLE TIMES.

## External links and embedded content

Links to other websites and content embedded from other services (such as videos) are provided for convenience. We are not responsible for the content, availability or privacy practices of those services.

## Translations

Where our stories are offered in languages other than English and Hindi, the translations are machine-assisted and reviewed by our editors. If a translation differs from the original English or Hindi story, the original prevails.

## E-paper

The e-paper is a digital replica of the printed newspaper as it was published. It is not altered after publication; corrections appear in later editions.

## Contact

Questions about this disclaimer can be sent to {{org.email}}.
`,
  },
};

const HI: Record<SitePageKey, { title: string; body: string }> = {
  about: {
    title: 'हमारे बारे में',
    body: `
**TRIEAGLE TIMES** अंग्रेज़ी और हिंदी में प्रकाशित होने वाला एक स्वतंत्र भारतीय समाचार संगठन है। हमारा ध्येय वाक्य, **समाचार | अन्वेषण | विश्लेषण**, बताता है कि हम क्या करते हैं: ख़बरों को सटीकता से प्रस्तुत करना, जनहित के मामलों की पड़ताल करना और पाठकों को घटनाओं का अर्थ समझाना।

[[TO PROVIDE: TRIEAGLE TIMES की स्थापना कब और क्यों हुई, और यह किस शहर या क्षेत्र की सेवा करता है — दो-तीन वाक्य]]

## हम क्या प्रकाशित करते हैं

- अंग्रेज़ी और हिंदी में दैनिक छपा अख़बार और निःशुल्क ई-पेपर।
- राष्ट्रीय मामले, राजनीति, महाराष्ट्र, दुनिया, व्यापार, क़ानून, अन्वेषण, तकनीक, खेल, मनोरंजन, जीवनशैली और शिक्षा पर समाचार वेबसाइट।
- वीडियो, शॉर्ट वीडियो, फ़ोटो स्टोरी, पॉडकास्ट और बड़ी घटनाओं का लाइव कवरेज।

## पाठकों के प्रति हमारी प्रतिबद्धताएँ

- **सटीकता सर्वोपरि।** हम प्रकाशन से पहले तथ्यों की पुष्टि करते हैं और अपनी गलतियाँ खुलकर सुधारते हैं। देखें हमारे [संपादकीय मानक](/hi/page/ethics) और [सुधार और शिकायत नीति](/hi/page/corrections)।
- **स्वतंत्रता।** संपादकीय निर्णय हमारे पत्रकार और संपादक लेते हैं, न कि विज्ञापनदाता, प्रायोजक या कोई राजनीतिक या व्यावसायिक हित।
- **पारदर्शिता।** विज्ञापन और प्रायोजित सामग्री हमेशा चिह्नित होती है और हमारी पत्रकारिता से अलग रखी जाती है।
- **जवाबदेही।** पाठक कभी भी हमारे शिकायत अधिकारी के पास शिकायत दर्ज कर सकते हैं। देखें [शिकायत निवारण](/hi/page/grievance)।

## स्वामित्व और उत्तरदायित्व

TRIEAGLE TIMES का प्रकाशन {{org.legalName}} द्वारा किया जाता है।

{{org.registration}}

समाचारों के चयन के लिए उत्तरदायी संपादक: {{editor.name}}।

## संपर्क

{{org.address}}

ईमेल: {{org.email}}

ख़बरों की जानकारी और संपादकीय विषयों के लिए {{editor.email}} पर लिखें। विज्ञापन के लिए [हमारे साथ विज्ञापन दें](/hi/advertise) देखें। संपर्क के सभी तरीके हमारे [संपर्क करें](/hi/contact) पृष्ठ पर हैं।
`,
  },

  contact: {
    title: 'संपर्क करें',
    body: `
हम अपने पाठकों के सुझावों, ख़बरों की जानकारी, प्रश्नों और शिकायतों का स्वागत करते हैं। कृपया अपने संदेश के अनुसार सही पते का उपयोग करें, ताकि वह जल्दी सही टीम तक पहुँचे।

## सामान्य पूछताछ

{{org.legalName}}

{{org.address}}

ईमेल: {{org.email}}

फ़ोन: {{org.phone}}

कार्यालय समय: {{org.hours}}

## न्यूज़रूम और ख़बरों की जानकारी

ईमेल: {{editor.email}}

यदि आप संवेदनशील जानकारी साझा कर रहे हैं, तो पहले संदेश में यह बताएँ और गोपनीय दस्तावेज़ तब तक न भेजें जब तक हम उन्हें सुरक्षित रूप से प्राप्त करने का तरीका तय न कर लें। हम गोपनीय स्रोतों की रक्षा करते हैं, जैसा हमारे [संपादकीय मानक](/hi/page/ethics) में बताया गया है।

## सुधार

यदि आपको लगता है कि हमारी प्रकाशित सामग्री में कोई गलती है, तो {{corrections.email}} पर लिखें या इस पृष्ठ के फ़ॉर्म में "सुधार का अनुरोध" चुनें। कृपया ख़बर का लिंक और गलत बात का विवरण दें। आगे की प्रक्रिया हमारी [सुधार और शिकायत नीति](/hi/page/corrections) में दी गई है।

## शिकायत अधिकारी

{{grievance.name}}, {{grievance.designation}}

ईमेल: {{grievance.email}}

फ़ोन: {{grievance.phone}}

पता: {{grievance.address}}

शिकायतों के निपटारे की प्रक्रिया [शिकायत निवारण](/hi/page/grievance) में दी गई है।

## विज्ञापन

ईमेल: {{ads.email}}

फ़ोन: {{ads.phone}}

या [हमारे साथ विज्ञापन दें](/hi/advertise) पृष्ठ से पूछताछ भेजें।

## गोपनीयता संबंधी अनुरोध

हमें दी गई अपनी व्यक्तिगत जानकारी देखने, सुधारने या हटाने के लिए {{privacy.email}} पर लिखें। देखें हमारी [गोपनीयता नीति](/hi/page/privacy)।
`,
  },

  advertise: {
    title: 'हमारे साथ विज्ञापन दें',
    body: `
TRIEAGLE TIMES अपने छपे अख़बार, निःशुल्क ई-पेपर और समाचार वेबसाइट के माध्यम से अंग्रेज़ी और हिंदी के पाठकों तक पहुँचता है। हम स्पष्ट रूप से चिह्नित विज्ञापन और प्रायोजित सामग्री प्रकाशित करते हैं, जो हमारी स्वतंत्र पत्रकारिता के साथ दिखती है, उसके भीतर कभी नहीं।

## विज्ञापन के अवसर

### होमपेज बैनर

- **शीर्ष बैनर** — मुख्य नेविगेशन के नीचे, होमपेज का पहला विज्ञापन।
- **सेक्शनों के बीच** — होमपेज के समाचार सेक्शनों के बीच बैनर।
- **सबसे ज़्यादा पढ़ी गई ख़बरों के पास** — सबसे ज़्यादा पढ़ी गई ख़बरों की सूची के बगल में।
- **ख़बरों की सूची में** — होमपेज पर ताज़ा ख़बरों की सूची के बीच।
- **फ़ुटर के ऊपर** — होमपेज के अंत में चौड़ा बैनर।

### ख़बर (आर्टिकल) पेज

- **ख़बर के अंत में** — ख़बर के पाठ के बाद बैनर।
- **साइडबार** — बड़ी स्क्रीन पर ख़बर के बगल में।

### सेक्शन पेज

- **सेक्शन पेज के शीर्ष पर** — राष्ट्रीय, व्यापार या खेल जैसे सेक्शन पेजों के ऊपर बैनर।

### वीडियो पेज

- **वीडियो प्लेयर के नीचे** — वीडियो पेज पर प्लेयर के ठीक नीचे बैनर। हम वीडियो के भीतर विज्ञापन नहीं डालते।

### छपा अख़बार और ई-पेपर

हमारे छपे संस्करणों में डिस्प्ले विज्ञापन, क्लासिफ़ाइड और विशेष पृष्ठ, संस्करण, तारीख़, पृष्ठ और आकार के अनुसार बुक किए जाते हैं। छपे विज्ञापन ई-पेपर में भी दिखते हैं, जो पाठकों के लिए निःशुल्क है।

### प्रायोजित सामग्री

किसी प्रायोजक द्वारा भुगतान किए गए लेख या फ़ीचर, जो प्रायोजक द्वारा या उसके साथ लिखे जाते हैं। प्रायोजित सामग्री पर हमेशा **प्रायोजित** लिखा होता है और यह हमारे समाचार कवरेज से अलग प्रकाशित होती है।

## विज्ञापन और पत्रकारिता का अलगाव

- हमारी वेबसाइट पर हर विज्ञापन पर **विज्ञापन** और हर प्रायोजित लेख पर **प्रायोजित** लिखा होता है।
- विज्ञापनदाताओं और प्रायोजकों का हमारे समाचार कवरेज, संपादकीय राय या अन्वेषण पर कोई प्रभाव नहीं होता; विज्ञापन ख़रीदने से अनुकूल कवरेज नहीं ख़रीदा जा सकता।
- हमारे पत्रकार समाचार के रूप में प्रस्तुत विज्ञापन या प्रायोजित सामग्री नहीं लिखते।
- हम किसी भी भ्रामक, ग़ैरक़ानूनी या हमारे मानकों के विपरीत विज्ञापन को अस्वीकार कर सकते हैं या हटा सकते हैं, जिसमें भारतीय विज्ञापन मानक परिषद (ASCI) की स्व-नियमन संहिता भी शामिल है।

## अभियान की आवश्यकताएँ

- **वेबसाइट बैनर:** चुने गए स्थान के लिए हमारे द्वारा पुष्टि किए गए आकार में JPG, PNG या WebP आर्टवर्क, और https:// से शुरू होने वाला लैंडिंग पेज लिंक।
- **छपा अख़बार:** बुकिंग में पुष्टि किए गए आकार और रंग मोड में उच्च-रिज़ॉल्यूशन, प्रिंट के लिए तैयार आर्टवर्क।
- **प्रायोजित सामग्री:** पाठ, चित्र और प्रायोजक का नाम, प्रकाशन से पहले हमारी समीक्षा के लिए।
- **विज्ञापनदाता का विवरण:** इनवॉइस के लिए संगठन का नाम, बिलिंग पता और लागू होने पर GSTIN।
- **वैध सामग्री:** आपके द्वारा दी गई सभी सामग्री के अधिकार आपके पास होने चाहिए और दावे सत्य व प्रमाणित करने योग्य होने चाहिए। स्वास्थ्य, वित्तीय उत्पाद या रियल एस्टेट जैसी विनियमित श्रेणियों के विज्ञापनों में क़ानून द्वारा आवश्यक जानकारी होनी चाहिए।

किसी भी बुकिंग से पहले हम दरें, उपलब्ध तारीख़ें और आर्टवर्क के आकार लिखित रूप में पुष्टि करते हैं। वेबसाइट विज्ञापनों के वास्तविक व्यू और क्लिक की रिपोर्ट हम पाठकों को ट्रैक किए बिना देते हैं।

## विज्ञापन संपर्क

ईमेल: {{ads.email}}

फ़ोन: {{ads.phone}}

या इस पृष्ठ के पूछताछ फ़ॉर्म का उपयोग करें; हमारी विज्ञापन टीम आपसे संपर्क करेगी।
`,
  },

  ethics: {
    title: 'संपादकीय मानक',
    body: `
ये मानक बताते हैं कि TRIEAGLE TIMES ख़बरें कैसे जुटाता, जाँचता और प्रस्तुत करता है। ये हमारे हर प्रकाशन पर लागू होते हैं — अख़बार, ई-पेपर, वेबसाइट, वीडियो और सोशल मीडिया — और हमारे लिए काम करने वाले हर व्यक्ति पर। हम भारतीय प्रेस परिषद द्वारा जारी पत्रकारीय आचरण के मानदंडों का भी पालन करते हैं।

## सटीकता और तथ्य-जाँच

- हमारा लक्ष्य हर तथ्य को सही और संदर्भ सहित प्रस्तुत करना है।
- प्रकाशन से पहले तथ्यों की जाँच विश्वसनीय स्रोतों से की जाती है: दस्तावेज़, रिकॉर्ड, प्रत्यक्ष जानकारी रखने वाले लोग और हमारी अपनी रिपोर्टिंग।
- आँकड़े, नाम, पद, तारीख़ें और उद्धरण सत्यापित किए जाते हैं। उद्धरणों का अर्थ नहीं बदला जाता।
- जिस बात की पुष्टि नहीं हो सकती, उसे हम स्पष्ट रूप से बताते हैं या प्रकाशित नहीं करते।
- ब्रेकिंग न्यूज़ तथ्यों के सामने आने के साथ अपडेट की जाती है और पाठकों को अपडेट की जानकारी दी जाती है।

## स्रोतों का सत्यापन

- जहाँ तक संभव हो, हम अपने स्रोतों का नाम बताते हैं ताकि पाठक उनकी विश्वसनीयता आँक सकें।
- किसी महत्वपूर्ण विषय पर किसी एक अनाम स्रोत की जानकारी केवल पुष्टि के बाद और वरिष्ठ संपादक की स्वीकृति से प्रकाशित की जाती है।
- सोशल मीडिया, पाठकों द्वारा भेजी गई सामग्री और दूसरों से प्राप्त दस्तावेज़ों की प्रामाणिकता उपयोग से पहले जाँची जाती है।
- प्रेस विज्ञप्तियों और बयानों का स्रोत बताया जाता है और जनहित के दावों की जाँच की जाती है।

## संपादकीय स्वतंत्रता

- संपादकीय निर्णय केवल हमारे संपादक और पत्रकार लेते हैं।
- विज्ञापनदाता, प्रायोजक, मालिक और राजनीतिक या व्यावसायिक हित यह तय नहीं करते कि हम क्या और कैसे कवर करें।
- विज्ञापन और प्रायोजित सामग्री हमेशा चिह्नित होती है और समाचारों से अलग रखी जाती है, जैसा [हमारे साथ विज्ञापन दें](/hi/advertise) में बताया गया है।

## निष्पक्षता

- हम किसी व्यक्ति के धर्म, जाति, समुदाय, लिंग, क्षेत्र, भाषा या राजनीतिक संबद्धता की परवाह किए बिना, बिना पक्षपात के रिपोर्ट करते हैं।
- जिन लोगों या संगठनों पर गंभीर आरोप हों, उन्हें प्रकाशन से पहले जवाब देने का उचित अवसर दिया जाता है और उनका जवाब प्रकाशित किया जाता है।
- हम समाचार, विश्लेषण और राय के बीच स्पष्ट अंतर रखते हैं। राय वाले लेख चिह्नित होते हैं और लेखकों के विचार दर्शाते हैं।
- शीर्षक, तस्वीरें और कैप्शन ख़बर को सही ढंग से दर्शाने चाहिए।

## ज़िम्मेदार रिपोर्टिंग

- हम अपराध, अदालत, संघर्ष और त्रासदी की रिपोर्टिंग संवेदनशीलता से और सनसनी के बिना करते हैं।
- हम यौन अपराधों के पीड़ितों, और क़ानून का उल्लंघन करने वाले या देखभाल व संरक्षण की आवश्यकता वाले बच्चों की पहचान उजागर नहीं करते, और ऐसी पहचान पर रोक लगाने वाले क़ानूनों का पालन करते हैं।
- आत्महत्या, मानसिक स्वास्थ्य, सांप्रदायिक तनाव और आपदाओं की रिपोर्टिंग में हम सावधानी बरतते हैं और ऐसे विवरण से बचते हैं जो नुक़सान पहुँचा सकें या हिंसा भड़का सकें।
- हम निजता का सम्मान करते हैं और केवल स्पष्ट जनहित होने पर ही निजी जीवन में दख़ल देते हैं।
- अदालती कार्यवाही की रिपोर्टिंग सटीक होती है, परिणाम का पूर्वानुमान नहीं लगाया जाता, और प्रकाशन पर रोक के आदेशों का सम्मान किया जाता है।

## गोपनीय स्रोतों की सुरक्षा

- जब हम किसी स्रोत को गोपनीयता का वचन देते हैं, तो उसे निभाते हैं।
- गोपनीय स्रोतों का उपयोग तभी होता है जब जानकारी जनहित में हो और खुले तौर पर प्राप्त न की जा सके।
- गोपनीय स्रोत की पहचान संबंधित संपादक को ज्ञात होती है और क़ानून की पूरी सीमा तक सुरक्षित रखी जाती है।

## हितों के टकराव का प्रकटीकरण

- पत्रकार ऐसे मामलों पर रिपोर्ट नहीं करते जिनमें उनका, उनके परिवार या निकट सहयोगियों का निजी, वित्तीय या राजनीतिक हित हो, और ऐसे किसी भी हित की जानकारी अपने संपादक को देते हैं।
- पत्रकार ऐसे उपहार, भुगतान, आतिथ्य या लाभ स्वीकार नहीं करते जिनसे उनकी स्वतंत्रता प्रभावित हो या प्रभावित होती दिखे।
- जहाँ TRIEAGLE TIMES या इसके मालिकों का किसी विषय में हित हो, वहाँ रिपोर्ट में इसका उल्लेख किया जाता है।

## तस्वीरों और वीडियो की प्रामाणिकता

- समाचार के रूप में प्रस्तुत तस्वीरों और वीडियो में भ्रामक बदलाव नहीं किए जाते। एक्सपोज़र, रंग, क्रॉपिंग और शार्पनेस में सामान्य सुधार स्वीकार्य है; कुछ जोड़ना, हटाना या हिलाना नहीं।
- चित्रांकन, पुनर्निर्माण और फ़ाइल या सांकेतिक तस्वीरें इसी रूप में चिह्नित की जाती हैं।
- अन्य स्रोतों की तस्वीरों और वीडियो का श्रेय दिया जाता है और उनका उपयोग अनुमति से या क़ानून के अनुसार ही होता है।

## सुधार और स्पष्टीकरण

हम महत्वपूर्ण गलतियाँ तुरंत और पारदर्शिता से सुधारते हैं। ख़बर के अंत में एक नोट बताता है कि क्या और कब बदला गया। प्रक्रिया हमारी [सुधार और शिकायत नीति](/hi/page/corrections) में दी गई है।

## पत्रकारिता में AI का ज़िम्मेदार उपयोग

- हमारी ख़बरें लोग रिपोर्ट करते, लिखते और संपादित करते हैं। कृत्रिम बुद्धिमत्ता (AI) उपकरण वर्तनी और व्याकरण जाँच, रिकॉर्डिंग के लिप्यंतरण, सारांश या शीर्षक के सुझाव, कैप्शन के विचार और अनुवाद के मसौदे जैसे कामों में सहायता कर सकते हैं।
- AI की सहायता से तैयार हर सामग्री की जाँच, सुधार और स्वीकृति प्रकाशन से पहले संपादक करते हैं। प्रकाशित सामग्री की पूरी ज़िम्मेदारी संपादकों की है।
- हम AI से बनी तस्वीरें या वीडियो घटनाओं की वास्तविक तस्वीरों या फ़ुटेज के रूप में प्रकाशित नहीं करते।
- हमारी ख़बरों के मशीन-सहायता से किए गए अनुवाद संपादकों द्वारा जाँचे जाते हैं और अनुवाद के रूप में चिह्नित होते हैं।
- हमारे AI उपकरण हमारे अपने सिस्टम पर चलते हैं; हम अप्रकाशित रिपोर्टिंग या पाठकों की व्यक्तिगत जानकारी बाहरी AI सेवाओं को नहीं भेजते।

## इन मानकों के बारे में प्रश्न

{{editor.email}} पर लिखें। शिकायतें हमारे शिकायत अधिकारी को भेजी जा सकती हैं, जैसा [शिकायत निवारण](/hi/page/grievance) में बताया गया है।
`,
  },

  corrections: {
    title: 'सुधार और शिकायत नीति',
    body: `
TRIEAGLE TIMES सटीकता के लिए प्रतिबद्ध है। जब हमसे गलती होती है, तो हम उसे जल्दी और खुलकर सुधारना चाहते हैं। यह नीति बताती है कि पाठक गलतियों की जानकारी या हमारी सामग्री के बारे में शिकायत कैसे दे सकते हैं और हम क्या करते हैं।

## सुधार का अनुरोध या शिकायत कैसे करें

- नीचे दिए फ़ॉर्म या हमारे [संपर्क करें](/hi/contact) पृष्ठ के फ़ॉर्म का उपयोग करें और "सुधार का अनुरोध" या "हमारी सामग्री के बारे में शिकायत" चुनें।
- या {{corrections.email}} पर ईमेल करें, या [शिकायत निवारण](/hi/page/grievance) में बताए अनुसार हमारे शिकायत अधिकारी को लिखें।

कृपया ख़बर का लिंक (या छपे अख़बार के लिए संस्करण, तारीख़ और पृष्ठ), आपके अनुसार क्या गलत है, और आपके अनुरोध के समर्थन में कोई प्रमाण या दस्तावेज़ दें। फ़ॉर्म भेजने पर आपको एक टिकट नंबर मिलेगा।

## आपके अनुरोध पर हम क्या करते हैं

1. **पावती।** हर अनुरोध एक टिकट नंबर के साथ दर्ज होता है, जो फ़ॉर्म भेजते ही आपको दिखाया जाता है।
2. **समीक्षा।** मूल ख़बर से न जुड़ा एक संपादक इसकी समीक्षा करता है, तथ्यों की जाँच करता है और ज़रूरत होने पर संबंधित लोगों से संपर्क करता है।
3. **निर्णय।** हमारा लक्ष्य हर अनुरोध पर 15 दिनों के भीतर निर्णय लेना है, और हम आपको निर्णय और उसके कारण बताते हैं।
4. **कार्रवाई।** गलती पाए जाने पर हम उसे नीचे बताए अनुसार सुधारते हैं।

## हम कैसे सुधारते हैं

- **सुधार** — जब कोई तथ्य गलत था। हम पाठ ठीक करते हैं और ख़बर के अंत में नोट जोड़ते हैं कि क्या गलत था और कब सुधारा गया।
- **स्पष्टीकरण** — जब ख़बर सही थी पर उसे गलत समझा जा सकता था। हम इसे समझाने वाला नोट जोड़ते हैं।
- **अपडेट** — जब प्रकाशन के बाद नई जानकारी आती है। हम उसे जोड़ते हैं और अपडेट का उल्लेख करते हैं।
- **जवाब का अधिकार** — जब किसी व्यक्ति या संगठन का, जिसके बारे में हमने रिपोर्ट की, महत्वपूर्ण जवाब हो, तो हम उसे ख़बर के साथ प्रकाशित कर सकते हैं।

हम प्रकाशित ख़बरों को बिना बताए नहीं बदलते, सिवाय वर्तनी, व्याकरण या फ़ॉर्मेटिंग की छोटी गलतियों के, जिनसे अर्थ नहीं बदलता।

छपे अख़बार की गलतियाँ बाद के संस्करण में सुधारी जाती हैं। प्रकाशित ई-पेपर संस्करण छपे अख़बार का रिकॉर्ड हैं और बदले नहीं जाते; सुधार बाद के संस्करण में और, यदि ख़बर वेबसाइट पर भी है, तो वेबसाइट संस्करण में दिखता है।

## सामग्री हटाना

हम प्रकाशित ख़बर बहुत कम हटाते हैं। ऐसा तब हो सकता है जब क़ानून या अदालती आदेश के अनुसार ज़रूरी हो, ख़बर गंभीर रूप से गलत हो और सुधारी न जा सके, या उससे किसी को ख़तरा हो। ख़बर हटाने पर हम इसकी जानकारी देते हैं, जब तक क़ानून इससे न रोके।

## यदि आप संतुष्ट नहीं हैं

यदि आप हमारे उत्तर से संतुष्ट नहीं हैं, तो अपनी शिकायत हमारे शिकायत अधिकारी के पास ले जा सकते हैं। प्रक्रिया और समय-सीमा के लिए [शिकायत निवारण](/hi/page/grievance) देखें।

## आपकी व्यक्तिगत जानकारी

आपके द्वारा दी गई जानकारी का उपयोग केवल आपके अनुरोध के निपटारे के लिए होता है। देखें हमारी [गोपनीयता नीति](/hi/page/privacy)।
`,
  },

  grievance: {
    title: 'शिकायत निवारण',
    body: `
TRIEAGLE TIMES में पाठकों और हमारी सामग्री से प्रभावित किसी भी व्यक्ति के लिए शिकायत निवारण व्यवस्था है। यह पृष्ठ बताता है कि शिकायत कैसे दर्ज करें, हम उसका निपटारा कैसे करते हैं और इसमें कितना समय लगता है। यह सूचना प्रौद्योगिकी अधिनियम, 2000 और सूचना प्रौद्योगिकी (मध्यवर्ती दिशानिर्देश और डिजिटल मीडिया आचार संहिता) नियम, 2021 के तहत, जहाँ तक वे हम पर लागू होते हैं, समाचार और समसामयिक विषयों के प्रकाशक के रूप में हमारे दायित्वों को दर्शाता है।

## शिकायत अधिकारी

{{grievance.name}}, {{grievance.designation}}

ईमेल: {{grievance.email}}

फ़ोन: {{grievance.phone}}

डाक पता: {{grievance.address}}

## शिकायत कैसे दर्ज करें

- इस पृष्ठ के फ़ॉर्म का उपयोग करें और अनुरोध का प्रकार चुनें: हमारी सामग्री के बारे में शिकायत, सुधार का अनुरोध, गोपनीयता या व्यक्तिगत डेटा अनुरोध, या अन्य।
- या शिकायत अधिकारी को ईमेल करें, या ऊपर दिए डाक पते पर लिखें।

कृपया अपना नाम और संपर्क विवरण, सामग्री का लिंक (या छपे अख़बार के लिए संस्करण, तारीख़ और पृष्ठ), शिकायत किस बारे में है और आप हमसे क्या चाहते हैं, यह बताएँ। गुमनाम शिकायतों की समीक्षा की जा सकती है, पर हम उनका उत्तर नहीं दे सकते।

## पावती

फ़ॉर्म से भेजी गई हर शिकायत को तुरंत स्क्रीन पर एक टिकट नंबर मिलता है। ईमेल या डाक से प्राप्त शिकायतों की पावती प्राप्ति के 24 घंटों के भीतर दी जाती है।

## समीक्षा और निपटारा

1. **पंजीकरण।** शिकायत अपने टिकट नंबर और निर्णय की नियत तारीख़ के साथ दर्ज की जाती है।
2. **आकलन।** शिकायत अधिकारी शिकायत की समीक्षा करते हैं और उसे ऐसे संपादक को सौंपते हैं जो संबंधित सामग्री से नहीं जुड़ा था।
3. **जाँच।** हम तथ्यों की जाँच करते हैं, सामग्री को हमारे [संपादकीय मानक](/hi/page/ethics) और क़ानून के अनुसार परखते हैं, और आपसे या संबंधित लोगों से संपर्क कर सकते हैं।
4. **निर्णय।** हम शिकायत पर निर्णय लेते हैं और प्राप्ति के 15 दिनों के भीतर आपको निर्णय और उसके कारण बताते हैं।
5. **कार्रवाई।** शिकायत सही पाए जाने पर हम उचित कार्रवाई करते हैं, जैसे सुधार, स्पष्टीकरण, अपडेट, जवाब का अधिकार या दुर्लभ मामलों में सामग्री हटाना, जैसा हमारी [सुधार और शिकायत नीति](/hi/page/corrections) में बताया गया है।

## अपील

{{grievance.appeal}}

## रिकॉर्ड

हम हर शिकायत, उस पर की गई कार्रवाई और निर्णय का रिकॉर्ड रखते हैं, ताकि हमारे निपटारे की समीक्षा की जा सके। आपकी व्यक्तिगत जानकारी के बारे में हमारी [गोपनीयता नीति](/hi/page/privacy) देखें।
`,
  },

  privacy: {
    title: 'गोपनीयता नीति',
    body: `
यह गोपनीयता नीति बताती है कि {{org.legalName}} ("TRIEAGLE TIMES", "हम") TRIEAGLE TIMES वेबसाइट और ई-पेपर के माध्यम से कौन-सी व्यक्तिगत जानकारी एकत्र करता है, क्यों, कितने समय तक रखता है और आपके क्या अधिकार हैं। हम व्यक्तिगत जानकारी का प्रसंस्करण सूचना प्रौद्योगिकी अधिनियम, 2000 और उसके नियमों, तथा डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 और उसके नियमों के अनुसार, जैसे-जैसे वे लागू होते हैं, करते हैं।

## सारांश

- आप बिना खाता बनाए और बिना कोई व्यक्तिगत जानकारी दिए हमारी वेबसाइट और ई-पेपर पढ़ सकते हैं।
- हम विज्ञापन कुकी, तृतीय-पक्ष एनालिटिक्स या ट्रैकिंग उपकरणों का उपयोग नहीं करते, और व्यक्तिगत जानकारी न बेचते हैं, न किराए पर देते हैं।
- हम व्यक्तिगत जानकारी केवल तब एकत्र करते हैं जब आप स्वयं हमसे संपर्क करें, शिकायत करें, विज्ञापन पूछताछ भेजें, टिप्पणी करें, पोल में वोट दें या नौकरी के लिए आवेदन करें — और केवल उसी उद्देश्य के लिए।

## 1. जब आप हमारी वेबसाइट पढ़ते हैं

**पाठकों की गिनती।** हमारे पृष्ठ कितने लोग पढ़ते हैं, यह गिनने के लिए हमारा सर्वर कुछ समय के लिए आपके IP पते और ब्राउज़र की जानकारी से एक बदला हुआ, एकतरफ़ा कोड बनाता है, जो हर दिन बदलता है। इस कोड से आपका IP पता दोबारा नहीं निकाला जा सकता, और यह दो दिनों बाद हटा दिया जाता है। हम केवल दैनिक योग रखते हैं (जैसे किसी पृष्ठ के पाठकों की संख्या)। यदि आपका ब्राउज़र "Do Not Track" या "Global Privacy Control" संकेत भेजता है, तो आपकी विज़िट गिनी ही नहीं जाती।

**सर्वर सुरक्षा।** पृष्ठ दिखाने, दुरुपयोग रोकने और वेबसाइट की सुरक्षा के लिए हमारे सर्वर IP पतों का उपयोग करते हैं, जैसे किसी फ़ॉर्म को बार-बार भेजे जाने की सीमा तय करना।

**कुकी और ब्राउज़र स्टोरेज।** हम विज्ञापन या ट्रैकिंग कुकी का उपयोग नहीं करते। हम केवल इनका उपयोग करते हैं:
- **tt_edition** — यह कुकी केवल तब बनती है जब आप कोई क्षेत्रीय संस्करण चुनते हैं, ताकि आपको उस संस्करण की ख़बरें दिखें। यह एक वर्ष तक रहती है और "All India" चुनकर या कुकी साफ़ करके हटाई जा सकती है।
- **थीम का चुनाव** — लाइट या डार्क मोड चुनने पर आपके ब्राउज़र में सहेजा जाता है (कुकी नहीं)।
- **वीडियो व्यू** — केवल वर्तमान सत्र के लिए आपके ब्राउज़र में सहेजा जाता है, ताकि एक वीडियो व्यू एक ही बार गिना जाए।

**एम्बेड किए गए वीडियो।** कुछ वीडियो YouTube या Vimeo पर होस्ट होते हैं। हम YouTube के गोपनीयता-संवर्धित मोड और Vimeo की "do not track" सेटिंग का उपयोग करते हैं, पर जब आप ऐसा वीडियो चलाते हैं या YouTube की थंबनेल तस्वीर दिखती है, तो आपका ब्राउज़र उस सेवा से जुड़ता है, जिसे आपका IP पता मिलता है और जिस पर उसकी अपनी गोपनीयता नीति लागू होती है।

**विज्ञापन।** हमारी वेबसाइट के विज्ञापन हमारे अपने सर्वर से दिखाए जाते हैं। हम हर विज्ञापन के व्यू और क्लिक दैनिक योग के रूप में गिनते हैं। हम पाठकों की प्रोफ़ाइल नहीं बनाते और व्यक्तिगत रूप से लक्षित विज्ञापन नहीं दिखाते।

## 2. जब आप हमसे संपर्क करते हैं या शिकायत करते हैं

संपर्क, सुधार या शिकायत फ़ॉर्म के उपयोग पर हम आपका नाम, ईमेल पता, फ़ोन नंबर (वैकल्पिक), अनुरोध का प्रकार, विषय, विवरण और आपके द्वारा दिया गया कोई लिंक एकत्र करते हैं। हम आपकी सहमति, आपके द्वारा स्वीकार की गई सूचना का संस्करण और दुरुपयोग रोकने के लिए आपके IP पते से बना एक बदला हुआ कोड भी दर्ज करते हैं। इस जानकारी का उपयोग केवल आपके अनुरोध के निपटारे, उसके बारे में आपसे संवाद और निपटारे का रिकॉर्ड रखने के लिए होता है।

## 3. जब आप विज्ञापन पूछताछ भेजते हैं

हम आपका नाम, संगठन (वैकल्पिक), ईमेल पता, फ़ोन नंबर (वैकल्पिक), विज्ञापन का स्थान, संस्करण, बजट और संदेश, आपकी सहमति और आपके IP पते से बने बदले हुए कोड के साथ एकत्र करते हैं। इसका उपयोग केवल आपकी पूछताछ का उत्तर देने और, यदि आप विज्ञापनदाता बनते हैं, आपकी बुकिंग और इनवॉइस के प्रबंधन के लिए होता है।

## 4. टिप्पणियाँ और पोल

**टिप्पणियाँ।** हम आपके द्वारा दिखाया जाने वाला नाम और आपकी टिप्पणी, तथा दुरुपयोग रोकने के लिए आपके IP पते से बना एक बदला हुआ कोड एकत्र करते हैं। टिप्पणियाँ प्रकाशन से पहले जाँची जाती हैं; प्रकाशित टिप्पणी में आपका दिया गया नाम दिखता है।

**पोल।** एक पाठक एक वोट सुनिश्चित करने के लिए हम आपके IP पते और ब्राउज़र की जानकारी से बना एक बदला हुआ कोड रखते हैं। हम यह दर्ज नहीं करते कि आप कौन हैं।

## 5. जब आप नौकरी के लिए आवेदन करते हैं

नौकरी के आवेदनों का निपटारा आवेदन फ़ॉर्म पर दिखाई गई सूचना के अनुसार होता है, जिसमें बताया गया है कि हम क्या एकत्र करते हैं, क्यों और कितने समय तक रखते हैं।

## 6. हम व्यक्तिगत जानकारी किसके साथ साझा करते हैं

हम व्यक्तिगत जानकारी न बेचते हैं, न किराए पर देते हैं, न उसका व्यापार करते हैं। व्यक्तिगत जानकारी केवल हमारे उन अधिकृत कर्मचारियों तक पहुँचती है जिन्हें आपके अनुरोध के निपटारे के लिए इसकी आवश्यकता है, और उन सेवा प्रदाताओं द्वारा संसाधित होती है जो हमारे सिस्टम होस्ट करते हैं: {{privacy.hosting}}। बैकअप हमारे अपने उपकरणों पर रखे जाते हैं। हम व्यक्तिगत जानकारी अधिकारियों को केवल क़ानूनी आवश्यकता होने पर देते हैं।

हमारे AI उपकरण हमारे अपने कंप्यूटरों पर चलते हैं; हम पाठकों की व्यक्तिगत जानकारी बाहरी AI सेवाओं को नहीं भेजते।

## 7. हम व्यक्तिगत जानकारी कितने समय तक रखते हैं

- पाठकों की गिनती के कोड: दो दिनों बाद हटा दिए जाते हैं।
- शिकायतें, सुधार के अनुरोध और विज्ञापन पूछताछ: {{privacy.retention}}
- नौकरी के आवेदन: आवेदन फ़ॉर्म की सूचना में बताए अनुसार।

इन अवधियों के बाद व्यक्तिगत जानकारी हटा दी जाती है या अनाम कर दी जाती है, जब तक क़ानून इसे अधिक समय तक रखने की माँग न करे।

## 8. हम व्यक्तिगत जानकारी की सुरक्षा कैसे करते हैं

वेबसाइट एन्क्रिप्टेड कनेक्शन (HTTPS) का उपयोग करती है। व्यक्तिगत जानकारी तक पहुँच अधिकृत कर्मचारियों तक सीमित है, कर्मचारियों के खाते दो-चरणीय प्रमाणीकरण से सुरक्षित हैं, और रिकॉर्ड तक पहुँच दर्ज की जाती है।

## 9. आपके अधिकार

लागू क़ानून के अधीन, आप हमसे अनुरोध कर सकते हैं कि हम:
- आपके बारे में रखी गई व्यक्तिगत जानकारी और उसके प्रसंस्करण का सारांश दें;
- आपकी व्यक्तिगत जानकारी सुधारें, पूरी करें या अपडेट करें;
- आपकी व्यक्तिगत जानकारी हटाएँ, जब उसकी आवश्यकता न रहे या आप अपनी सहमति वापस लें;
- आप कभी भी अपनी सहमति वापस ले सकते हैं (इससे पहले से किए गए प्रसंस्करण पर असर नहीं पड़ता);
- आपकी मृत्यु या अक्षमता की स्थिति में इन अधिकारों का उपयोग करने के लिए किसी अन्य व्यक्ति को नामित करें।

इन अधिकारों के लिए {{privacy.email}} पर लिखें या हमारे [संपर्क करें](/hi/contact) पृष्ठ के फ़ॉर्म में "गोपनीयता या व्यक्तिगत डेटा अनुरोध" चुनें। अनुरोध पर कार्रवाई से पहले हमें आपकी पहचान की पुष्टि करनी पड़ सकती है। यदि आप हमारे उत्तर से संतुष्ट नहीं हैं, तो आप हमारे शिकायत अधिकारी ([शिकायत निवारण](/hi/page/grievance)) से और, ऐसी शिकायतों के लिए कार्यरत होने पर, भारतीय डेटा संरक्षण बोर्ड से संपर्क कर सकते हैं।

## 10. बच्चे

हमारे फ़ॉर्म वयस्कों के लिए हैं। यदि आपकी आयु 18 वर्ष से कम है, तो कृपया अपने माता-पिता या अभिभावक से अपनी ओर से हमसे संपर्क करने को कहें।

## 11. इस नीति में बदलाव

हमारी कार्यप्रणाली बदलने पर हम यह नीति अपडेट करेंगे। अंतिम अपडेट की तारीख़ इस पृष्ठ के ऊपर दिखाई गई है।

## 12. संपर्क

{{org.legalName}}, {{org.address}}। गोपनीयता अनुरोध: {{privacy.email}}।
`,
  },

  terms: {
    title: 'नियम और शर्तें',
    body: `
ये नियम और शर्तें {{org.legalName}} ("TRIEAGLE TIMES", "हम") द्वारा संचालित TRIEAGLE TIMES वेबसाइट, ई-पेपर और संबंधित सेवाओं ("सेवाएँ") के उपयोग पर लागू होती हैं। सेवाओं का उपयोग करके आप इन शर्तों से सहमत होते हैं। यदि आप सहमत नहीं हैं, तो कृपया सेवाओं का उपयोग न करें।

## 1. सेवाओं का उपयोग

आप सेवाओं का उपयोग अपनी व्यक्तिगत, ग़ैर-व्यावसायिक जानकारी के लिए कर सकते हैं। आप सहमत हैं कि आप:
- सेवाओं का उपयोग ऐसे किसी तरीक़े से नहीं करेंगे जो क़ानून का उल्लंघन करे या दूसरों के अधिकारों का हनन करे;
- हमारी लिखित अनुमति के बिना हमारी सामग्री की नक़ल, पुनर्प्रकाशन, बिक्री या व्यवस्थित निष्कर्षण (स्वचालित स्क्रैपिंग सहित) नहीं करेंगे;
- हमारे सिस्टम तक अनधिकृत पहुँच, उनकी सुरक्षा या संचालन में बाधा, या हानिकारक कोड डालने का प्रयास नहीं करेंगे;
- अपनी पहचान या किसी व्यक्ति या संगठन से अपने संबंध के बारे में गलत जानकारी नहीं देंगे।

## 2. हमारी सामग्री

सेवाओं पर मौजूद सभी सामग्री — पाठ, तस्वीरें, ग्राफ़िक्स, वीडियो, ऑडियो, ई-पेपर, हमारा लोगो और डिज़ाइन सहित — TRIEAGLE TIMES या हमारे लाइसेंसदाताओं की है और प्रतिलिप्यधिकार अधिनियम, 1957 तथा अन्य लागू क़ानूनों से संरक्षित है। TRIEAGLE TIMES का नाम और लोगो हमारी लिखित अनुमति के बिना उपयोग नहीं किया जा सकता।

आप हमारी ख़बरों के लिंक साझा कर सकते हैं और TRIEAGLE TIMES के स्पष्ट श्रेय व मूल लिंक के साथ छोटे अंश उद्धृत कर सकते हैं। किसी अन्य पुनरुत्पादन के लिए हमारी पूर्व लिखित अनुमति आवश्यक है; {{org.email}} पर संपर्क करें।

## 3. ई-पेपर

ई-पेपर पढ़ना निःशुल्क है। आप इसे पढ़ सकते हैं और अपने व्यक्तिगत उपयोग के लिए अंक डाउनलोड कर सकते हैं। आप ई-पेपर के पृष्ठ या फ़ाइलें दोबारा वितरित, बेच या प्रकाशित नहीं कर सकते।

## 4. टिप्पणियाँ और भेजी गई सामग्री

टिप्पणी करने, ख़बर की जानकारी भेजने या अन्य सामग्री भेजने पर आप पुष्टि करते हैं कि वह आपकी अपनी है, वैध है और किसी के अधिकारों का उल्लंघन नहीं करती। आप ऐसी सामग्री नहीं भेजेंगे जो मानहानिकारक, अश्लील, घृणास्पद, धमकी भरी, भ्रामक हो या समूहों के बीच वैमनस्य को बढ़ावा दे।

टिप्पणियाँ प्रकाशन से पहले जाँची जाती हैं, और हम अपने विवेक से उन्हें संपादित, अस्वीकार या हटा सकते हैं। टिप्पणी भेजकर आप हमें उसे आपके दिए नाम के साथ सेवाओं पर प्रकाशित करने का ग़ैर-अनन्य, रॉयल्टी-मुक्त लाइसेंस देते हैं।

## 5. विज्ञापन और प्रायोजित सामग्री

विज्ञापन और प्रायोजित सामग्री चिह्नित होती है। विज्ञापनों की सामग्री के लिए विज्ञापनदाता ज़िम्मेदार हैं। किसी विज्ञापन को शामिल करने का अर्थ विज्ञापित उत्पाद या सेवा का समर्थन नहीं है।

## 6. अन्य वेबसाइटों के लिंक

सेवाओं में दूसरों द्वारा संचालित वेबसाइटों के लिंक हो सकते हैं। हम उनकी सामग्री या कार्यप्रणाली के लिए ज़िम्मेदार नहीं हैं, और लिंक का अर्थ समर्थन नहीं है।

## 7. सटीकता और उपलब्धता

हम अपनी सामग्री को सटीक और अद्यतन रखने का पूरा प्रयास करते हैं और गलतियाँ हमारी [सुधार और शिकायत नीति](/hi/page/corrections) के अनुसार सुधारते हैं। फिर भी सेवाएँ "जैसी हैं" के आधार पर प्रदान की जाती हैं। क़ानून द्वारा अनुमत सीमा तक, हम यह गारंटी नहीं देते कि सेवाएँ निर्बाध या त्रुटिरहित रहेंगी। कृपया हमारा [अस्वीकरण](/hi/page/disclaimer) पढ़ें।

## 8. दायित्व की सीमा

क़ानून द्वारा अनुमत सीमा तक, TRIEAGLE TIMES सेवाओं के उपयोग या उपयोग न कर पाने, या उनकी सामग्री पर निर्भरता से होने वाली किसी अप्रत्यक्ष या परिणामी हानि के लिए उत्तरदायी नहीं है। इन शर्तों में ऐसी किसी देनदारी को सीमित नहीं किया गया है जिसे लागू क़ानून के तहत सीमित नहीं किया जा सकता।

## 9. गोपनीयता

हमारी [गोपनीयता नीति](/hi/page/privacy) बताती है कि हम व्यक्तिगत जानकारी कैसे संभालते हैं।

## 10. शिकायतें

हमारी सामग्री के बारे में शिकायत [शिकायत निवारण](/hi/page/grievance) में बताए अनुसार की जा सकती है।

## 11. इन शर्तों में बदलाव

हम समय-समय पर इन शर्तों को अपडेट कर सकते हैं। अंतिम अपडेट की तारीख़ इस पृष्ठ के ऊपर दिखाई गई है। बदलाव के बाद सेवाओं का उपयोग जारी रखने का अर्थ है कि आप अपडेट की गई शर्तें स्वीकार करते हैं।

## 12. लागू क़ानून और क्षेत्राधिकार

ये शर्तें भारत के क़ानूनों के अधीन हैं। लागू क़ानून के अधीन, इनसे उत्पन्न किसी भी विवाद पर {{legal.jurisdiction}} की अदालतों का अनन्य क्षेत्राधिकार होगा।

## 13. संपर्क

{{org.legalName}}, {{org.address}}। ईमेल: {{org.email}}।
`,
  },

  disclaimer: {
    title: 'अस्वीकरण',
    body: `
## सामान्य जानकारी

TRIEAGLE TIMES द्वारा प्रकाशित सामग्री सामान्य जानकारी के लिए है। हम सटीक रिपोर्टिंग का पूरा ध्यान रखते हैं, जैसा हमारे [संपादकीय मानक](/hi/page/ethics) में बताया गया है, फिर भी ख़बरें विकसित होती हैं और गलतियाँ हो सकती हैं। हम गलतियाँ अपनी [सुधार और शिकायत नीति](/hi/page/corrections) के अनुसार सुधारते हैं।

## पेशेवर सलाह नहीं

क़ानूनी, वित्तीय, व्यापारिक, स्वास्थ्य और अन्य विशेष विषयों पर हमारी रिपोर्टिंग पत्रकारिता है, पेशेवर सलाह नहीं। इसे आपकी परिस्थितियों को जानने वाले योग्य वकील, वित्तीय सलाहकार, डॉक्टर या अन्य पेशेवर की सलाह के स्थान पर नहीं माना जाना चाहिए। बाज़ार के आँकड़े विलंबित या अनुमानित हो सकते हैं।

## राय

राय वाले लेख, स्तंभ और विश्लेषण उनके लेखकों के विचार हैं और ज़रूरी नहीं कि TRIEAGLE TIMES के विचार हों।

## विज्ञापन और प्रायोजित सामग्री

विज्ञापन और प्रायोजित सामग्री इसी रूप में चिह्नित होती है। इनकी ज़िम्मेदारी विज्ञापनदाता या प्रायोजक की है, और इनके प्रकाशन का अर्थ यह नहीं कि TRIEAGLE TIMES इनमें शामिल उत्पादों, सेवाओं या दावों का समर्थन करता है।

## टिप्पणियाँ

पाठकों की टिप्पणियाँ उन्हें लिखने वालों के विचार हैं, TRIEAGLE TIMES के नहीं।

## बाहरी लिंक और एम्बेड की गई सामग्री

अन्य वेबसाइटों के लिंक और अन्य सेवाओं से एम्बेड की गई सामग्री (जैसे वीडियो) सुविधा के लिए दी जाती है। हम उन सेवाओं की सामग्री, उपलब्धता या गोपनीयता कार्यप्रणाली के लिए ज़िम्मेदार नहीं हैं।

## अनुवाद

जहाँ हमारी ख़बरें अंग्रेज़ी और हिंदी के अलावा अन्य भाषाओं में दी जाती हैं, वहाँ अनुवाद मशीन-सहायता से किए जाते हैं और हमारे संपादकों द्वारा जाँचे जाते हैं। यदि अनुवाद मूल अंग्रेज़ी या हिंदी ख़बर से भिन्न हो, तो मूल ख़बर मान्य होगी।

## ई-पेपर

ई-पेपर छपे अख़बार की प्रकाशित रूप में डिजिटल प्रतिकृति है। प्रकाशन के बाद इसमें बदलाव नहीं किया जाता; सुधार बाद के संस्करणों में आते हैं।

## संपर्क

इस अस्वीकरण के बारे में प्रश्न {{org.email}} पर भेजे जा सकते हैं।
`,
  },
};

export const SITE_PAGE_DRAFTS: Record<Lang, Record<SitePageKey, { title: string; body: string }>> = { en: EN, hi: HI };

/** The platform's starting draft for one page, as a TipTap document. */
export function sitePageDraft(lang: Lang, key: SitePageKey) {
  const d = SITE_PAGE_DRAFTS[lang][key];
  return { title: d.title, body: draftToDoc(d.body) };
}
