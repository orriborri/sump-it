// Barcodes on coffee bags, and what product catalogues know about them.

import type { CoffeeBean } from '../api/types';
import { coffeeBrewerClient } from '../trpc/client';

/**
 * The code as stored, or `null` when it is not a real one. The check digit
 * catches misreads and typos. A 12-digit UPC-A is the same number as an EAN-13
 * with a leading zero, and scanners report either, so it is stored as EAN-13.
 */
export function normalizeBarcode(raw: string): string | null {
  const digits = raw.replace(/\s/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(digits)) {
    return null;
  }
  const sum = [...digits].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  if (sum % 10 !== 0) {
    return null;
  }
  return digits.length === 12 ? `0${digits}` : digits;
}

/** What a catalogue could say about a product. Entries are often incomplete. */
export interface Product {
  name?: string;
  origin?: string;
  grams?: number;
  preGround?: boolean;
}

const LIMIT = 100;

/** Trimmed text that fits the bean fields, or `undefined` when there is none. */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, LIMIT) : undefined;
}

/**
 * Look a barcode up. Never fails: an unknown product and an unreachable
 * catalogue both mean the details are typed by hand. The backend's catalogues
 * fill in what Open Food Facts leaves out.
 */
export async function lookupProduct(barcode: string): Promise<Product> {
  const [food, { data: other }] = await Promise.all([
    lookupOpenFoodFacts(barcode),
    coffeeBrewerClient.catalogue.find(barcode),
  ]);
  return {
    name: food.name ?? other?.name,
    origin: food.origin ?? other?.origin ?? undefined,
    grams: food.grams ?? other?.grams ?? undefined,
    preGround: other?.preGround || food.preGround,
  };
}

/** What Open Food Facts knows; nothing when it can't be reached. */
async function lookupOpenFoodFacts(barcode: string): Promise<Product> {
  const fields = 'product_name,brands,origins,product_quantity,product_quantity_unit,categories_tags';
  try {
    const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${fields}`, {
      signal: AbortSignal.timeout(8000),
    });
    const { product = {} } = (await response.json()) as { product?: Record<string, unknown> };
    const brand = text(product.brands)?.split(',')[0].trim();
    const name = text(product.product_name);
    const grams = Number(product.product_quantity);
    return {
      name: text(name && brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name ?? brand),
      origin: text(product.origins),
      preGround: Array.isArray(product.categories_tags) && product.categories_tags.includes('en:ground-coffees'),
      grams: grams > 0 && product.product_quantity_unit === 'g' ? grams : undefined,
    };
  } catch {
    return {};
  }
}

/** The open bag to brew from: the oldest with this barcode, by roast or else purchase date. */
export function bagToOpen<T extends Pick<CoffeeBean, 'barcode' | 'roastDate' | 'purchaseDate'>>(beans: T[], barcode: string): T | undefined {
  return beans
    .filter((bean) => bean.barcode === barcode)
    .sort((a, b) => (a.roastDate ?? a.purchaseDate).localeCompare(b.roastDate ?? b.purchaseDate))[0];
}

/** The most recently bought bag with this barcode. */
export function latestBag(beans: CoffeeBean[], barcode: string): CoffeeBean | undefined {
  return beans
    .filter((bean) => bean.barcode === barcode)
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate))[0];
}
