import { describe, expect, it } from 'vitest';
import { checkExpansion, sentencesOf } from './fact-check.js';

const story = 'The municipal corporation approved the revised budget on Friday after a four-hour debate. The allocation for road repairs rises by twelve per cent.';
const source =
  'Press note from the Municipal Commissioner, Rakesh Verma: The revised budget of 4,250 crore rupees was approved on Friday. Storm-water drains receive an additional 40 crore rupees. "Every ward will get a monsoon plan within a fortnight," the commissioner said. Work on 18 underpasses begins in January.';
const corpus = `${story} ${source}`;

describe('checkExpansion', () => {
  it('keeps sentences built only from the story and its verified sources', () => {
    const r = checkExpansion(['The revised budget of 4,250 crore rupees includes an additional 40 crore rupees for storm-water drains.'], corpus, story, 'en');
    expect(r.paragraphs).toHaveLength(1);
    expect(r.removed).toHaveLength(0);
  });
  it('removes a sentence with a number that is not in the sources', () => {
    const r = checkExpansion(['Storm-water drains receive an additional 55 crore rupees.'], corpus, story, 'en');
    expect(r.paragraphs).toHaveLength(0);
    expect(r.removed[0]!.reason).toMatch(/number/);
  });
  it('removes an invented name', () => {
    const r = checkExpansion(['Mayor Sunita Rao welcomed the revised budget on Friday.'], corpus, story, 'en');
    expect(r.removed[0]!.reason).toMatch(/name/);
  });
  it('removes an invented quotation but keeps a real one', () => {
    const fake = checkExpansion(['The commissioner said, "Roads will be perfect before the monsoon arrives."'], corpus, story, 'en');
    expect(fake.removed[0]!.reason).toMatch(/quotation/);
    const real = checkExpansion(['The commissioner said, "Every ward will get a monsoon plan within a fortnight."'], corpus, story, 'en');
    expect(real.paragraphs).toHaveLength(1);
  });
  it('removes speculation made of new words', () => {
    const r = checkExpansion(['Experts fear widespread flooding could devastate neighbourhoods unless authorities act swiftly.'], corpus, story, 'en');
    expect(r.removed[0]!.reason).toMatch(/mostly words/);
  });
  it('removes sentences that only repeat the story', () => {
    const r = checkExpansion(['The municipal corporation approved the revised budget on Friday after a four-hour debate.'], corpus, story, 'en');
    expect(r.removed[0]!.reason).toMatch(/repeats/);
  });
  it('Hindi: Devanagari digits are compared as numbers; invented numbers are removed', () => {
    const hiStory = 'नगर निगम ने शुक्रवार को संशोधित बजट को मंज़ूरी दी।';
    const hiSource = 'प्रेस नोट: बरसाती नालों के लिए 40 करोड़ रुपये अतिरिक्त दिए गए हैं और 18 अंडरपास पर काम जनवरी में शुरू होगा।';
    const ok = checkExpansion(['बरसाती नालों के लिए ४० करोड़ रुपये अतिरिक्त दिए गए हैं।'], `${hiStory} ${hiSource}`, hiStory, 'hi');
    expect(ok.paragraphs).toHaveLength(1);
    const bad = checkExpansion(['बरसाती नालों के लिए 90 करोड़ रुपये अतिरिक्त दिए गए हैं।'], `${hiStory} ${hiSource}`, hiStory, 'hi');
    expect(bad.paragraphs).toHaveLength(0);
  });
  it('splits English and Hindi sentences', () => {
    expect(sentencesOf('One. Two! Three?')).toEqual(['One.', 'Two!', 'Three?']);
    expect(sentencesOf('पहला वाक्य। दूसरा वाक्य।')).toEqual(['पहला वाक्य।', 'दूसरा वाक्य।']);
  });
});
