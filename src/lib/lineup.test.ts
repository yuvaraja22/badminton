import { describe, expect, it } from 'vitest';
import { checkScores, resolveScoreDraft, scorePairKey } from './lineup';

describe('resolveScoreDraft', () => {
  it('shows the saved score when there is no local draft', () => {
    expect(resolveScoreDraft(null, null)).toBe('');
    expect(resolveScoreDraft(0, null)).toBe('0');
    expect(resolveScoreDraft(21, null)).toBe('21');
  });

  it('keeps the user draft while the saved score still matches the draft base', () => {
    expect(resolveScoreDraft(null, { base: '', value: '18' })).toBe('18');
    expect(resolveScoreDraft(15, { base: '15', value: '19' })).toBe('19');
    expect(resolveScoreDraft(15, { base: '15', value: '' })).toBe('');
  });

  it('adopts the updated saved score when it changes externally (e.g. via Edit dialog or another device)', () => {
    expect(resolveScoreDraft(21, { base: '', value: '' })).toBe('21');
    expect(resolveScoreDraft(21, { base: '', value: '10' })).toBe('21');
    expect(resolveScoreDraft(null, { base: '21', value: '21' })).toBe('');
  });
});

describe('scorePairKey', () => {
  it('canonicalizes leading zeros and whitespace to match checkScores numbers', () => {
    expect(scorePairKey('05', '15')).toBe('5-15');
    expect(scorePairKey(' 21 ', ' 17 ')).toBe('21-17');
    expect(scorePairKey('0', '21')).toBe('0-21');
  });

  it('returns null when either side is blank or invalid', () => {
    expect(scorePairKey('', '21')).toBeNull();
    expect(scorePairKey('21', '')).toBeNull();
    expect(scorePairKey('-1', '21')).toBeNull();
    expect(scorePairKey('100', '21')).toBeNull();
    expect(scorePairKey('12.5', '21')).toBeNull();
  });
});

describe('checkScores', () => {
  it('validates completed and live/unfinished scores', () => {
    expect(checkScores('21', '17', 'completed')).toEqual({ ok: true, scoreA: 21, scoreB: 17 });
    expect(checkScores('', '', 'live')).toEqual({ ok: true, scoreA: null, scoreB: null });
    expect(checkScores('10', '10', 'unfinished')).toEqual({ ok: true, scoreA: 10, scoreB: 10 });
    expect(checkScores('15', '15', 'completed').ok).toBe(false);
    expect(checkScores('21', '', 'completed').ok).toBe(false);
  });
});
