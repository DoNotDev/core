import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { SCAN_PATTERNS } from '../../constants.js';
import { PathResolver } from '../PathResolver.js';

// REGRESSION: Vercel builds in /vercel/build. One glob from the app folder spelled the
// shared entities/locales by their absolute path, so `**/build/**` matched the folder
// above the repo and every entity translation was dropped from the build.
// Generic guard: the project is checked out under a path holding every folder name the
// framework ignores; nothing above a pattern's own folders may change what it finds.
describe('PathResolver glob: ignore judges only what a pattern searches', () => {
  const ignoredNames = SCAN_PATTERNS.globalIgnore.map((pattern: string) =>
    pattern.replace(/^\*\*\//, '').replace(/\/\*\*$/, '')
  );
  const tmp = mkdtempSync(join(tmpdir(), 'dndev-glob-'));
  const repo = join(tmp, ...ignoredNames, 'repo');
  const app = join(repo, 'apps', 'shop');
  const file = (...segments: string[]) => join(repo, ...segments);
  for (const path of [
    file('apps', 'shop', 'src', 'locales', 'shop_fr.json'),
    file('apps', 'shop', 'src', 'pages', 'locales', 'home_fr.json'),
    file('apps', 'shop', 'src', 'pages', 'build', 'locales', 'stale_fr.json'),
    file('entities', 'locales', 'entity-product_fr.json'),
    file('entities', 'node_modules', 'locales', 'ignored_fr.json'),
    file('node_modules', '@donotdev', 'core', 'i18n', 'locales', 'dndev_fr.json'),
  ]) {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, '{}');
  }
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  const resolver = PathResolver.getInstance();
  const norm = (path: string) => resolver.normalizePath(path);
  const options = (extra: Record<string, unknown> = {}) => ({
    cwd: app,
    absolute: true,
    onlyFiles: true,
    ignore: SCAN_PATTERNS.globalIgnore,
    ...extra,
  });

  it('finds files outside cwd whatever the folders above the repo are named', async () => {
    const files = await resolver._globWithNormalization(
      ['src/locales/*_*.json', norm(file('entities', '**', '*_*.json'))],
      options()
    );
    expect(files).toEqual([
      norm(file('apps', 'shop', 'src', 'locales', 'shop_fr.json')),
      norm(file('entities', 'locales', 'entity-product_fr.json')),
    ]);
  });

  it('never judges the folders a pattern names (framework files under node_modules)', async () => {
    const files = await resolver._globWithNormalization(
      [norm(file('node_modules', '@donotdev', 'core', 'i18n', 'locales', '*_*.json'))],
      options()
    );
    expect(files).toEqual([
      norm(file('node_modules', '@donotdev', 'core', 'i18n', 'locales', 'dndev_fr.json')),
    ]);
  });

  it('keeps anchored excludes: `!` negations and ignore entries name paths from cwd', async () => {
    const files = await resolver._globWithNormalization(
      ['src/**/locales/*_*.json', '!src/locales/*_*.json'],
      options()
    );
    expect(files).toEqual([
      norm(file('apps', 'shop', 'src', 'pages', 'locales', 'home_fr.json')),
    ]);
    const anchored = await resolver._globWithNormalization(
      ['src/**/locales/*_*.json'],
      options({ ignore: [...SCAN_PATTERNS.globalIgnore, 'src/locales/shop_fr.json'] })
    );
    expect(anchored).toEqual(files);
  });

  it('returns paths relative to cwd when absolute is not asked, sync and async alike', async () => {
    const patterns = [
      'src/locales/*_*.json',
      norm(file('entities', 'locales', '*_*.json')),
    ];
    const expected = [
      '../../entities/locales/entity-product_fr.json',
      'src/locales/shop_fr.json',
    ];
    expect(
      await resolver._globWithNormalization(patterns, options({ absolute: false }))
    ).toEqual(expected);
    expect(
      resolver._globWithNormalizationSync(patterns, options({ absolute: false }))
    ).toEqual(expected);
  });
});
