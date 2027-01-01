import { describe, expect, it } from 'vitest';

import { makeBean, makeGrinder, makeMethods, makeSession } from '@/test/fixtures';
import {
  brewAgainHref,
  BREWING_METHODS,
  brewsLeft,
  brewsLeftLabel,
  changesSince,
  clampGrindSetting,
  describeAmounts,
  emptyBrewForm,
  equipmentIssues,
  formToResultRequest,
  formToSessionRequest,
  grindFor,
  liveCoffeeRatio,
  newestBrew,
  parameterIssues,
  describeDial,
  parseBrewingMethod,
  tasteHints,
  turnDial,
  parseNumber,
  parseOptionalNumber,
  ratioChoices,
  recipeFromQuery,
  recipeOf,
  toFriendlyError,
  UNREACHABLE_MESSAGE,
  withCoffee,
  withGrindOf,
  type BrewFormData,
} from './recipe';

function form(overrides: Partial<BrewFormData> = {}): BrewFormData {
  return { ...emptyBrewForm(), ...overrides };
}

describe('constants', () => {
  it('lists the eight brewing methods in order', () => {
    expect(BREWING_METHODS.map((m) => m.value)).toEqual([
      'V60',
      'Chemex',
      'FrenchPress',
      'AeroPress',
      'Espresso',
      'Moka',
      'ColdBrew',
      'Other',
    ]);
  });
});

describe('emptyBrewForm', () => {
  it('returns sensible defaults', () => {
    expect(emptyBrewForm()).toEqual({
      beanId: '',
      grinderId: '',
      brewingMethod: '',
      coffeeGrams: 20,
      waterGrams: 320,
      grindSetting: 20,
    });
  });
});

describe('liveCoffeeRatio', () => {
  it('formats water/coffee with one decimal', () => {
    expect(liveCoffeeRatio(20, 320)).toBe('1:16.0');
    expect(liveCoffeeRatio(18, 36)).toBe('1:2.0');
  });

  it('shows a placeholder when coffee is not positive', () => {
    expect(liveCoffeeRatio(0, 320)).toBe('1:--');
    expect(liveCoffeeRatio(-5, 320)).toBe('1:--');
  });
});

describe('clampGrindSetting', () => {
  const grinder = { minSetting: 5, maxSetting: 30, clicksPerNumber: 1 };

  it('returns the value unchanged when no grinder is selected', () => {
    expect(clampGrindSetting(999)).toBe(999);
  });

  it('clamps below the minimum up to the minimum', () => {
    expect(clampGrindSetting(1, grinder)).toBe(5);
  });

  it('clamps above the maximum down to the maximum', () => {
    expect(clampGrindSetting(100, grinder)).toBe(30);
  });

  it('leaves an in-range value untouched', () => {
    expect(clampGrindSetting(18, grinder)).toBe(18);
    expect(clampGrindSetting(5, grinder)).toBe(5);
    expect(clampGrindSetting(30, grinder)).toBe(30);
  });

  it('moves a value between clicks onto one', () => {
    expect(clampGrindSetting(18.4, grinder)).toBe(18);
    expect(clampGrindSetting(4.5, ode)).toBe(4.2);
  });
});

/** A Fellow Ode: 31 positions, 1, 1.1, 1.2, 2 ... 11. */
const ode = { minSetting: 1, maxSetting: 11, clicksPerNumber: 3 };

describe('turnDial', () => {
  it('visits every position of the dial, up and down', () => {
    const up = [1];
    while (up[up.length - 1] < 11) {
      up.push(turnDial(up[up.length - 1], 1, ode));
    }
    expect(up).toHaveLength(31);
    expect(up.slice(0, 5)).toEqual([1, 1.1, 1.2, 2, 2.1]);
    const down = [11];
    while (down[down.length - 1] > 1) {
      down.push(turnDial(down[down.length - 1], -1, ode));
    }
    expect(down.reverse()).toEqual(up);
  });

  it('stops at the ends, and at zero without a grinder', () => {
    expect(turnDial(11, 1, ode)).toBe(11);
    expect(turnDial(1, -1, ode)).toBe(1);
    expect(turnDial(0, -1, { ...ode, minSetting: 0 })).toBe(0);
    expect(turnDial(0, -1)).toBe(0);
  });

  it('is described with its clicks', () => {
    expect(describeDial(ode)).toBe('1-11, 3 clicks per number');
    expect(describeDial({ ...ode, clicksPerNumber: 1 })).toBe('1-11');
  });
});

describe('tasteHints', () => {
  const v60 = makeMethods()[0];

  it('names the next setting on the grinder', () => {
    const brew = { grindSetting: 2, waterTempCelsius: 94 };
    expect(tasteHints('sour', brew, ode, v60)).toEqual([
      'Grind one click finer: 2 → 1.2',
      'Use hotter water',
      'Brew a little longer',
    ]);
    expect(tasteHints('bitter', brew, ode, v60)).toEqual([
      'Grind one click coarser: 2 → 2.1',
      'Use cooler water',
      'Brew a little shorter',
    ]);
  });

  it('leaves out what cannot go further', () => {
    expect(tasteHints('sour', { grindSetting: 1, waterTempCelsius: 100 }, ode, v60)).toEqual(['Brew a little longer']);
    expect(tasteHints('bitter', { grindSetting: 11, waterTempCelsius: 88 }, ode, v60)).toEqual(['Brew a little shorter']);
  });

  it('works without a grinder, limits or temperature', () => {
    expect(tasteHints('sour', { grindSetting: 4 })).toEqual([
      'Grind one click finer',
      'Use hotter water',
      'Brew a little longer',
    ]);
    expect(tasteHints('bitter', { grindSetting: null })).toEqual(['Use cooler water', 'Brew a little shorter']);
  });
});

describe('toFriendlyError', () => {
  it('maps network-level failures to the friendly message', () => {
    expect(toFriendlyError('Failed to fetch')).toBe(UNREACHABLE_MESSAGE);
    expect(toFriendlyError('NetworkError when attempting to fetch resource')).toBe(
      UNREACHABLE_MESSAGE
    );
    expect(toFriendlyError('fetch failed')).toBe(UNREACHABLE_MESSAGE);
    expect(toFriendlyError('Load failed')).toBe(UNREACHABLE_MESSAGE);
  });

  it('passes backend business errors through unchanged', () => {
    const message = 'Insufficient bean quantity: 5g available, 18g required';
    expect(toFriendlyError(message)).toBe(message);
  });
});

describe('parseNumber', () => {
  it('parses numeric strings', () => {
    expect(parseNumber('18')).toBe(18);
    expect(parseNumber('36.5')).toBe(36.5);
  });

  it('treats blank and non-numeric strings as zero', () => {
    expect(parseNumber('')).toBe(0);
    expect(parseNumber('abc')).toBe(0);
  });
});

describe('parseOptionalNumber', () => {
  it('returns undefined for a blank string', () => {
    expect(parseOptionalNumber('')).toBeUndefined();
    expect(parseOptionalNumber('   ')).toBeUndefined();
  });

  it('parses numeric strings', () => {
    expect(parseOptionalNumber('93')).toBe(93);
  });

  it('returns undefined for a non-numeric string', () => {
    expect(parseOptionalNumber('nope')).toBeUndefined();
  });
});

describe('parseBrewingMethod', () => {
  it.each(BREWING_METHODS)('preserves $value through parsing and request creation', ({ value }) => {
    const brewingMethod = parseBrewingMethod(value);
    expect(brewingMethod).toBe(value);
    expect(formToSessionRequest(form({ brewingMethod })).brewingMethod).toBe(value);
  });

  it('keeps blank and unknown values unselected', () => {
    expect(parseBrewingMethod('')).toBe('');
    expect(parseBrewingMethod('French Press')).toBe('');
  });
});

describe('requests', () => {
  const chosen = { beanId: 'b', grinderId: 'g', brewingMethod: 'V60' } as const;

  it('starts a brew in progress and leaves its result for later', () => {
    const request = formToSessionRequest(form({ ...chosen, rating: 9, brewTimeSeconds: 180, brewedBy: ' Sam ' }));
    expect(request).toMatchObject({
      ...chosen,
      coffeeGrams: 20,
      waterTempCelsius: null,
      inProgress: true,
      brewedBy: 'Sam',
      rating: null,
      brewTimeSeconds: null,
    });
    expect(formToSessionRequest(form({ ...chosen, waterTempCelsius: 94 }))).toMatchObject({
      waterTempCelsius: 94,
      brewedBy: null,
    });
  });

  it('refuses to start without a method', () => {
    expect(() => formToSessionRequest(form())).toThrow('Choose a brewing method');
  });

  it('sends the result with blanks as null', () => {
    expect(formToResultRequest(form())).toEqual({
      waterTempCelsius: null,
      brewTimeSeconds: null,
      rating: null,
      secondRating: null,
      tastingNotes: null,
      feedback: null,
      suggestions: null,
    });
    const result = {
      waterTempCelsius: 94,
      brewTimeSeconds: 185,
      rating: 8.5,
      secondRating: 6,
      tastingNotes: 'Jasmine',
      feedback: 'Fast',
      suggestions: 'Finer',
    };
    expect(formToResultRequest(form(result))).toEqual(result);
  });
});

describe('brew again links', () => {
  it('carry the recipe but not the result', () => {
    const session = makeSession({ rating: 8, waterTempCelsius: 94 });
    const search = brewAgainHref(session).replace('/brew', '');
    expect(recipeFromQuery(search)).toEqual(recipeOf(session));
    expect(search).not.toContain('rating');
  });

  it('ignore missing and invalid values', () => {
    expect(recipeFromQuery(brewAgainHref(makeSession({ waterTempCelsius: null })))).not.toHaveProperty(
      'waterTempCelsius'
    );
    expect(recipeFromQuery('?beanId=b&brewingMethod=Tea&coffeeGrams=lots')).toEqual({ beanId: 'b' });
  });
});

describe('newestBrew', () => {
  it('finds the latest in any order', () => {
    const at = (createdAt: string) => ({ createdAt });
    expect(newestBrew([at('2026-01-02'), at('2026-01-03'), at('2026-01-01')])).toEqual(at('2026-01-03'));
    expect(newestBrew([])).toBeUndefined();
  });
});

describe('brewsLeft', () => {
  it('counts whole brews at the last dose', () => {
    const lastBrew = makeSession({ coffeeGrams: 15 });
    expect(brewsLeftLabel(makeBean({ remainingGrams: 44, lastBrew }))).toBe('2 brews left');
    expect(brewsLeftLabel(makeBean({ remainingGrams: 15, lastBrew }))).toBe('1 brew left');
    expect(brewsLeftLabel(makeBean({ remainingGrams: 14, lastBrew }))).toBe('0 brews left');
  });

  it('is unknown for untracked or never brewed beans', () => {
    expect(brewsLeft(makeBean({ remainingGrams: null, lastBrew: makeSession() }))).toBeNull();
    expect(brewsLeftLabel(makeBean({ lastBrew: null }))).toBe('');
  });
});

describe('grindFor', () => {
  const brews = [
    makeSession({ grinderId: 'grinder-1', brewingMethod: 'V60', grindSetting: 24, createdAt: '2026-01-01' }),
    makeSession({ grinderId: 'grinder-1', brewingMethod: 'Espresso', grindSetting: 8, createdAt: '2026-01-02' }),
  ];

  it('prefers the same method, then anything on that grinder', () => {
    expect(grindFor(makeGrinder(), 'V60', brews, 20)).toBe(24);
    expect(grindFor(makeGrinder(), 'Chemex', brews, 20)).toBe(8);
  });

  it('keeps the current setting in range on a new grinder', () => {
    expect(grindFor(makeGrinder({ id: 'new', maxSetting: 10 }), 'V60', brews, 20)).toBe(10);
  });
});

describe('issues', () => {
  const [v60] = makeMethods();
  /** Labels and details of the amounts that are wrong. */
  const found = (...args: Parameters<typeof parameterIssues>) =>
    parameterIssues(...args).map(({ label, detail }) => [label, detail]);

  it('names the equipment that is missing', () => {
    expect(equipmentIssues(form()).map(({ label }) => label)).toEqual(['Coffee bean', 'Grinder', 'Brewing method']);
    expect(equipmentIssues(form({ beanId: 'b', grinderId: 'g', brewingMethod: 'V60' }))).toEqual([]);
  });

  it('accepts a recipe inside every limit', () => {
    expect(found(form({ waterTempCelsius: 94 }), v60, makeGrinder(), 100)).toEqual([]);
  });

  it('names each amount outside the limits', () => {
    expect(
      found(form({ coffeeGrams: 5, waterGrams: 2000, grindSetting: 50, waterTempCelsius: 40 }), v60, makeGrinder())
    ).toEqual([
      ['Coffee', '10–60 g'],
      ['Water', '140–1080 g'],
      ['Grind setting', '0–40'],
      ['Water temperature', '88–100 °C'],
    ]);
  });

  it('names the nearest click for a grind between clicks', () => {
    const grinder = makeGrinder({ minSetting: 1, maxSetting: 11, clicksPerNumber: 3 });
    expect(found(form({ grindSetting: 4.5 }), v60, grinder)).toEqual([['Grind setting', 'between clicks, try 4.2']]);
    expect(found(form({ grindSetting: 4.1 }), v60, grinder)).toEqual([]);
  });

  it('checks the ratio once both amounts are fine', () => {
    expect(found(form({ waterGrams: 200 }), v60)).toEqual([['Ratio', '1:14–1:18']]);
    expect(found(form({ waterGrams: 400 }), v60)).toEqual([['Ratio', '1:14–1:18']]);
  });

  it('says when the bag is too small', () => {
    expect(found(form(), v60, undefined, 14)).toEqual([['Coffee', 'only 14 g left']]);
  });

  it('only reports missing amounts when the limits are unknown', () => {
    expect(found(form({ coffeeGrams: 0, waterGrams: 0 }))).toEqual([
      ['Coffee', undefined],
      ['Water', undefined],
    ]);
    expect(found(form({ coffeeGrams: 500 }))).toEqual([]);
  });
});

describe('ratios', () => {
  it('offers a handful of round ratios inside the band', () => {
    expect(ratioChoices({ min: 14, max: 18 })).toEqual([14, 15, 16, 17, 18]);
    expect(ratioChoices({ min: 1.5, max: 3 })).toEqual([1.5, 2, 2.5, 3]);
    expect(ratioChoices({ min: 6, max: 18 })).toEqual([6, 9, 12, 15, 18]);
    expect(ratioChoices({ min: 1, max: 30 })).toEqual([5, 10, 15, 20, 25, 30]);
  });

  it('keeps a chosen ratio when the dose changes', () => {
    expect(withCoffee(form(), 15, [15, 16])).toEqual({ coffeeGrams: 15, waterGrams: 240 });
    expect(withCoffee(form({ waterGrams: 333 }), 15, [15, 16])).toEqual({ coffeeGrams: 15 });
  });
});

describe('changesSince', () => {
  it('lists only what differs', () => {
    const last = recipeOf(makeSession({ grindSetting: 22, waterTempCelsius: null }));
    expect(changesSince(last, form({ ...last, grindSetting: 24 }))).toEqual(['grind 22 → 24']);
    expect(changesSince(last, form({ ...last, waterTempCelsius: 94 }))).toEqual(['temperature none → 94 °C']);
    expect(changesSince({ ...last, waterTempCelsius: 94 }, form(last))).toEqual(['temperature 94 → none']);
  });
});

describe('describeAmounts', () => {
  it('reads as one line', () => {
    expect(describeAmounts({ coffeeGrams: 15, waterGrams: 250, grindSetting: 24 })).toBe('15 g : 250 g · 1:16.7 · grind 24');
  });
});

describe('pre-ground coffee', () => {
  const ground = form({ beanId: 'b', brewingMethod: 'V60', grindSetting: null });

  it('needs no grinder and sends none', () => {
    expect(equipmentIssues(ground)).toEqual([]);
    expect(parameterIssues(ground, makeMethods()[0])).toEqual([]);
    expect(formToSessionRequest(ground)).toMatchObject({ grinderId: null, grindSetting: null });
  });

  it('is said in words, and carried by a brew again link', () => {
    const session = makeSession({ grinderId: null, grindSetting: null, grinderName: null });
    expect(describeAmounts(session)).toBe('20 g : 320 g · 1:16.0 · pre-ground');
    expect(brewAgainHref(session)).not.toMatch(/grind/);
    expect(recipeOf(session)).toMatchObject({ grinderId: '', grindSetting: null });
  });

  it('follows the bag', () => {
    expect(withGrindOf(form({ grinderId: 'g' }), makeBean({ preGround: true }))).toMatchObject({
      grinderId: '',
      grindSetting: null,
    });
    expect(withGrindOf(ground, makeBean()).grindSetting).toBe(20);
    expect(grindFor(makeGrinder({ id: 'new' }), 'V60', [], null)).toBe(20);
  });
});
