import { describe, expect, it } from 'vitest';
import { SITE_LANGUAGE_CATALOGUE, checkTranslation, engineSupports, isLocalEndpoint, numbersIn, parseSubtitles, splitSentences, toSrt, toWebVtt } from './translation.js';

const L = (c: string) => SITE_LANGUAGE_CATALOGUE.find((x) => x.code === c)!;

describe('language catalogue', () => {
  it('covers English and the 22 scheduled Indian languages with IndicTrans2 codes', () => {
    const indian = SITE_LANGUAGE_CATALOGUE.filter((l) => l.group === 'indian');
    expect(indian).toHaveLength(23);
    expect(indian.every((l) => l.indicCode)).toBe(true);
  });
  it('marks Urdu, Kashmiri, Sindhi and Arabic right-to-left', () => {
    expect(['ur', 'ks', 'sd', 'ar'].every((c) => L(c).dir === 'rtl')).toBe(true);
    expect(L('mr').dir).toBe('ltr');
  });
});

describe('engine capability', () => {
  it('IndicTrans2 handles English ↔ Indian and Indian ↔ Indian, not French', () => {
    expect(engineSupports('INDICTRANS2', L('en'), L('mr'))).toBe(true);
    expect(engineSupports('INDICTRANS2', L('ta'), L('bn'))).toBe(true);
    expect(engineSupports('INDICTRANS2', L('en'), L('fr'))).toBe(false);
  });
  it('LibreTranslate only for languages its server reports', () => {
    expect(engineSupports('LIBRETRANSLATE', L('en'), L('fr'), ['en', 'fr'])).toBe(true);
    expect(engineSupports('LIBRETRANSLATE', L('en'), L('mr'), ['en', 'fr'])).toBe(false);
  });
  it('accepts only local/private engine addresses', () => {
    expect(isLocalEndpoint('http://10.88.0.2:5000')).toBe(true);
    expect(isLocalEndpoint('http://host.docker.internal:5000')).toBe(true);
    expect(isLocalEndpoint('https://translation.googleapis.com')).toBe(false);
    expect(isLocalEndpoint('https://api.openai.com')).toBe(false);
    expect(isLocalEndpoint('http://translation:7860')).toBe(true); // container on the server's private network
    expect(isLocalEndpoint('http://8.8.8.8:7860')).toBe(false);
    expect(isLocalEndpoint('http://example.com:7860')).toBe(false);
    expect(isLocalEndpoint('ftp://translation:7860')).toBe(false);
  });
});

describe('checks', () => {
  it('reads numbers in Devanagari, Gujarati and Bengali digits', () => {
    expect(numbersIn('४० ट्रेनें, ૧૨ और ২০২৬')).toEqual(['12', '2026', '40']);
  });
  it('flags a changed figure and a missing glossary term', () => {
    const w = checkTranslation('Railways will add 40 trains, said the Ministry of Railways.', 'रेलवे 45 ट्रेनें जोड़ेगा, मंत्रालय ने कहा।', 'hi', [{ term: 'Ministry of Railways', doNotTranslate: false, translations: { hi: 'रेल मंत्रालय' } }]);
    expect(w.some((x) => x.includes('missing: 40'))).toBe(true);
    expect(w.some((x) => x.includes('रेल मंत्रालय'))).toBe(true);
  });
  it('passes a faithful translation', () => {
    expect(checkTranslation('Bookings open on 12 October.', 'बुकिंग 12 अक्टूबर को खुलेगी।', 'hi')).toEqual([]);
  });
  it('splits sentences including the Devanagari danda', () => {
    expect(splitSentences('पहला वाक्य। दूसरा वाक्य! Third one.')).toEqual(['पहला वाक्य।', 'दूसरा वाक्य!', 'Third one.']);
  });
});

describe('subtitles', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,500\nHello <b>there</b>\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line\n';
  it('parses SRT and writes WebVTT and SRT back', () => {
    const cues = parseSubtitles(srt);
    expect(cues).toEqual([{ start: 1, end: 3.5, text: 'Hello there' }, { start: 4, end: 6, text: 'Second line' }]);
    expect(toWebVtt(cues)).toContain('00:00:01.000 --> 00:00:03.500');
    expect(parseSubtitles(toWebVtt(cues))).toEqual(cues);
    expect(parseSubtitles(toSrt(cues))).toEqual(cues);
  });
  it('rejects a file with no cues', () => expect(() => parseSubtitles('just text')).toThrow());
});

import { applyGlossaryFixes, displayHeadline, joinInitials, unshout } from './translation.js';

describe('unshout (capitals before translation)', () => {
  const body = 'A joint drug department and police raid at Shahid Medical Agency in Gonda seized codeine cough syrup. Police recovered 610 ANREX bottles. The DRI and the Delhi High Court were told.';
  it('puts a shouting headline into normal case, keeping names from the story', () => {
    expect(unshout('676 CODEINE COUGH-SYRUP BOTTLES SEIZED AT SHAHID MEDICAL AGENCY: RAID TRIGGERS PROBE', body)).toBe('676 codeine cough-syrup bottles seized at Shahid Medical Agency: Raid triggers probe');
  });
  it('keeps abbreviations and brand names in capitals', () => {
    expect(unshout('DRI SEIZES 610 ANREX BOTTLES IN GONDA', body)).toBe('DRI seizes 610 ANREX bottles in Gonda');
    expect(unshout('IPR CELL ACTS ON FAKE GOODS', '')).toBe('IPR cell acts on fake goods');
  });
  it('lower-cases units joined to numbers', () => {
    expect(unshout('ZOMATO PARENT ETERNAL FACES ₹98.51-CRORE GST DEMAND', 'Zomato parent Eternal got a GST demand.')).toBe('Zomato parent Eternal faces ₹98.51-crore GST demand');
  });
  it('leaves normal text alone', () => {
    const t = 'Delhi High Court grants injunction to Bajaj Finance';
    expect(unshout(t, body)).toBe(t);
    expect(unshout('NEW', body)).toBe('NEW');
  });
});

describe('glossary fixes after translation', () => {
  const gl = [
    { term: 'Trade Marks', doNotTranslate: false, translations: { hi: 'ट्रेडमार्क', 'hi~fix': 'व्यापार चिह्न|व्यापार मार्क' } },
    { term: 'High Court', doNotTranslate: false, translations: { hi: 'उच्च न्यायालय', 'hi~fix': 'हाई कोर्ट' } },
  ];
  it('replaces the wrong forms with the agreed word', () => {
    expect(applyGlossaryFixes('Trade Marks Amendment Bill 2026', 'व्यापार चिह्न संशोधन विधेयक 2026', 'hi', gl)).toBe('ट्रेडमार्क संशोधन विधेयक 2026');
  });
  it('only when the original has the term', () => {
    expect(applyGlossaryFixes('Shop sign rules', 'व्यापार चिह्न नियम', 'hi', gl)).toBe('व्यापार चिह्न नियम');
  });
  it('no fix list: unchanged', () => {
    expect(applyGlossaryFixes('Patent case', 'पेटेंट मामला', 'hi', [{ term: 'Patent', doNotTranslate: false, translations: { hi: 'पेटेंट' } }])).toBe('पेटेंट मामला');
  });
});

describe('Hindi house style after translation', () => {
  it('writes abbreviations without dots', () => {
    expect(joinInitials('राजस्व खुफिया निदेशालय (डी. आर. आई.) और सीमा शुल्क')).toBe('राजस्व खुफिया निदेशालय (डीआरआई) और सीमा शुल्क');
    expect(joinInitials('भौगोलिक संकेत (जी. आई.) टैग')).toBe('भौगोलिक संकेत (जीआई) टैग');
    expect(joinInitials('यह एक वाक्य है।')).toBe('यह एक वाक्य है।');
  });
  it('replaces whole words only', () => {
    const gl = [{ term: 'raid', doNotTranslate: false, translations: { hi: 'छापेमारी', 'hi~fix': 'रेड' } }];
    expect(applyGlossaryFixes('Police raid on credit firm', 'क्रेडिट फर्म पर पुलिस रेड', 'hi', gl)).toBe('क्रेडिट फर्म पर पुलिस छापेमारी');
  });
});

describe('website headline display', () => {
  it('shows a CAPITALS headline in title case, keeping names and abbreviations', () => {
    expect(displayHeadline('TIBCON-TEPCON BRAND WAR HEATS UP: COURT-ORDERED RAID UNCOVERS LOOKALIKE CAPACITORS IN DELHI', 'A raid on TIBCON lookalikes in Delhi. Tepcon capacitors were seized.')).toBe('TIBCON-Tepcon Brand War Heats Up: Court-Ordered Raid Uncovers Lookalike Capacitors in Delhi');
    expect(displayHeadline('ZOMATO PARENT ETERNAL FACES ₹98.51-CRORE GST DEMAND', 'Zomato parent Eternal got a GST demand.')).toBe('Zomato Parent Eternal Faces ₹98.51-Crore GST Demand');
  });
  it('leaves normal headlines and Hindi alone', () => {
    expect(displayHeadline('Delhi High Court restrains fraudsters', '')).toBe('Delhi High Court restrains fraudsters');
    expect(displayHeadline('दिल्ली उच्च न्यायालय का आदेश', '')).toBe('दिल्ली उच्च न्यायालय का आदेश');
  });
});
