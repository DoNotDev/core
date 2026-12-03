// packages/core/config/utils/__tests__/routeIcons.test.ts

import { describe, expect, it, vi } from 'vitest';

import { getRouteIconNames } from '../routeIcons.js';

const route = (path: string, icon?: unknown) => ({ path, meta: { icon } });

describe('route icon registry', () => {
  it('keeps unique lucide export names of the routes, sorted', () => {
    const logger = { warn: vi.fn() };
    expect(
      getRouteIconNames(
        [route('/', 'Home'), route('/a', 'Gem'), route('/b', 'Home'), route('/c'), route('/d', '🚀')],
        logger
      )
    ).toEqual(['Gem', 'Home']);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('reports identifier names that are not lucide-react icons', () => {
    const logger = { warn: vi.fn() };
    expect(getRouteIconNames([route('/x', 'NotAnIcon')], logger)).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
