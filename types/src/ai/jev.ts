// packages/core/types/src/ai/jev.ts

/**
 * @fileoverview Jev (TypeSafe AI) contract types
 * @description Jev answers typed questions about a state: yes/no probability (`noul`),
 * one option out of several (`choice`) or a level on an ordered scale (`score`). It never
 * generates text. Many questions go in one request and are judged in parallel against the
 * same state. Docs: https://docs.typesafe.ai (fetched 2026-11-29).
 * The server client lives in `@donotdev/functions/shared` (`callJev`).
 *
 * @version 0.1.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

/** Jev endpoint, model and billing facts (docs.typesafe.ai/models, 2026-11-29). */
export const JEV = {
  PROVIDER: 'typesafe',
  ENDPOINT: 'https://api.typesafe.ai/v1/systemone',
  /** Alias of the latest model (jev-1.14.0 on 2026-11-29). */
  MODEL: 'jev-latest',
  /** USD per 1M input tokens. Output tokens are free. */
  INPUT_USD_PER_1M: 0.042,
  /** Default context per request (state + all questions), in tokens. */
  MAX_CONTEXT_TOKENS: 64_000,
  /** Context per request with the long-context header, in tokens. */
  LONG_CONTEXT_TOKENS: 262_000,
  /** Header raising the context limit (value `true`). */
  LONG_CONTEXT_HEADER: 'TypeSafe-Danger-Zone-Long-Context',
  /** Environment variable holding the API key (server only). */
  API_KEY_ENV: 'TYPESAFE_API_KEY',
} as const;

/** Yes/no question. Answer: probability of yes. */
export interface JevNoulQuestion {
  type: 'noul';
  instructions: string;
  /** What counts as yes and as no. */
  criteria?: { true: string; false: string };
}

/** One option out of several (max 255). Criteria: option id → description. */
export interface JevChoiceQuestion {
  type: 'choice';
  instructions: string;
  criteria: Readonly<Record<string, string>>;
}

/** Ordered scale, lowest first (2 to 10 levels). */
export interface JevScoreQuestion {
  type: 'score';
  instructions: string;
  criteria: readonly string[];
}

/** Any Jev question. */
export type JevQuestion =
  JevNoulQuestion | JevChoiceQuestion | JevScoreQuestion;

/** Request body of `POST /v1/systemone`. Question ids are yours, echoed in `answers`. */
export interface JevRequest {
  model: string;
  /** What the questions are about: free text or a JSON object. */
  state: string | Readonly<Record<string, unknown>>;
  questions: Readonly<Record<string, JevQuestion>>;
}

/** Answer to a noul question: probability of yes, 0 to 1. No confidence. */
export interface JevNoulAnswer {
  type: 'noul';
  noul: number;
}

/** Answer to a choice question. `probabilities`: option id → probability. */
export interface JevChoiceAnswer {
  type: 'choice';
  choice: string;
  confidence: number;
  probabilities: Readonly<Record<string, number>>;
}

/**
 * Answer to a score question. `score` is the probability-weighted mean of level indices
 * (0 = first criterion). `legend` and `probabilities` are keyed by level index as a string.
 */
export interface JevScoreAnswer {
  type: 'score';
  score: number;
  confidence: number;
  legend: Readonly<Record<string, string>>;
  probabilities: Readonly<Record<string, number>>;
}

/** Any Jev answer. */
export type JevAnswer = JevNoulAnswer | JevChoiceAnswer | JevScoreAnswer;

/** Response body of `POST /v1/systemone`. */
export interface JevResponse {
  model: string;
  answers: Readonly<Record<string, JevAnswer>>;
  usage: { input_tokens: number; output_tokens: number };
}
