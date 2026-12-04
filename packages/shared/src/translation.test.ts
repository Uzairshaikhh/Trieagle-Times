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
