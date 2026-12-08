// packages/core/config/utils/__tests__/themeIcons.test.ts

import { describe, expect, it } from 'vitest';

import {
  getThemeIconNames,
  renderThemeIconImports,
  renderThemeIconMap,
} from '../themeIcons.js';

const theme = (name: string, icon?: string) => ({ name, meta: { icon } });

describe('theme icon registry', () => {
  it('keeps unique lucide export names, sorted, CSS quotes stripped', () => {
    const names = getThemeIconNames(
      [
        theme('light', 'Sun'),
        theme('dark', "'Moon'"),
        theme('gold', '"Gem"'),
        theme('sun2', 'Sun'),
        theme('none'),
      ]
    );
    expect(names).toEqual(['Gem', 'Moon', 'Sun']);
  });

  it('fails the build on a name that is not a lucide-react icon, naming theme and value', () => {
    expect(() => getThemeIconNames([theme('x', 'NotAnIcon')])).toThrow(
      /Theme "x": --theme-icon 'NotAnIcon' is not a lucide-react icon name/
    );
    expect(() => getThemeIconNames([theme('y', 'not valid')])).toThrow(/Theme "y"/);
  });

  it('renders aliased named imports and the name to component map', () => {
    expect(renderThemeIconImports(['Gem', 'Sun'])).toBe(
      "import { Gem as ThemeIcon_Gem, Sun as ThemeIcon_Sun } from 'lucide-react';\n"
    );
    expect(renderThemeIconMap(['Gem', 'Sun'])).toBe(
      '{ "Gem": ThemeIcon_Gem, "Sun": ThemeIcon_Sun }'
    );
    expect(renderThemeIconImports([])).toBe('');
  });
});
