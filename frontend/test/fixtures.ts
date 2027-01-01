// Complete, valid records for tests; override only what a test is about.
import type { ActiveBean, Grinder, MethodRecipe, SessionListItem } from '@/lib/api/types';

export function makeSession(overrides: Partial<SessionListItem> = {}): SessionListItem {
  return {
    id: 'session-1',
    beanId: 'bean-1',
    grinderId: 'grinder-1',
    brewingMethod: 'V60',
    grindSetting: 20,
    waterTempCelsius: null,
    brewTimeSeconds: null,
    coffeeGrams: 20,
    waterGrams: 320,
    rating: null,
    secondRating: null,
    tastingNotes: null,
    feedback: null,
    suggestions: null,
    isTemplate: false,
    inProgress: false,
    brewedBy: null,
    coffeeRatio: 16,
    createdAt: '2026-06-02T08:00:00Z',
    updatedAt: '2026-06-02T08:00:00Z',
    beanName: 'Yirgacheffe',
    roastDate: '2026-06-01',
    grinderName: 'Comandante C40',
    ...overrides,
  };
}

export function makeBean(overrides: Partial<ActiveBean> = {}): ActiveBean {
  return {
    id: 'bean-1',
    name: 'Yirgacheffe',
    origin: 'Ethiopia',
    roastDate: '2026-06-01',
    purchaseDate: '2026-06-02',
    remainingGrams: 250,
    variety: null,
    processingMethod: null,
    barcode: null,
    preGround: false,
    isActive: true,
    createdAt: '2026-06-02T00:00:00Z',
    updatedAt: '2026-06-02T00:00:00Z',
    lastBrew: null,
    ...overrides,
  };
}

export function makeGrinder(overrides: Partial<Grinder> = {}): Grinder {
  return {
    id: 'grinder-1',
    brand: 'Comandante',
    model: 'C40',
    grinderType: 'Manual',
    minSetting: 0,
    maxSetting: 40,
    clicksPerNumber: 1,
    scaleType: null,
    description: null,
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** V60 and Espresso rows, with the limits the backend serves. */
export function makeMethods(): MethodRecipe[] {
  return [
    {
      method: 'V60',
      ratio: { min: 14, max: 18 },
      coffeeGrams: { min: 10, max: 60 },
      waterGrams: { min: 140, max: 1080 },
      waterTempCelsius: { min: 88, max: 100 },
      brewTimeSeconds: { min: 120, max: 360 },
      defaultCoffeeGrams: 20,
      defaultWaterGrams: 320,
    },
    {
      method: 'Espresso',
      ratio: { min: 1.5, max: 3 },
      coffeeGrams: { min: 7, max: 25 },
      waterGrams: { min: 10, max: 75 },
      waterTempCelsius: { min: 88, max: 96 },
      brewTimeSeconds: { min: 15, max: 60 },
      defaultCoffeeGrams: 18,
      defaultWaterGrams: 36,
    },
  ];
}
