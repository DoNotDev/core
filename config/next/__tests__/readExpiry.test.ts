// packages/core/config/next/__tests__/readExpiry.test.ts
// Read rules of the public readers (entityReadRules) and the page expiry of a
// time-conditioned read (expireRouteAt): the cached route re-renders at the next change,
// never later than the app's revalidate.

import { describe, expect, it, vi } from 'vitest';

import { readNoticeEntity, readProductEntity } from '@dndev/test-entities';

import { entityReadRules } from '../../utils/entityRecordSeo.js';
import { READ_CORE } from '../../utils/__tests__/readCore';
import { expireRouteAt } from '../seo/readExpiry.js';

/** 2026-12-07 12:00 in Paris */
const AT = new Date('2026-12-07T11:00:00.000Z');
const ROUTES = [
  { path: '/annonces/:id', collection: 'read_notices' },
  { path: '/produits/:slug', collection: 'read_products' },
];

/** unstable_cache stub recording the revalidate of each entry. */
function cacheStub() {
  const seconds: number[] = [];
  const cache = vi.fn((fn: () => Promise<unknown>, _keys: string[], options: { revalidate: number }) => {
    seconds.push(options.revalidate);
    return fn;
  });
  return { cache: cache as never, seconds };
}

describe('entityReadRules', () => {
  it('filters by the hidden statuses and the read conditions at the time of the read', () => {
    const rules = entityReadRules({ readNoticeEntity, readProductEntity }, ROUTES, READ_CORE);
    expect(rules.read_notices?.timed).toBe(true);
    expect(rules.read_products?.timed).toBe(false);
    expect(rules.read_products?.filter(AT)).toEqual([
      { field: 'status', operator: 'not-in', value: ['draft', 'deleted'] },
      { field: 'brandStatus', operator: '==', value: 'available' },
    ]);
    expect(rules.read_notices?.filter(AT)).toContainEqual({ field: 'endsOn', operator: '>=', value: '2026-12-07' });
  });

  it('hands the next change of a read to onExpiry; none without a time condition', async () => {
    const onExpiry = vi.fn();
    const rules = entityReadRules({ readNoticeEntity, readProductEntity }, ROUTES, READ_CORE, onExpiry);
    expect((await rules.read_notices?.expire([], AT))?.toISOString()).toBe('2026-12-07T23:00:00.000Z');
    expect(onExpiry).toHaveBeenCalledExactlyOnceWith(new Date('2026-12-07T23:00:00.000Z'), AT);
    onExpiry.mockClear();
    expect(await rules.read_products?.expire([], AT)).toBeNull();
    expect(onExpiry).not.toHaveBeenCalled();
  });

  it('fails on a route whose collection has no entity', () => {
    expect(() => entityReadRules({ readProductEntity }, [ROUTES[0]!], READ_CORE)).toThrow(/read_notices/);
  });
});

describe('expireRouteAt', () => {
  it('lowers the route revalidate to the seconds left, at least 1', async () => {
    const { cache, seconds } = cacheStub();
    await expireRouteAt(new Date(AT.getTime() + 90_500), AT, 3600, cache);
    await expireRouteAt(new Date(AT.getTime() - 5_000), AT, 3600, cache);
    expect(seconds).toEqual([91, 1]);
  });

  it('never above the app revalidate; any expiry with revalidate false', async () => {
    const { cache, seconds } = cacheStub();
    await expireRouteAt(new Date(AT.getTime() + 3_600_000), AT, 3600, cache);
    expect(seconds).toEqual([]);
    await expireRouteAt(new Date(AT.getTime() + 86_400_000), AT, false, cache);
    expect(seconds).toEqual([86_400]);
  });
});
