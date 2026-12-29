import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeBean } from '@/test/fixtures';

import { bagToOpen, latestBag, lookupProduct, normalizeBarcode } from './barcode';

afterEach(() => vi.unstubAllGlobals());

describe('normalizeBarcode', () => {
  it('accepts real EAN-13, EAN-8 and GTIN-14 codes', () => {
    expect(normalizeBarcode('8000070020580')).toBe('8000070020580');
    expect(normalizeBarcode(' 8000 0700 20580 ')).toBe('8000070020580');
    expect(normalizeBarcode('96385074')).toBe('96385074');
    expect(normalizeBarcode('18000070020587')).toBe('18000070020587');
  });

  it('stores UPC-A as the EAN-13 it is', () => {
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
    expect(normalizeBarcode('0036000291452')).toBe('0036000291452');
  });

  it.each(['', '123', '8000070020581', '80000700205', 'K06-02', 'https://example.com'])('rejects %j', (code) => {
    expect(normalizeBarcode(code)).toBeNull();
  });
});

describe('lookupProduct', () => {
  /** Answer like Open Food Facts does, and like the backend when it knows `other`. */
  const answer = (body: unknown, other?: unknown) => {
    const fetch = vi.fn(async (url: string) =>
      url.includes('openfoodfacts')
        ? { json: async () => body }
        : { ok: other !== undefined, status: other ? 200 : 404, json: async () => other ?? { error: 'Product not found' } }
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('reads name, origin and weight', async () => {
    const fetch = answer({
      product: {
        brands: 'Lavazza, Other',
        product_name: 'Qualita Oro',
        origins: 'South America',
        product_quantity: 250,
        product_quantity_unit: 'g',
        categories_tags: ['en:coffees', 'en:ground-coffees'],
      },
    });
    expect(await lookupProduct('8000070020580')).toEqual({
      name: 'Lavazza Qualita Oro',
      origin: 'South America',
      grams: 250,
      preGround: true,
    });
    expect(fetch.mock.calls[0][0]).toContain('/product/8000070020580.json');
  });

  it('does not repeat a brand that is already in the name', async () => {
    answer({ product: { brands: 'Lavazza', product_name: 'LAVAZZA Crema' } });
    expect((await lookupProduct('1')).name).toBe('LAVAZZA Crema');
  });

  it('uses what there is in a partial entry', async () => {
    answer({ product: { brands: 'Lavazza', product_name: '', product_quantity: '250', product_quantity_unit: 'g' } });
    expect(await lookupProduct('1')).toEqual({ name: 'Lavazza', origin: undefined, grams: 250, preGround: false });
    answer({ product: { product_name: 'Filter', product_quantity: 330, product_quantity_unit: 'ml' } });
    expect(await lookupProduct('1')).toEqual({ name: 'Filter', origin: undefined, grams: undefined, preGround: false });
  });

  it('fills the gaps from the other catalogues', async () => {
    const other = { name: 'Paulig Café Barcelona', origin: 'Colombia', grams: 450, preGround: true };
    const fetch = answer({ product: { brands: 'Paulig' } }, other);
    expect(await lookupProduct('6411300170562')).toEqual({ ...other, name: 'Paulig' });
    expect(fetch.mock.calls[1][0]).toContain('/catalogue/6411300170562');
    answer({ status: 0 }, { ...other, origin: null, grams: null, preGround: false });
    expect(await lookupProduct('1')).toEqual({ name: other.name, preGround: false });
  });

  it('knows nothing about a missing product', async () => {
    answer({ status: 0 });
    expect(await lookupProduct('1')).toEqual({ name: undefined, origin: undefined, grams: undefined, preGround: false });
  });

  it('knows nothing while offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await lookupProduct('1')).toEqual({});
  });
});

describe('bags with the same barcode', () => {
  const bags = [
    makeBean({ id: 'new', barcode: '96385074', roastDate: '2026-06-10', purchaseDate: '2026-06-12' }),
    makeBean({ id: 'old', barcode: '96385074', roastDate: '2026-05-10', purchaseDate: '2026-05-12' }),
    makeBean({ id: 'other', roastDate: '2020-01-01' }),
  ];

  it('opens the oldest roast and copies from the newest purchase', () => {
    expect(bagToOpen(bags, '96385074')?.id).toBe('old');
    expect(latestBag(bags, '96385074')?.id).toBe('new');
    const undated = makeBean({ id: 'undated', barcode: '96385074', roastDate: null, purchaseDate: '2026-05-01' });
    expect(bagToOpen([...bags, undated], '96385074')?.id).toBe('undated');
    expect(bagToOpen([undated, ...bags], '96385074')?.id).toBe('undated');
    expect(bagToOpen(bags, '8000070020580')).toBeUndefined();
  });
});
