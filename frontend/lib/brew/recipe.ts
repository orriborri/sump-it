// Pure, framework-free helpers for the brew-logging workflow.
//
// All logic the stepper needs that does not require React or the network lives
// here so it is cheap to unit test to 100% (see `vitest.config.ts`). The React
// components in `app/brew/` are thin shells over these helpers and the typed
// client.
//
// The live coffee ratio mirrors the backend's `coffee_ratio` (water / coffee).

import type {
  ActiveBean,
  BrewingMethod,
  BrewingSession,
  BrewResultRequest,
  CreateBrewingSessionRequest,
  Grinder,
  MethodRecipe,
} from '@/lib/api/types';
import { BREWING_METHODS } from '@/lib/brewing-methods';

export { BREWING_METHODS };

/** Resolve a raw select value against the supported methods; unknown values stay unselected. */
export function parseBrewingMethod(value: string): BrewingMethod | '' {
  return BREWING_METHODS.find((method) => method.value === value)?.value ?? '';
}

/** The mutable brew form backing the whole stepper. */
export interface BrewFormData {
  // Step 1: equipment selection.
  beanId: string;
  grinderId: string;
  brewingMethod: BrewingMethod | '';
  // Step 2: brewing parameters.
  coffeeGrams: number;
  waterGrams: number;
  /** `null` for coffee that was bought ground, which needs no grinder. */
  grindSetting: number | null;
  waterTempCelsius?: number;
  brewTimeSeconds?: number;
  // Step 3: brew & rate.
  rating?: number;
  secondRating?: number;
  brewedBy?: string;
  tastingNotes?: string;
  feedback?: string;
  suggestions?: string;
}

/** A starting point for a grinder that has not been used yet. */
export const DEFAULT_GRIND = 20;

/** The initial form used when the page first loads or after a reset. */
export function emptyBrewForm(): BrewFormData {
  return {
    beanId: '',
    grinderId: '',
    brewingMethod: '',
    coffeeGrams: 20,
    waterGrams: 320,
    grindSetting: DEFAULT_GRIND,
  };
}

/**
 * Live coffee ratio (water / coffee) as a `1:N` string with one decimal, or a
 * placeholder when the coffee dose is not positive (so the display never shows
 * Infinity/NaN while the user is still typing).
 */
export function liveCoffeeRatio(coffeeGrams: number, waterGrams: number): string {
  if (coffeeGrams <= 0) {
    return '1:--';
  }
  return `1:${(waterGrams / coffeeGrams).toFixed(1)}`;
}

/** The dial of a grinder: its range, and how often it clicks per number. */
type Dial = Pick<Grinder, 'minSetting' | 'maxSetting' | 'clicksPerNumber'>;

/**
 * Keep a grind setting on the selected grinder: inside its range, and on a
 * click. When no grinder is selected the value is returned unchanged.
 */
export function clampGrindSetting(setting: number, grinder?: Dial): number {
  return grinder ? turnDial(setting, 0, grinder) : setting;
}

/**
 * Turn the dial a number of clicks, stopping at its ends. The decimal counts
 * clicks past the number, so with three clicks 4.2 is followed by 5.
 */
export function turnDial(setting: number, by: number, grinder?: Dial): number {
  const { minSetting, maxSetting, clicksPerNumber } = grinder ?? {
    minSetting: 0,
    maxSetting: Infinity,
    clicksPerNumber: 1,
  };
  const inRange = Math.min(maxSetting, Math.max(minSetting, setting));
  const whole = Math.floor(inRange);
  const past = Math.min(Math.round((inRange - whole) * 10), clicksPerNumber - 1);
  const clicks = whole * clicksPerNumber + past + by;
  const turned = Number(`${Math.floor(clicks / clicksPerNumber)}.${Math.abs(clicks % clicksPerNumber)}`);
  return Math.min(maxSetting, Math.max(minSetting, turned));
}

/** A dial's range in words, e.g. `1-11, 3 clicks per number`. */
export function describeDial({ minSetting, maxSetting, clicksPerNumber }: Dial): string {
  return `${minSetting}-${maxSetting}${clicksPerNumber > 1 ? `, ${clicksPerNumber} clicks per number` : ''}`;
}

/** What was wrong with the taste. */
export type Taste = 'sour' | 'bitter';

/**
 * What to change next time, strongest first. Sour coffee is under-extracted
 * and bitter coffee over-extracted, so the hints are each other's opposites.
 *
 * shortcut: assumes a lower number grinds finer; give grinders a direction if
 * one that counts the other way is added.
 */
export function tasteHints(
  taste: Taste,
  { grindSetting, waterTempCelsius }: Pick<BrewFormData, 'grindSetting' | 'waterTempCelsius'>,
  grinder?: Dial,
  limits?: Pick<MethodRecipe, 'waterTempCelsius'>
): string[] {
  const sour = taste === 'sour';
  const hints: string[] = [];
  const direction = sour ? 'finer' : 'coarser';
  if (grindSetting !== null && !grinder) {
    hints.push(`Grind one click ${direction}`);
  } else if (grindSetting !== null) {
    const next = turnDial(grindSetting, sour ? -1 : 1, grinder);
    // At the end of the dial there is nothing finer or coarser to try.
    if (next !== grindSetting) {
      hints.push(`Grind one click ${direction}: ${grindSetting} → ${next}`);
    }
  }
  const { min, max } = limits?.waterTempCelsius ?? { min: 0, max: 100 };
  if (sour && (waterTempCelsius ?? min) < max) {
    hints.push('Use hotter water');
  }
  if (!sour && (waterTempCelsius ?? max) > min) {
    hints.push('Use cooler water');
  }
  hints.push(sour ? 'Brew a little longer' : 'Brew a little shorter');
  return hints;
}

/**
 * Parse a required numeric input value, treating a blank or non-numeric string
 * as 0 so a controlled number field always stays defined.
 */
export function parseNumber(value: string): number {
  const parsed = Number(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Parse an optional numeric input value: a blank string means "not provided"
 * (undefined), and a non-numeric string also collapses to undefined.
 */
export function parseOptionalNumber(value: string): number | undefined {
  if (value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** Friendly message shown when the brewing backend cannot be reached. */
export const UNREACHABLE_MESSAGE =
  'Can’t reach the brewing service. Check your connection and try again.';

/**
 * Map a client error string to a user-facing message. Network-level failures
 * (a rejected `fetch`, which `apiFetch` surfaces as its raw message) become the
 * friendly unreachable message; backend business errors (insufficient quantity,
 * recipe violations) are already actionable and pass through unchanged.
 */
export function toFriendlyError(error: string): string {
  const networkHints = ['failed to fetch', 'networkerror', 'network error', 'fetch failed', 'load failed'];
  const lowered = error.toLowerCase();
  if (networkHints.some((hint) => lowered.includes(hint))) {
    return UNREACHABLE_MESSAGE;
  }
  return error;
}

/** Trim optional text and represent a blank value as absent. */
function trimmedOrNull(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Build the request that starts a brew. Its result is recorded separately, once
 * the coffee is made (see {@link formToResultRequest}). An unselected brewing
 * method is rejected before a request can be built.
 */
export function formToSessionRequest(form: BrewFormData): CreateBrewingSessionRequest {
  if (form.brewingMethod === '') {
    throw new Error('Choose a brewing method');
  }
  return {
    beanId: form.beanId,
    grinderId: form.grindSetting === null ? null : form.grinderId,
    brewingMethod: form.brewingMethod,
    grindSetting: form.grindSetting,
    waterTempCelsius: form.waterTempCelsius ?? null,
    brewTimeSeconds: null,
    coffeeGrams: form.coffeeGrams,
    waterGrams: form.waterGrams,
    rating: null,
    secondRating: null,
    tastingNotes: null,
    feedback: null,
    suggestions: null,
    isTemplate: false,
    inProgress: true,
    brewedBy: trimmedOrNull(form.brewedBy),
  };
}

/** Build the request that records how a brew turned out. */
export function formToResultRequest(form: BrewFormData): BrewResultRequest {
  return {
    waterTempCelsius: form.waterTempCelsius ?? null,
    brewTimeSeconds: form.brewTimeSeconds ?? null,
    rating: form.rating ?? null,
    secondRating: form.secondRating ?? null,
    tastingNotes: trimmedOrNull(form.tastingNotes),
    feedback: trimmedOrNull(form.feedback),
    suggestions: trimmedOrNull(form.suggestions),
  };
}

/** The part of a form, or of a saved brew, that can be brewed again. */
export type Recipe = Pick<
  BrewFormData,
  | 'beanId'
  | 'grinderId'
  | 'brewingMethod'
  | 'coffeeGrams'
  | 'waterGrams'
  | 'grindSetting'
  | 'waterTempCelsius'
>;

/** The recipe of a saved brew, without its result. */
export function recipeOf(session: BrewingSession): Recipe {
  return {
    beanId: session.beanId,
    grinderId: session.grinderId ?? '',
    brewingMethod: session.brewingMethod,
    coffeeGrams: session.coffeeGrams,
    waterGrams: session.waterGrams,
    grindSetting: session.grindSetting,
    waterTempCelsius: session.waterTempCelsius ?? undefined,
  };
}

/** Link to the brew page with a saved brew's recipe filled in. Logs nothing. */
export function brewAgainHref(session: BrewingSession): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(recipeOf(session))) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  }
  return `/brew?${query.toString()}`;
}

/** Read the recipe fields a {@link brewAgainHref} link carries; ignores the rest. */
export function recipeFromQuery(search: string): Partial<Recipe> {
  const query = new URLSearchParams(search);
  const recipe: Partial<Recipe> = {};
  for (const key of ['beanId', 'grinderId'] as const) {
    const value = query.get(key);
    if (value) {
      recipe[key] = value;
    }
  }
  const method = parseBrewingMethod(query.get('brewingMethod') ?? '');
  if (method !== '') {
    recipe.brewingMethod = method;
  }
  for (const key of ['coffeeGrams', 'waterGrams', 'grindSetting', 'waterTempCelsius'] as const) {
    const value = parseOptionalNumber(query.get(key) ?? '');
    if (value !== undefined) {
      recipe[key] = value;
    }
  }
  return recipe;
}

/** Fit the grinder fields to the bag: ground coffee has neither, whole beans need both. */
export function withGrindOf<T extends Recipe>(recipe: T, bean: Pick<ActiveBean, 'preGround'> | undefined): T {
  if (bean?.preGround) {
    return { ...recipe, grinderId: '', grindSetting: null };
  }
  return { ...recipe, grindSetting: recipe.grindSetting ?? DEFAULT_GRIND };
}

/** The newest of several brews, if there are any. */
export function newestBrew<T extends { createdAt: string }>(brews: T[]): T | undefined {
  return brews.reduce<T | undefined>(
    (newest, brew) => (newest && newest.createdAt >= brew.createdAt ? newest : brew),
    undefined
  );
}

/** Whole brews left in a bag at its last dose, or `null` when unknown. */
export function brewsLeft(bean: Pick<ActiveBean, 'remainingGrams' | 'lastBrew'>): number | null {
  if (bean.remainingGrams === null || bean.lastBrew === null) {
    return null;
  }
  return Math.floor(bean.remainingGrams / bean.lastBrew.coffeeGrams);
}

/** Label for {@link brewsLeft}, or an empty string when it is unknown. */
export function brewsLeftLabel(bean: Pick<ActiveBean, 'remainingGrams' | 'lastBrew'>): string {
  const left = brewsLeft(bean);
  if (left === null) {
    return '';
  }
  return left === 1 ? '1 brew left' : `${left} brews left`;
}

/**
 * The setting last used on a grinder, preferring brews with the same method,
 * and falling back to the current setting when the grinder is new.
 */
export function grindFor(
  grinder: Grinder,
  method: BrewFormData['brewingMethod'],
  brews: BrewingSession[],
  current: number | null
): number {
  const onGrinder = brews.filter((brew) => brew.grinderId === grinder.id);
  const last = newestBrew(onGrinder.filter((brew) => brew.brewingMethod === method)) ?? newestBrew(onGrinder);
  return clampGrindSetting(last?.grindSetting ?? current ?? DEFAULT_GRIND, grinder);
}

/** A field that stops the brew from starting, and why. */
export interface BrewIssue {
  /** DOM id of the control that fixes it. */
  fieldId: string;
  label: string;
  /** Set when the value is wrong rather than missing. */
  detail?: string;
}

/** What is missing from the equipment choices. */
export function equipmentIssues(form: BrewFormData): BrewIssue[] {
  const issues: BrewIssue[] = [];
  if (form.beanId === '') {
    issues.push({ fieldId: 'bean-select', label: 'Coffee bean' });
  }
  if (form.grindSetting !== null && form.grinderId === '') {
    issues.push({ fieldId: 'grinder-select', label: 'Grinder' });
  }
  if (form.brewingMethod === '') {
    issues.push({ fieldId: 'method-select', label: 'Brewing method' });
  }
  return issues;
}

/**
 * What is wrong with the amounts. Without `limits` (the table could not be
 * loaded) only missing amounts are reported and the backend checks the rest.
 */
export function parameterIssues(
  form: BrewFormData,
  limits?: MethodRecipe,
  grinder?: Grinder,
  remainingGrams: number | null = null
): BrewIssue[] {
  const issues: BrewIssue[] = [];
  /** Report a value outside its range. */
  const check = (
    fieldId: string,
    label: string,
    value: number | undefined,
    range: { min: number; max: number } | undefined,
    unit: string
  ) => {
    if (value !== undefined && range && (value < range.min || value > range.max)) {
      issues.push({ fieldId, label, detail: `${range.min}–${range.max}${unit}` });
    }
  };
  if (form.coffeeGrams <= 0) {
    issues.push({ fieldId: 'coffee-input', label: 'Coffee' });
  } else if (remainingGrams !== null && form.coffeeGrams > remainingGrams) {
    issues.push({ fieldId: 'coffee-input', label: 'Coffee', detail: `only ${remainingGrams} g left` });
  } else {
    check('coffee-input', 'Coffee', form.coffeeGrams, limits?.coffeeGrams, ' g');
  }
  if (form.waterGrams <= 0) {
    issues.push({ fieldId: 'water-input', label: 'Water' });
  } else {
    check('water-input', 'Water', form.waterGrams, limits?.waterGrams, ' g');
  }
  if (issues.length === 0 && limits) {
    const ratio = form.waterGrams / form.coffeeGrams;
    if (ratio < limits.ratio.min || ratio > limits.ratio.max) {
      issues.push({
        fieldId: 'water-input',
        label: 'Ratio',
        detail: `1:${limits.ratio.min}–1:${limits.ratio.max}`,
      });
    }
  }
  check(
    'grind-input',
    'Grind setting',
    form.grindSetting ?? undefined,
    grinder && { min: grinder.minSetting, max: grinder.maxSetting },
    ''
  );
  if (form.grindSetting !== null && !issues.some(({ fieldId }) => fieldId === 'grind-input')) {
    const nearest = clampGrindSetting(form.grindSetting, grinder);
    if (nearest !== form.grindSetting) {
      issues.push({ fieldId: 'grind-input', label: 'Grind setting', detail: `between clicks, try ${nearest}` });
    }
  }
  check('temperature-input', 'Water temperature', form.waterTempCelsius, limits?.waterTempCelsius, ' °C');
  return issues;
}

/** Up to six round ratios inside a method's band. */
export function ratioChoices(band: { min: number; max: number }): number[] {
  /** Every multiple of `step` inside the band. */
  const multiples = (step: number) => {
    const values: number[] = [];
    for (let value = Math.ceil(band.min / step) * step; value <= band.max; value += step) {
      values.push(value);
    }
    return values;
  };
  const steps = [0.5, 1, 2, 3, 4];
  return multiples(steps.find((step) => multiples(step).length <= 6) ?? 5);
}

/** Water for a dose at a ratio, in whole grams. */
export function waterFor(coffeeGrams: number, ratio: number): number {
  return Math.round(coffeeGrams * ratio);
}

/** Change the dose; water follows when it was set by one of the ratio choices. */
export function withCoffee(form: BrewFormData, coffeeGrams: number, ratios: number[]): Partial<BrewFormData> {
  const ratio = ratios.find((choice) => waterFor(form.coffeeGrams, choice) === form.waterGrams);
  return ratio === undefined
    ? { coffeeGrams }
    : { coffeeGrams, waterGrams: waterFor(coffeeGrams, ratio) };
}

/** The amounts that differ from the last brew, e.g. `grind 22 → 24`. */
export function changesSince(last: Recipe, form: BrewFormData): string[] {
  const fields = [
    ['coffee', last.coffeeGrams, form.coffeeGrams, ' g'],
    ['water', last.waterGrams, form.waterGrams, ' g'],
    ['grind', last.grindSetting, form.grindSetting, ''],
    ['temperature', last.waterTempCelsius, form.waterTempCelsius, ' °C'],
  ] as const;
  return fields
    .filter(([, before, after]) => before !== after)
    .map(([name, before, after, unit]) => `${name} ${before ?? 'none'} → ${after === undefined ? 'none' : `${after}${unit}`}`);
}

/** One-line amounts, e.g. `15 g : 250 g · 1:16.7 · grind 24`. */
export function describeAmounts(recipe: Pick<Recipe, 'coffeeGrams' | 'waterGrams' | 'grindSetting'>): string {
  return `${recipe.coffeeGrams} g : ${recipe.waterGrams} g · ${liveCoffeeRatio(
    recipe.coffeeGrams,
    recipe.waterGrams
  )} · ${recipe.grindSetting === null ? 'pre-ground' : `grind ${recipe.grindSetting}`}`;
}
