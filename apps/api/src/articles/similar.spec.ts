import { describe, expect, it } from 'vitest';
import { buildIndex, tokens } from './similar.js';

const docs = [
  { id: 'a', headline: '676 codeine cough-syrup bottles seized: medical agency raid triggers multi-state supply-chain probe', text: 'A joint drug department and police raid at Shahid Medical Agency in Gonda resulted in the seizure of 676 bottles of codeine-containing cough syrup.' },
  { id: 'b', headline: 'Delhi High Court restrains fraudsters impersonating Bajaj Finance', text: 'The court permanently restrained unknown persons from using the Bajaj Finance and Bajaj Finserv names for fake loan offers.' },
  { id: 'c', headline: 'Trade Marks Amendment Bill 2026 proposes changes to brand protection', text: 'The bill proposes changes to registration, collateral use of trade marks and infringement damages.' },
  { id: 'd', headline: 'Sensex falls 300 points ahead of Fed decision', text: 'Indian stock markets declined as investors awaited the US Federal Reserve.' },
];
const ix = buildIndex(docs);

describe('possible repeats', () => {
  it('finds the same incident under a different headline', () => {
    const m = ix.match('Gonda: Police seize 676 bottles of codeine syrup from Shahid Medical Agency', 'Drug department raid in Gonda; 676 bottles of codeine cough syrup recovered.');
    expect(m[0]?.id).toBe('a');
    expect(m[0]!.score).toBeGreaterThanOrEqual(0.45);
    expect(m[0]!.shared).toContain('676');
  });
  it('does not flag a different story', () => {
    expect(ix.match('Madras High Court rules on Simpleenergy battery patent application', 'The patent office must reconsider the thermal-management patent.').filter((x) => x.score >= 0.3)).toEqual([]);
  });
  it('skips the story itself', () => {
    expect(ix.match(docs[1]!.headline, docs[1]!.text, { exclude: ['b'] }).map((x) => x.id)).not.toContain('b');
  });
  it('ignores filler words', () => {
    expect(tokens('The police said that the court of India will')).toEqual(['police', 'court', 'india']);
  });
});
