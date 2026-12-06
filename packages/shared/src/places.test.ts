import { describe, expect, it } from 'vitest';
import { CITIES, findPlaces, STATES } from './places.js';

describe('findPlaces', () => {
  it('finds a city in the headline and files it under its state', () => {
    expect(findPlaces('Heavy rain floods Pune streets')).toEqual({ states: ['maharashtra'], cities: ['pune'] });
  });
  it('reads datelines in capitals', () => {
    expect(findPlaces('MUMBAI: The civic body announced…')).toEqual({ states: ['maharashtra'], cities: ['mumbai'] });
  });
  it('Hindi names, with or without nukta', () => {
    expect(findPlaces('लखनऊ में बारिश')).toEqual({ states: ['uttar-pradesh'], cities: ['lucknow'] });
    expect(findPlaces('ग़ाज़ियाबाद में जाम')).toEqual({ states: ['uttar-pradesh'], cities: ['ghaziabad'] });
    expect(findPlaces('महाराष्ट्र सरकार का फैसला')).toEqual({ states: ['maharashtra'], cities: [] });
  });
  it('Delhi is both the state and the city', () => {
    expect(findPlaces('Supreme Court hears plea on New Delhi traffic')).toEqual({ states: ['delhi'], cities: ['delhi'] });
  });
  it('longer names win', () => {
    expect(findPlaces('Navi Mumbai airport opens')).toEqual({ states: ['maharashtra'], cities: ['navi-mumbai'] });
    expect(findPlaces('Jammu and Kashmir polls')).toEqual({ states: ['jammu-kashmir'], cities: [] });
  });
  it('ignores names that are not about the place', () => {
    expect(findPlaces('Punjab National Bank raises rates; Mumbai Indians win')).toEqual({ states: [], cities: [] });
    expect(findPlaces('Cyclone forms over the Bay of Bengal')).toEqual({ states: [], cities: [] });
  });
  it('ignores Hindi words that are also place names', () => {
    expect(findPlaces('वह घर गया और उसकी सूरत बदल गई, कोटा तय हुआ')).toEqual({ states: [], cities: [] });
    expect(findPlaces('Gaya district', '')).toEqual({ states: ['bihar'], cities: ['gaya'] });
  });
  it('does not match inside other words or lower-case text', () => {
    expect(findPlaces('असमान वितरण पर बहस')).toEqual({ states: [], cities: [] });
    expect(findPlaces('a goal in goa-style')).toEqual({ states: [], cities: [] });
  });
  it('a single passing mention in the body is not enough; two are', () => {
    expect(findPlaces('Budget reaction', 'Analysts in Chennai said little.')).toEqual({ states: [], cities: [] });
    expect(findPlaces('Budget reaction', 'In Chennai, traders… Chennai port…')).toEqual({ states: ['tamil-nadu'], cities: ['chennai'] });
  });
  it('a "New Delhi:" dateline alone does not file a national story under Delhi', () => {
    expect(findPlaces('India accelerates chip plans\nNew Delhi: India is…', 'More text')).toEqual({ states: [], cities: [] });
    expect(findPlaces('Delhi HC dismisses suit\nNew Delhi: The Delhi High Court…')).toEqual({ states: ['delhi'], cities: ['delhi'] });
    expect(findPlaces('Water cut announced\nPune: The civic body…')).toEqual({ states: ['maharashtra'], cities: ['pune'] });
  });
  it('a body listing many venues does not file the story under each', () => {
    expect(findPlaces('India ready for the series', 'Ahmedabad Ahmedabad, Hyderabad Hyderabad, Chennai Chennai')).toEqual({ states: [], cities: [] });
  });
  it('every city points at a known state', () => {
    for (const c of CITIES) expect(STATES.some((s) => s.slug === c.state)).toBe(true);
  });
});
