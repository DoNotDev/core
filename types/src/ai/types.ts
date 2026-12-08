// packages/core/types/src/ai/types.ts

/**
 * @fileoverview AI Types
 * @description Type definitions for the AI feature: error codes and the app's `ai` config section.
 *
 * @version 0.1.0
 * @since 0.1.0
 * @author AMBROISE PARK Consulting
 */

import type { AIChatbotConfig } from './chatbotHost';
import type { AIModelPrices, AITierModels } from './constants';

/** AI error code type (derived from AI_ERROR_CODES constant) */
export type AIErrorCode =
  (typeof import('./constants').AI_ERROR_CODES)[keyof typeof import('./constants').AI_ERROR_CODES];

/**
 * AI section of the app's `appConfig` (`app.ts`). Data only, owned by the app:
 * model ids are configuration, not secrets and not framework constants.
 */
export interface AIAppConfig {
  /**
   * Model per tier, owned by the app (model ids are configuration, not secrets). Optional: a
   * bot-only app (scripted steps, no LLM call) declares none; every LLM route resolves its model
   * from it and fails loud without it (`resolveModelForTier`).
   */
  tiers?: AITierModels;
  /**
   * Price of each model the tiers map to (USD per 1M input and output tokens), for the cost of
   * the calls (`createChatGenerateFunction` fails at creation without a tier model's price).
   */
  prices?: AIModelPrices;
  /**
   * Jev (TypeSafe) judgement model the app's functions use, e.g. the chatbot's typed-text router
   * (`createChatRouteFunction`). Required by those functions (they fail loud without it).
   */
  jev?: { model: string };
  /**
   * The decision-tree bot ({@link AIChatbotConfig}): set it and the framework mounts the bot
   * (`@donotdev/ai` installed); remove it and the bot is gone. Read by the client.
   */
  chatbot?: AIChatbotConfig;
}
