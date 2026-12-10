// packages/core/types/src/ai/capability.ts

/**
 * @fileoverview AI capabilities contract (V2)
 * @description The wire contract of `@donotdev/ai` capabilities, shared by the server (one
 * endpoint per capability, `list`, `route`, the MCP wrapper and the OpenAPI mapping) and
 * every adapter (the headless chatbot store, agents). Field names follow MCP 2026-07-28 (Tool,
 * ToolAnnotations, resultType, elicitation, Tasks vocabulary) so one definition is an MCP tool and
 * an OpenAPI operation without a mapping layer. Rules live on the server: the browser never
 * evaluates a `When`, it only renders what `list` and the results return.
 * Design: docs/plans/2026-12-09-ai-capabilities-v2.html.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import type { ChatTurn } from './chat';

/** A fact's value: what the app resolves on the server from the caller (order count, status...). */
export type FactValue = string | number | boolean | null;

/**
 * The one condition of a capability, a welcome variant or typing, over the caller's facts.
 * Evaluated by the server only and fail-closed: a `When` naming an undeclared fact is refused at
 * definition, and a named fact that fails to resolve makes the whole condition false (`not`
 * cannot invert it). Permissions are facts: `can:<permission>` with `truthy`.
 */
export type When =
  | { fact: string; op: 'eq' | 'neq'; value: FactValue }
  | { fact: string; op: 'gt' | 'gte' | 'lt' | 'lte'; value: number }
  | { fact: string; op: 'in'; value: readonly FactValue[] }
  | { fact: string; op: 'truthy' | 'falsy' }
  | { all: readonly When[] }
  | { any: readonly When[] }
  | { not: When };

/** A JSON Schema (2020-12) document, as emitted for a capability's input and output. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/**
 * Who calls, whatever the channel: a signed-in session, a guest (`sub` null), or an agent acting
 * for a user (`act`, the RFC 8693 actor claim). No role and no permissions: what a caller may do
 * is answered by the app's `can()` (facts `can:<p>`), never by the framework's auth system. An
 * agent has exactly the rights of its user (`sub`).
 */
export interface CallerIdentity {
  sub: string | null;
  act?: { sub: string };
}

/** The caller with the facts the server resolved for this call (only resolved ones). */
export interface Caller extends CallerIdentity {
  facts: Readonly<Record<string, FactValue>>;
}

/**
 * A follow-up button: a capability the caller may run now (filtered by its `when` on the server),
 * with preset arguments and an optional title (default: the capability's title).
 */
export interface Action {
  name: string;
  arguments?: Readonly<Record<string, unknown>>;
  title?: string;
}

/**
 * MCP ToolAnnotations: hints, never a replacement for the server's checks. `readOnlyHint: false`
 * is what makes the chatbot show a summary with [Envoyer] and the server demand an idempotency key.
 */
export interface CapabilityAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/** The MCP defaults of {@link CapabilityAnnotations}: an unannotated capability is treated as a destructive write. */
export const MCP_DEFAULT_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

/** An MCP form elicitation: the server needs choices only it can list (the caller's orders...). */
export interface ElicitationRequest {
  method: 'elicitation/create';
  params: { mode: 'form'; message: string; requestedSchema: JsonSchema };
}

/** Status of an approval task (MCP Tasks / A2A vocabulary). Refused or expired = failed; withdrawn = cancelled. */
export type TaskStatus =
  | 'working'
  | 'input_required'
  | 'completed'
  | 'failed'
  | 'cancelled';

/**
 * MCP's standard `_meta` of a call or route result: `seq`, the server's number of the turn it
 * logged in the context (what a rating names). A replayed result carries the seq saved with it.
 */
export interface ResultMeta {
  _meta?: { seq: number };
}

/**
 * What a capability returns (MCP `resultType`): done (with follow-up actions), a business or
 * validation failure (`isError` + issues: the chatbot reopens the step at `path`), choices the
 * server must list (`input_required`: the client re-sends the same call with the answers), or an
 * approval task.
 */
export type CapabilityResult<O = unknown> = (
  | {
      resultType: 'complete';
      structuredContent: O;
      actions?: readonly Action[];
    }
  | {
      resultType: 'complete';
      isError: true;
      issues: readonly { path?: string; message: string }[];
    }
  | {
      resultType: 'input_required';
      inputRequests: Readonly<Record<string, ElicitationRequest>>;
    }
  | {
      resultType: 'task';
      task: { taskId: string; ttlMs: number; status: TaskStatus };
    }
) &
  ResultMeta;

/** One message of the conversation sent as model context. Never trusted: it decides nothing. */
export interface HistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Body of `POST ai/<capability>`. `contextId` comes from `list` and is checked against the caller:
 * the call is a turn of that chat conversation (logged, numbered in `_meta.seq`). Without it the
 * call is made outside a conversation (the capability screens): signed-in callers only, no turn.
 * `history` is model context only, capped (`AI_LIMITS`). The idempotency key of a writing
 * capability travels in the `Idempotency-Key` header, else in the body field `idempotencyKey`
 * (providers that cannot send headers); MCP: `_meta.idempotencyKey`.
 */
export interface CapabilityCall {
  contextId?: string;
  language: string;
  arguments: Readonly<Record<string, unknown>>;
  history?: readonly HistoryItem[];
  /**
   * The title of the button the visitor pressed (chat): the turn's words when no field of the
   * capability takes the message or the label, so the audit and a rebuilt conversation show it.
   */
  label?: string;
}

/** What the client fills without asking. Fact fills are server-only and never listed here. */
export type ClientFill = 'message' | 'label' | 'history' | 'page' | 'appVersion';

/**
 * A capability as `list` shows it to this caller now: texts in the request language, the input
 * schema the store steps through, the output schema a screen renders (asked for; server
 * capabilities; the same localized schemas `describe` publishes), the fields the client fills itself, and whether
 * it is a browser action (shown as a button only, never called on the server).
 */
export interface CapabilityCard {
  name: string;
  title: string;
  description?: string;
  inputSchema: JsonSchema;
  /**
   * The result's `structuredContent` schema, localized: only when the list asked for it
   * (`ListRequest.outputSchemas`), never for a browser capability.
   */
  outputSchema?: JsonSchema;
  annotations: Required<CapabilityAnnotations>;
  fill: Readonly<Record<string, ClientFill>>;
  browser?: true;
  doneText?: string;
}

/**
 * Body of `POST ai/list`: the context to resume (null: a new one is issued). `outputSchemas`: the
 * cards carry their output schema (the capability screens render it; the chat never asks).
 */
export interface ListRequest {
  contextId: string | null;
  language: string;
  outputSchemas?: boolean;
  /**
   * « New »: a new context (`contextId` is ignored) that is the visitor's conversation from now
   * on, as if they acted in it: continued on a reload and on their other devices, welcome alone
   * or not.
   */
  restart?: boolean;
  /**
   * The store holds no copy of the conversation: a signed-in caller gets the one to continue
   * (`contextId` when they acted in it, else their latest one they acted in, else the context
   * issued) with its stored turns (`ListResult.turns`). Ignored for a guest (their copy is the
   * browser's).
   */
  resume?: boolean;
}

/** What this caller may use now, decided on the server: the store re-fetches it after every call and user change. */
export interface ListResult {
  contextId: string;
  capabilities: readonly CapabilityCard[];
  welcome: { text: string; actions: readonly Action[] };
  typing: boolean;
  /** Typing is closed because this conversation reached its typed-message cap (`sessionCap`). */
  limit?: typeof AI_ERROR.SESSION_CAP;
  settings: {
    invalidAnswerLimit: number;
    textMax: number;
    historyItemsMax: number;
    historyTextMax: number;
    /** The app's named formats (name → pattern): the store checks them while typing, the server on every call. */
    formats: Readonly<Record<string, string>>;
  };
  /**
   * Answering `resume` for a signed-in caller: the stored turns of the conversation `contextId`
   * continues, oldest first, the last `AI_LIMITS.CONVERSATION_RESUME_MAX` (empty: nothing said
   * in it yet). Absent otherwise.
   */
  turns?: readonly ChatTurn[];
}

/** Body of `POST ai/route`: free text the router maps to a capability or an outcome. */
export interface RouteRequest {
  contextId: string;
  language: string;
  text: string;
}

/** Router answers other than a capability, each a fixed reply. */
export type RouterOutcome =
  | 'clarify'
  | 'offtopic'
  | 'abuse'
  | 'blocked'
  | 'unavailable';

/**
 * Result of `ai/route`. A routed capability is never run by the router: the store decides
 * (button, call or steps). `limit`: this message reached the conversation's typed-message cap
 * (`sessionCap`), typing closes for it.
 */
export type RouteResult = (
  | { outcome: 'capability'; name: string; confidence: number }
  | {
      outcome: RouterOutcome;
      text: string;
      actions: readonly Action[];
      typing: boolean;
    }
) &
  ResultMeta & { limit?: typeof AI_ERROR.SESSION_CAP };

/**
 * Idempotency codes of a `{ error, code }` body, more precise than the `ERROR_CODES` code they
 * travel with (`DoNotDevError` `details.reason`): every write through a server function that takes
 * a key (writing capabilities, CRUD create / update, ...) answers them; `ai/route` answers the
 * session cap. Other errors use
 * `ERROR_CODES`; a refused capability (`permission-denied`) never names the fact that failed.
 */
export const AI_ERROR = {
  /** 400: a writing capability called without a key. */
  KEY_MISSING: 'idempotency-key-missing',
  /** 400: a key that is not 1-255 visible ASCII characters. */
  KEY_INVALID: 'idempotency-key-invalid',
  /** 422: the key was first used with another input. */
  KEY_REUSED: 'idempotency-key-reused',
  /** 409: the first request with this key is still running. */
  IN_PROGRESS: 'idempotency-in-progress',
  /**
   * 429 of `ai/route`: the conversation reached its typed-message cap (`sessionCap`); also the
   * `limit` of a list or route result that closes typing for it.
   */
  SESSION_CAP: 'session-cap-reached',
} as const;

/** Framework limits of the capability endpoints and the chatbot store; the server enforces each. */
export const AI_LIMITS = {
  /** Longest text a visitor types (message, typed step answer). */
  TEXT_MAX: 300,
  /** Most history items per call (the store keeps the last ones). */
  HISTORY_ITEMS_MAX: 20,
  /** Longest history item text. */
  HISTORY_TEXT_MAX: 2000,
  /** Longest idempotency key (Stripe's limit). */
  KEY_MAX: 255,
  /** Shortest life of an idempotency key: 24 h, longer when the capability's approval expiry is. */
  IDEMPOTENCY_TTL_MS: 86_400_000,
  /** A guest context expires after 30 idle minutes. */
  GUEST_CONTEXT_IDLE_MS: 1_800_000,
  /** Invalid answers (counted with router misses) before the bot offers contact. */
  INVALID_ANSWER_LIMIT: 3,
  /** Longest text of a report (contact form, problem, bug) and of a report reply. */
  REPORT_TEXT_MAX: 4_000,
  /** Longest page path a bug report carries. */
  PAGE_MAX: 300,
  /** Longest line of a welcome text, in every language (W9: one line, then the buttons). */
  WELCOME_TEXT_MAX: 100,
  /** Most turns `ai/list` returns to continue a signed-in visitor's conversation (its latest ones). */
  CONVERSATION_RESUME_MAX: 50,
} as const;

/** What a report is about: the built-ins `contact` (form), `problem`, `bug` write one each. */
export const AI_REPORT_KINDS = ['contact', 'problem', 'bug'] as const;

/** A report kind ({@link AI_REPORT_KINDS}). */
export type AIReportKind = (typeof AI_REPORT_KINDS)[number];

/**
 * Who writes a faq entry: the editor (admins, by hand) or the site crawl (`faqSync`, replacing only
 * its own rows). The app's entries are not stored: `faq({ entries })` reads them live.
 */
export const AI_FAQ_FEEDERS = ['editor', 'crawl'] as const;

/** A faq entry's writer ({@link AI_FAQ_FEEDERS}). */
export type AIFaqFeeder = (typeof AI_FAQ_FEEDERS)[number];

/** Bounds of the faq entries (the table's CHECK constraints and the `faqSync` checks). */
export const AI_FAQ = {
  /** Most entries one caller reads in one language: Jev matches a typed question against all of them in one call. */
  ENTRIES_MAX: 100,
  KEY_MAX: 120,
  QUESTION_MAX: 500,
  ANSWER_MAX: 4_000,
  /** Longest source (the crawled page URL). */
  SOURCE_MAX: 2_000,
  /** Most pages one crawl reads (the sitemap's first ones). */
  PAGES_MAX: 200,
  /** Time one sitemap or page fetch may take, in ms. */
  FETCH_TIMEOUT_MS: 10_000,
} as const;

/** One rate limit (same shape as the framework's `RateLimitConfig`). */
interface AIRateLimit {
  readonly maxAttempts: number;
  readonly windowMs: number;
  readonly blockDurationMs: number;
}

/**
 * The `ai` function and its router: function name, Jev confidence floor, rate limits and the
 * abuse / gibberish counters (each on the adapter's rate limiter, keyed per caller).
 * Apps override the limits per capability (`AIDefinition.rateLimits`).
 */
export const AI_ROUTE = {
  /** The one deployed function; capabilities are its paths (`ai/<name>`). */
  FUNCTION: 'ai',
  /** Below this Jev confidence the router answers `clarify`. */
  MIN_CONFIDENCE: 0.5,
  /** `ai/route` per signed-in account: 10 a minute, then a minute's wait (a human types no faster). */
  RATE_LIMIT: { maxAttempts: 10, windowMs: 60_000, blockDurationMs: 60_000 },
  /** `ai/route` per guest IP: 10 a day, then a day's wait. */
  GUEST_RATE_LIMIT: {
    maxAttempts: 10,
    windowMs: 86_400_000,
    blockDurationMs: 86_400_000,
  },
  /** A capability with no Jev and no model call (texts, faq by button, browser stats): 60 a minute, user and guest. */
  CHEAP_RATE_LIMIT: { maxAttempts: 60, windowMs: 60_000, blockDurationMs: 60_000 },
  /** Abuse answers tolerated (2 in 30 days); the 3rd blocks the caller for 30 days. */
  ABUSE_BLOCK: {
    maxAttempts: 2,
    windowMs: 2_592_000_000,
    blockDurationMs: 2_592_000_000,
  },
  /** Rate-limiter operation of the abuse counter. */
  ABUSE_KEY: 'ai-abuse',
  /** Gibberish answers tolerated (4 in 24 h); the 5th blocks the caller for 24 h. */
  GIBBERISH_BLOCK: {
    maxAttempts: 4,
    windowMs: 86_400_000,
    blockDurationMs: 86_400_000,
  },
  /** Rate-limiter operation of the gibberish counter. */
  GIBBERISH_KEY: 'ai-gibberish',
} as const satisfies Record<string, string | number | AIRateLimit>;

/**
 * Storage of the AI capabilities (tables, view, SQL functions), shared by the entities that create
 * them (`@donotdev/ai/entities`) and the adapter's stores that use them. Tables are written by the
 * server only, except `ai_bots` (the editor's draft and publish), the editor's faq entries and the
 * turns' owner read.
 */
export const AI_STORAGE = {
  /** Conversation contexts (id = the context id a client echoes). */
  CONTEXTS: 'ai_contexts',
  /** The log: calls, routes, ratings, browser-action presses. */
  TURNS: 'ai_turns',
  /** View: one row per context (server-only, like the turns). */
  CONVERSATIONS: 'ai_conversations',
  /** Approval tasks (id = the task id). */
  TASKS: 'ai_tasks',
  /** Per-bot settings: the editor's draft and the published ones. */
  BOTS: 'ai_bots',
  /** SQL: resume, adopt or issue a context. */
  CONTEXT_OPEN: 'ai_context_open',
  /** SQL: whether a context is the caller's and alive (touches it). */
  CONTEXT_CHECK: 'ai_context_check',
  /** SQL: append a turn with the context's next `seq`. */
  TURN_APPEND: 'ai_turn_append',
  /** SQL: the turn log of a period, counted (the `stats` built-in). */
  TURN_STATS: 'ai_turn_stats',
  /** Faq entries (editor, crawl), each row with its `permission` (null: everyone). */
  FAQ: 'ai_faq_entries',
  /** SQL: the entries of a language whose permission the caller holds. */
  FAQ_READ: 'ai_faq_read',
  /** SQL: replace one feeder's entries (atomic diff by hash). */
  FAQ_SYNC: 'ai_faq_sync',
  /** Reports (contact form, problem, bug) and their replies. */
  REPORTS: 'ai_reports',
} as const;

/**
 * Default permission levels, always declared: a guest needs no permission, `signed-in` and
 * `admin` are the defaults an app's `can()` answers. An app with more kinds of users declares
 * its own permissions and answers them in its `can()`.
 */
export const AI_DEFAULT_PERMISSIONS = {
  SIGNED_IN: 'signed-in',
  ADMIN: 'admin',
} as const;

