// packages/core/types/src/index.ts

/**
 * @fileoverview Types package exports
 * @description Centralized type definitions for DoNotDev framework. Never imports
 * `@donotdev/components` or any UI package (these types ship in core's server entry);
 * mirror a shared type instead. Why: docs/architecture/INDEX.md, rule 5.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

export * from './ai';
export * from './auth';
export * from './billing';
export * from './common';
export * from './crud';
export * from './email';
export * from './errors';
export * from './security';
export * from './events';
export * from './firebase';
export * from './functions';
export * from './hooks';
export * from './i18n';
export * from './layout';
export * from './legal';
export * from './oauth';
export * from './partners';
export * from './providers';
export * from './storage';
export * from './stores';
export * from './ui';
export * from './utils';
