// Names of the people who share this device's coffee. There are no accounts:
// the names live in browser storage and only label brews and ratings.

import { readStored, writeStored } from '../storage';

const STORAGE_KEY = 'sump-it.household';

/** One or two names; an empty list means the household is not set up. */
export type Household = string[];

/** Read the stored names; malformed storage counts as none. */
export function readHousehold(): Household {
  try {
    const stored: unknown = JSON.parse(readStored(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((name) => typeof name === 'string').slice(0, 2) : [];
  } catch {
    return [];
  }
}

/** Store the non-blank names and return them. */
export function saveHousehold(names: string[]): Household {
  const household = names.map((name) => name.trim()).filter((name) => name !== '');
  writeStored(STORAGE_KEY, JSON.stringify(household));
  return household;
}

/** Whoever did not brew last; the first name when that is unknown. */
export function nextBrewer(household: Household, lastBrewer: string | null | undefined): string | undefined {
  return household.find((name) => name !== lastBrewer) ?? household[0];
}
