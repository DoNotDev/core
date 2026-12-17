/**
 * The Vite stand-ins for uninstalled optional features export every name that @donotdev/ui,
 * @donotdev/templates and the feature packages import from them, and none of those takes an
 * optional feature as a namespace (which keeps the whole barrel in every first load).
 * @vitest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  OPTIONAL_STAND_INS,
  standInSource,
} from '../utils/optionalStandIns.js';

const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '../../..');
/** The packages that read optional features through stand-in-safe named imports. */
const READERS = [
  join(PACKAGES, 'ui/src'),
  join(PACKAGES, 'templates/src'),
  ...readdirSync(join(PACKAGES, 'features')).map((feature) =>
    join(PACKAGES, 'features', feature, 'src')
  ),
];
const SPECIFIERS = Object.keys(OPTIONAL_STAND_INS);
/** Optional feature packages (`@donotdev/auth`): the namespace check covers their subpaths too. */
const FEATURES = [
  ...new Set(
    SPECIFIERS.map((specifier) => specifier.split('/').slice(0, 2).join('/'))
  ),
];

/** Source files under `dir`, tests excluded. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory())
      return entry === '__tests__' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry) ? [path] : [];
  });
}

const FILES = READERS.flatMap(sources);

/** Escape a string for a RegExp. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** Value names imported from `specifier` across the readers, with their files. */
function valueImports(specifier: string): Map<string, string> {
  const names = new Map<string, string>();
  const pattern = new RegExp(
    `^\\s*(?:import|export)\\s+(type\\s+)?\\{([^}]*)\\}\\s*from\\s*'${escape(specifier)}'`,
    'gm'
  );
  for (const file of FILES) {
    for (const m of readFileSync(file, 'utf8').matchAll(pattern)) {
      if (m[1]) continue;
      for (const item of m[2].split(',')) {
        const spec = item.trim();
        if (!spec || spec.startsWith('type ')) continue;
        names.set(spec.split(/\s+as\s+/)[0].trim(), file);
      }
    }
  }
  return names;
}

/** Files taking an optional feature (or a subpath of it) as a namespace. */
function namespaceImports(): string[] {
  const pattern = new RegExp(
    `import\\s+\\*\\s+as\\s+\\w+\\s+from\\s*'(?:${FEATURES.map(escape).join('|')})(?:/[^']*)?'`
  );
  return FILES.filter((file) => pattern.test(readFileSync(file, 'utf8')));
}

/**
 * Files that import several value names of one optional package in a statement AND declare
 * something at top level. Turbopack keeps such a whole import statement (every name, e.g.
 * useEntityForm and react-hook-form through `isCrudModuleAvailable`) in the first load: a hub
 * re-exports only, and a local lives in its own one-import module (`crudAvailable.ts`).
 */
function hubsWithLocals(): string[] {
  const statement = new RegExp(
    `^\\s*import\\s+\\{([^}]*)\\}\\s*from\\s*'(?:${SPECIFIERS.map(escape).join('|')})'`,
    'gm'
  );
  return FILES.filter((file) => {
    const code = readFileSync(file, 'utf8');
    const several = [...code.matchAll(statement)].some(
      (m) => m[1].split(',').filter((n) => n.trim() && !n.trim().startsWith('type ')).length > 1
    );
    return several && /^(export\s+)?(const|let|var|function|class)\s/m.test(code);
  });
}

describe('optional feature stand-ins', () => {
  it.each(SPECIFIERS)('exports every name the readers import from %s', (specifier) => {
    const names = valueImports(specifier);
    expect(names.size).toBeGreaterThan(0);
    const missing = [...names].filter(
      ([name]) => !OPTIONAL_STAND_INS[specifier].includes(name)
    );
    expect(missing.map(([name, file]) => `${name} (${file})`)).toEqual([]);
  });

  it('is not bypassed by a namespace import (it keeps the whole package barrel in every first load)', () => {
    expect(namespaceImports()).toEqual([]);
  });

  it('keeps import hubs pure: several names of one package, no local in the same module', () => {
    expect(hubsWithLocals()).toEqual([]);
  });

  it.each(SPECIFIERS)('lists each %s name once and exports each as undefined', (specifier) => {
    const list = OPTIONAL_STAND_INS[specifier];
    expect(new Set(list).size).toBe(list.length);
    const source = standInSource(specifier);
    for (const name of list)
      expect(source).toContain(`export const ${name} = undefined;`);
  });
});
