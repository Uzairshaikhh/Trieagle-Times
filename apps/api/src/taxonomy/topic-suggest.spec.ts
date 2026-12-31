import { describe, expect, it } from 'vitest';
import { suggestTopics } from './topic-suggest.js';

const docs = [
  { id: '1', headline: 'DELHI HIGH COURT RESTRAINS FRAUDSTERS IMPERSONATING BAJAJ FINANCE', text: 'The Delhi High Court restrained unknown persons using the Bajaj Finance name for fake loans.' },
  { id: '2', headline: 'Fake loan apps misuse Bajaj Finance brand', text: 'Police said the gang used the Bajaj Finance logo. Delhi police arrested two men.' },
  { id: '3', headline: 'Madras High Court rules on Simpleenergy patent', text: 'Simpleenergy had challenged the rejection of its battery patent application.' },
  { id: '4', headline: 'Simpleenergy patent dispute continues', text: 'The Simpleenergy case returns to the Controller of Patents in Chennai.' },
  { id: '5', headline: 'Sensex falls', text: 'Markets fell on Monday in Mumbai.' },
];

describe('topic suggestions', () => {
  const s = suggestTopics(docs);
  const names = s.map((x) => x.name);
  it('finds brands and cases that run through several stories', () => {
    expect(names).toContain('Bajaj Finance');
    expect(names).toContain('Simpleenergy');
    expect(s.find((x) => x.name === 'Simpleenergy')!.ids.sort()).toEqual(['3', '4']);
  });
  it('leaves out general words, places and one-off names', () => {
    for (const n of ['Delhi', 'Police', 'Monday', 'Mumbai', 'Sensex', 'Delhi High Court', 'High Court']) expect(names).not.toContain(n);
  });
  it('does not repeat a shorter name covering the same stories', () => {
    expect(names).not.toContain('Bajaj');
  });
  it('skips topics that already exist', () => {
    expect(suggestTopics(docs, { exclude: new Set(['simpleenergy']) }).map((x) => x.name)).not.toContain('Simpleenergy');
  });
});
