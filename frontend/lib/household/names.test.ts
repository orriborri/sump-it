import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nextBrewer, readHousehold, saveHousehold } from './names';

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('household names', () => {
  it('stores trimmed, non-blank names', () => {
    expect(saveHousehold([' Sam ', ''])).toEqual(['Sam']);
    expect(readHousehold()).toEqual(['Sam']);
  });

  it.each(['not json', '{"a":1}', '[1, null]'])('treats %s as no names', (stored) => {
    window.localStorage.setItem('sump-it.household', stored);
    expect(readHousehold()).toEqual([]);
  });

  it('still works for this visit when storage is blocked', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(saveHousehold(['Sam', 'Alex'])).toEqual(['Sam', 'Alex']);
    expect(readHousehold()).toEqual([]);
  });
});

describe('nextBrewer', () => {
  it('suggests whoever did not brew last', () => {
    expect(nextBrewer(['Sam', 'Alex'], 'Sam')).toBe('Alex');
    expect(nextBrewer(['Sam', 'Alex'], null)).toBe('Sam');
    expect(nextBrewer(['Sam'], 'Sam')).toBe('Sam');
    expect(nextBrewer([], 'Sam')).toBeUndefined();
  });
});
