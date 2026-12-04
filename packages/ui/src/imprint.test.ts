import { describe, expect, it } from 'vitest';
import { missingImprintFields, renderImprint } from './components/ImprintLine';

describe('imprint rendering', () => {
  it('substitutes placeholders and marks missing ones visibly', () => {
    const text = renderImprint({ imprintTemplate: 'Printed by {{printerName}} at {{placeOfPrinting}}', printerName: 'A. Printer' });
    expect(text).toBe('Printed by A. Printer at [placeOfPrinting]');
  });
  it('returns null without configured wording (never invents legal text)', () => {
    expect(renderImprint({ printerName: 'X' })).toBeNull();
  });
  it('lists missing required particulars', () => {
    expect(missingImprintFields({ printerName: 'X', editorName: ' ' })).toContain('editorName');
  });
});
