// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PathResolver } from '../../utils/PathResolver.js';
import { buildFinalConfig } from '../configBuilder.js';

const logger = { info: () => {}, verbose: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

const finalConfig = (restNextConfig: Record<string, unknown>) =>
  buildFinalConfig({
    restNextConfig,
    discoveredPackages: [],
    routingMode: 'app',
    rewritesConfig: async () => [],
    redirectsConfig: async () => [],
    headersConfig: null,
    missingOptionalDeps: [],
    pathResolver: PathResolver.getInstance(),
    env: {},
    logger,
  });

describe('Next config: Turbopack only', () => {
  let appRoot: string;
  beforeEach(() => {
    appRoot = mkdtempSync(join(tmpdir(), 'dndev-final-config-'));
    PathResolver._reset();
    PathResolver.getInstance().setAppRoot(appRoot);
  });
  afterEach(() => {
    rmSync(appRoot, { recursive: true, force: true });
    PathResolver._reset();
    vi.unstubAllEnvs();
  });

  // REGRESSION: a deploy rebuilt `.next` under a running `dn preview`, whose pages then asked
  // for JS files that were gone
  it('builds into .next, the app\'s distDir, or the folder dn preview gives', () => {
    expect(finalConfig({}).distDir).toBe('.next');
    expect(finalConfig({ distDir: 'out' }).distDir).toBe('out');
    vi.stubEnv('DNDEV_NEXT_DIST_DIR', 'dist/uat');
    expect(finalConfig({ distDir: 'out' }).distDir).toBe('dist/uat');
  });

  // REGRESSION: the framework's webpack function (Safari fix, flag filter, externals) never
  // ran: Next 16 builds with Turbopack
  it('sets no webpack config; an app\'s own passes through', () => {
    expect(finalConfig({})).not.toHaveProperty('webpack');
    const webpack = vi.fn();
    expect(finalConfig({ webpack }).webpack).toBe(webpack);
  });

  it('sets only runAfterProductionCompile in compiler; an app\'s other compiler keys pass through', () => {
    expect(Object.keys(finalConfig({}).compiler)).toEqual(['runAfterProductionCompile']);
    const compiler = { removeConsole: true, runAfterProductionCompile: vi.fn() };
    const merged = finalConfig({ compiler }).compiler;
    expect(merged.removeConsole).toBe(true);
    expect(typeof merged.runAfterProductionCompile).toBe('function');
  });

  it('turns off the X-Powered-By header; an app\'s own poweredByHeader wins', () => {
    expect(finalConfig({}).poweredByHeader).toBe(false);
    expect(finalConfig({ poweredByHeader: true }).poweredByHeader).toBe(true);
  });

  it('a static export (output: export) has no rewrites, redirects or headers', () => {
    const config = finalConfig({ output: 'export' });
    expect(config.output).toBe('export');
    expect(config).not.toHaveProperty('rewrites');
    expect(config).not.toHaveProperty('redirects');
    expect(config).not.toHaveProperty('headers');
  });
});
