// packages/core/types/src/ai/constants.ts

/**
 * @fileoverview AI Constants
 * @description Error codes and tier ids for the AI feature. Model ids are app configuration, never shipped here.
 *
 * @version 0.1.0
 * @since 0.1.0
 * @author AMBROISE PARK Consulting
 */

/** AI error codes */
export const AI_ERROR_CODES = {
  UNKNOWN: 'unknown',
  UNAUTHENTICATED: 'unauthenticated',
  INVALID_API_KEY: 'invalid_api_key',
  RATE_LIMIT_EXCEEDED: 'rate_limit_exceeded',
  PROVIDER_ERROR: 'provider_error',
  TOKEN_LIMIT_EXCEEDED: 'token_limit_exceeded',
  STREAM_INTERRUPTED: 'stream_interrupted',
} as const;

/**
 * AI model tier ids. The framework ships no model id: an app maps each tier to
 * a model in its own tier map (`AITierModels`, see `resolveModelForTier`).
 */
export const AI_TIERS = {
  FAST: { id: 'fast' },
  STANDARD: { id: 'standard' },
  PREMIUM: { id: 'premium' },
} as const;

/** AI tier identifier derived from AI_TIERS constant. */
export type AITierId = (typeof AI_TIERS)[keyof typeof AI_TIERS]['id'];

/**
 * App-owned map from tier to model id, passed to `resolveModelForTier`.
 * Model ids are app configuration, not secrets and not framework constants.
 * @example
 * // in app.ts: appConfig.ai.tiers
 * const tiers = { fast: 'my-fast-model' } as const satisfies AITierModels;
 */
export type AITierModels = Readonly<Partial<Record<AITierId, string>>>;

/** A model's price, in USD per 1M tokens. */
export interface AIModelPrice {
  inputUsdPer1M: number;
  outputUsdPer1M: number;
}

/**
 * App-owned prices per model id (`AIAppConfig.prices`): what a call's cost is computed with
 * (e.g. the chatbot's `generate` replies). A function that needs a model's price fails loud
 * without it.
 */
export type AIModelPrices = Readonly<Record<string, AIModelPrice>>;
