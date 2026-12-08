// packages/core/config/utils/__tests__/routeIcons.test.ts

import { describe, expect, it } from 'vitest';

import { getRouteIconNames } from '../routeIcons.js';

const route = (path: string, icon?: unknown) => ({ path, meta: { icon } });

describe('route icon registry', () => {
  it('keeps unique lucide export names of the routes, sorted', () => {
    expect(
      getRouteIconNames(
        [route('/', 'Home'), route('/a', 'Gem'), route('/b', 'Home'), route('/c'), route('/d', '🚀')],
      )
    ).toEqual(['Gem', 'Home']);
  });

  it('fails the build on identifier names that are not lucide-react icons', () => {
    expect(() => getRouteIconNames([route('/x', 'NotAnIcon')])).toThrow(
      /Route "\/x": icon 'NotAnIcon' is not a lucide-react icon name/
    );
  });
});
