// packages/core/utils/src/common/singleton.ts

/**
 * @fileoverview Singleton utility functions
 * @description Provides singleton pattern implementation for the framework
 *
 * This module provides utilities for creating singleton instances with proper
 * initialization, error handling, and CSR/SSR safety.
 *
 * **Key Features:**
 * - Lazy initialization with factory functions
 * - CSR/SSR safety
 * - Error handling and graceful degradation
 * - Type-safe singleton creation
 * - Method proxy support for direct access
 * - **globalThis-backed singletons** that survive bundler chunk splits and HMR
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 *
 * **Usage Patterns:**
 * ```typescript
 * // Bundler-safe singleton (preferred for cross-package singletons)
 * const registry = getGlobalSingleton('field-registry', () => new FieldRegistry());
 *
 * // Simple singleton (OK for single-file, same-chunk use)
 * const getMyService = createSingleton(MyService);
 *
 * // Singleton with constructor arguments
 * const getMyService = createSingleton(MyService, arg1, arg2);
 *
 * // Singleton with factory function
 * const getMyService = createSingleton(() => new MyService(config));
 * ```
 */

// =============================================================================
// globalThis-backed singletons
// =============================================================================

/**
 * Global singleton registry key.
 * One key on globalThis, all singletons stored inside as a Map.
 */
const GLOBAL_KEY = '__DNDEV_SINGLETONS__';

/**
 * Get the global singleton registry. Creates it on first access.
 */
function getSingletonRegistry(): Map<string, unknown> {
  if (typeof globalThis !== 'undefined') {
    // why: the registry slot is framework-private and not declared on globalThis
    const g = globalThis as { [GLOBAL_KEY]?: Map<string, unknown> };
    const existing = g[GLOBAL_KEY];
    if (existing) {
      return existing;
    }
    const created = new Map<string, unknown>();
    g[GLOBAL_KEY] = created;
    return created;
  }
  // Fallback for environments without globalThis (none in practice)
  return new Map<string, unknown>();
}

/**
 * Get or create a singleton backed by `globalThis.__DNDEV_SINGLETONS__`.
 *
 * Use this for singletons that must be shared across packages or survive
 * bundler chunk splits (Vite pre-bundling, esbuild code-splitting, HMR).
 *
 * Module-level `let` singletons break when a bundler evaluates the same
 * module in two separate chunks - each gets its own `let`. `globalThis`
 * is process-wide and survives all of that.
 *
 * **When to use:**
 * - Registries shared between consumer code and framework internals
 *   (e.g. FieldRegistry, providers, auth instance)
 * - Any singleton where `registerX()` happens in one package and
 *   `getX()` happens in another
 *
 * **When NOT to use:**
 * - Server-only singletons (functions/, tooling/, mcp-server/) - no chunk splits
 * - File-local caches that are only read in the same file
 *
 * @param key - Unique key for this singleton (e.g. 'field-registry')
 * @param factory - Factory function called once to create the instance
 * @returns The singleton instance (existing or newly created)
 *
 * @example
 * ```typescript
 * // In FieldRegistry.ts
 * import { getGlobalSingleton } from '@donotdev/core';
 *
 * export function getFieldRegistry(): FieldRegistry {
 *   return getGlobalSingleton('field-registry', () => new FieldRegistry());
 * }
 *
 * // In providers.ts
 * let _providers = getGlobalSingleton('providers', () => ({ current: null }));
 * ```
 */
export function getGlobalSingleton<T>(key: string, factory: () => T): T {
  const registry = getSingletonRegistry();
  if (!registry.has(key)) {
    registry.set(key, factory());
  }
  // why: heterogeneous registry keyed by string; the same key always holds the factory's T
  return registry.get(key) as T;
}

/**
 * Creates a singleton getter function for a class or factory function
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 * @param ClassOrFactory - Class constructor or factory function
 * @param args - Constructor arguments (if ClassOrFactory is a class)
 * @returns Function that returns the singleton instance
 */
export function createSingleton<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: `any[]` params so constructors/factories with concrete parameter types are assignable (parameter contravariance)
  ClassOrFactory: (new (...args: any[]) => T) | (() => T),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: `any[]` params so constructors/factories with concrete parameter types are assignable (parameter contravariance)
  ...args: any[]
): () => T {
  let instance: T | null = null;
  let isInitializing = false;

  return function getInstance(): T {
    if (instance !== null) {
      return instance;
    }

    if (isInitializing) {
      throw new Error(
        'Circular dependency detected in singleton initialization'
      );
    }

    isInitializing = true;

    try {
      if (typeof ClassOrFactory === 'function' && ClassOrFactory.prototype) {
        // It's a class constructor
        // why: TS cannot narrow a constructor|function union via a runtime `prototype` check
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- why: see the why: comment above
        instance = new (ClassOrFactory as new (...args: any[]) => T)(...args);
      } else {
        // It's a factory function
        instance = (ClassOrFactory as () => T)();
      }

      return instance;
    } finally {
      isInitializing = false;
    }
  };
}

/**
 * Creates a method proxy for a singleton getter
 * This allows direct method access without calling getInstance() first
 *
 * @param getInstance - Singleton getter function
 * @param methods - Array of method names to proxy
 * @returns Proxy object with direct method access
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function createMethodProxy<T extends object>(
  getInstance: () => T,
  methods: (keyof T)[]
): T {
  // why: Proxy target is an empty placeholder; every read is forwarded to the real instance
  return new Proxy({} as T, {
    get(target, prop) {
      // why: Proxy traps receive `string | symbol`; membership is checked against `methods` at runtime
      if (methods.includes(prop as keyof T)) {
        const instance = getInstance();
        const method = instance[prop as keyof T];

        if (typeof method === 'function') {
          return method.bind(instance);
        }

        return method;
      }

      // For non-method properties, return the property directly
      const instance = getInstance();
      return instance[prop as keyof T];
    },
  });
}
