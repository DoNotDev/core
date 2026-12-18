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
export interface CapabilityCaller extends CallerIdentity {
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
 * A button of every card of a table (the entity verbs' `card.actions`): an {@link Action} whose
 * `fields` give arguments from the card's row (`{ purchase: 'id' }`: argument `purchase` = the
 * row's `id`), over its fixed `arguments`. The chat builds each card's action from its item; a
 * card whose row lacks one of the fields has no such button.
 */
export interface CardAction extends Action {
  fields: Readonly<Record<string, string>>;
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

/** Statuses of an approval task (MCP Tasks / A2A vocabulary). Refused or expired = failed; withdrawn = cancelled. */
export const AI_TASK_STATUSES = ['working', 'input_required', 'completed', 'failed', 'cancelled'] as const;

/** Status of an approval task ({@link AI_TASK_STATUSES}). */
export type TaskStatus = (typeof AI_TASK_STATUSES)[number];

/**
 * The admin's test mode of the bot's own endpoints (`list`, `route`, a capability call; never
 * MCP, never an agent): `persona` (an `AIDefinition.personas` id) stands for the caller's facts
 * in every `when` and fact fill, the identity staying the tester's; `draft` serves the editor's
 * draft settings instead of the published ones. Refused (403) unless the caller passes the app's
 * `testers` condition. In test, a writing capability never runs (no task, no mail, no idempotency
 * record): it answers what it would have done. Test turns are logged flagged, out of the stats,
 * the unanswered texts and the inbox.
 */
export interface AITestMode {
  persona?: string;
  draft: boolean;
}

/** Where a test turn's `when` and texts came from, and what it did (`_meta.debug`, test mode only). */
export interface AITestDebug {
  /** The persona whose facts stood for the caller's; null: the tester's own facts. */
  persona: string | null;
  /** The settings the turn was served with. */
  settings: 'draft' | 'published';
  /**
   * Each capability's gate for these facts: its `when` as a formula (null: everyone), whether
   * the settings turn it off, and whether it may be used now.
   */
  capabilities: readonly { name: string; when: string | null; disabled: boolean; allowed: boolean }[];
  /** The text keys the turn rendered, in first-use order. */
  texts: readonly string[];
  /** `list`: the id of the welcome variant served. */
  welcome?: string;
  /**
   * `route`: the candidates offered to Jev (capabilities, then the internal criteria) and its
   * pick (null: Jev and the fallback failed, or the router answered before asking).
   */
  route?: {
    candidates: readonly string[];
    pick: { target: string; confidence: number } | null;
  };
  /**
   * A call: the capability, its validated input, what it returned (null when it did not run) and
   * whether it was blocked (a write never runs in test).
   */
  call?: { name: string; input: unknown; output: unknown; blocked: boolean };
}

/**
 * MCP's standard `_meta` of a call or route result: `seq`, the server's number of the turn it
 * logged in the context (what a rating names). A replayed result carries the seq saved with it.
 * `debug`: what the turn did, in test mode only ({@link AITestDebug}).
 */
export interface ResultMeta {
  _meta?: { seq: number; debug?: AITestDebug };
}

/**
 * One problem of a refused call (`isError`): the input field it is about (`path`, dotted; absent:
 * the call as a whole) and a caller-safe message, rendered in the request language.
 */
export interface CapabilityIssue {
  path?: string;
  message: string;
}

/**
 * What a capability returns (MCP `resultType`): done (with follow-up actions), a business or
 * validation failure (`isError` + issues: the chatbot reopens the step at `path`), choices the
 * server must list (`input_required`: the client re-sends the same call with the answers), the
 * files to upload first (`upload_required`, {@link AI_FILES_EXTENSION}), or an approval task.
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
      issues: readonly CapabilityIssue[];
    }
  | {
      resultType: 'input_required';
      inputRequests: Readonly<Record<string, ElicitationRequest>>;
    }
  | {
      resultType: 'upload_required';
      uploads: readonly AIUploadTarget[];
      requestState: string;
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
  /** The admin's test mode ({@link AITestMode}); refused unless the caller is a tester. */
  test?: AITestMode;
  /** The `requestState` of the `upload_required` this call follows, once its files are uploaded. */
  requestState?: string;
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
  /** Its questions are asked together, on one form in the chat, rather than one step at a time. */
  form?: true;
  doneText?: string;
}

/**
 * The MCP files extension (revision 2026-07-28, `io.modelcontextprotocol/files`): a capability's
 * file argument is an object carrying {@link AI_FILE_MARKER}, the call sends the file's metadata
 * ({@link AIFileRef}), the server answers `upload_required` with where to put the bytes, the
 * caller puts them there and sends the same call again with the result's `requestState`. One
 * protocol for every channel: the chat's store, an API client, an MCP agent.
 */
export const AI_FILES_EXTENSION = 'io.modelcontextprotocol/files';

/** The schema marker of a file argument (`{ accept, maxSize }`: {@link AIFileRule}). */
export const AI_FILE_MARKER = 'x-mcp-file';

/** What a file argument takes: its MIME types and the largest file, in bytes. */
export interface AIFileRule {
  accept: readonly string[];
  maxSize: number;
}

/**
 * A file as a call sends it (never its bytes): the caller's `id` (unique in the call), its name,
 * type, size and optionally its SHA-256 (base64url, no padding), which the server checks.
 */
export interface AIFileRef {
  id: string;
  name?: string;
  mimeType: string;
  size: number;
  digest?: { algorithm: 'sha-256'; value: string };
}

/** A file field of an input JSON Schema: its rule and how many files it takes (1: one file). */
export interface AIFileField {
  rule: AIFileRule;
  /** Most files: 1 for a file, the array's `maxItems` for a list of files. */
  max: number;
  multiple: boolean;
}

function fileRuleOf(schema: unknown): AIFileRule | null {
  if (typeof schema !== 'object' || schema === null) return null;
  const marker = (schema as Record<string, unknown>)[AI_FILE_MARKER];
  if (typeof marker !== 'object' || marker === null) return null;
  const { accept, maxSize } = marker as Record<string, unknown>;
  return Array.isArray(accept) && accept.every((a) => typeof a === 'string') && typeof maxSize === 'number'
    ? { accept, maxSize }
    : null;
}

/**
 * Whether a property of an input JSON Schema is a file argument ({@link AI_FILE_MARKER} on the
 * file object, or on the `items` of an array of them), and its rule. Read by the server (which
 * fields need an upload) and by the chat's store (a `files` step).
 *
 * @param property - One property of the input schema
 * @returns The field, or null when it takes no file
 */
export function aiFileField(property: unknown): AIFileField | null {
  const one = fileRuleOf(property);
  if (one) return { rule: one, max: 1, multiple: false };
  if (typeof property !== 'object' || property === null) return null;
  const { type, items, maxItems } = property as Record<string, unknown>;
  const rule = type === 'array' ? fileRuleOf(items) : null;
  return rule ? { rule, max: typeof maxItems === 'number' ? Math.min(maxItems, AI_LIMITS.FILES_MAX) : AI_LIMITS.FILES_MAX, multiple: true } : null;
}

/**
 * The schema marker of a question, or of one of its options, that depends on earlier answers
 * (`{ field: [values] }`, {@link AIAskWhen}): the chat asks (or offers) it only when each named
 * field's answer is one of the values. The server's own check never relies on it.
 */
export const AI_WHEN_MARKER = 'x-when';

/**
 * The schema marker of an optional question some earlier answers make required (same shape as
 * {@link AI_WHEN_MARKER}): the chat takes no empty answer to it while they hold. The server's own
 * check never relies on it.
 */
export const AI_REQUIRED_WHEN_MARKER = 'x-required-when';

/**
 * The schema marker of a question's links (`{ title, url }[]`, each with its own
 * {@link AI_WHEN_MARKER}): what may answer the visitor already (a parcel's tracking). The chat's form
 * shows them under the question; they ask nothing and hold nothing back.
 */
export const AI_LINKS_MARKER = 'x-links';

/** The answers a question or an option needs: each field's answer is one of its values. */
export type AIAskWhen = Readonly<Record<string, readonly unknown[]>>;

/** Where one file's bytes go (`upload_required`): PUT to `url` with `headers`, without cookies. */
export interface AIUploadTarget {
  fileId: string;
  url: string;
  headers: Readonly<Record<string, string>>;
  credentials: 'omit';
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
   * browser's) and in test mode (a test conversation never becomes the tester's own).
   */
  resume?: boolean;
  /**
   * The admin's test mode ({@link AITestMode}); refused unless the caller is a tester. « New »
   * (`restart`) then marks nothing acted.
   */
  test?: AITestMode;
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
  /** `debug`: what the list served and why, in test mode only ({@link AITestDebug}). */
  _meta?: { debug: AITestDebug };
}

/** Body of `POST ai/route`: free text the router maps to a capability or an outcome. */
export interface RouteRequest {
  contextId: string;
  language: string;
  text: string;
  /**
   * The admin's test mode ({@link AITestMode}); refused unless the caller is a tester. The abuse
   * and gibberish counters are neither read nor counted in test.
   */
  test?: AITestMode;
}

/**
 * Router answers other than a capability, each a fixed reply: `offtopic` (readable but none of
 * the capabilities, or the router is not sure enough: the catch-all), `gibberish` (unreadable,
 * counted toward a block), `abuse`, `blocked` (the conversation is closed to typing),
 * `unavailable` (the router could not answer). The admin's inbox filters and counts typed texts
 * by them.
 */
export const AI_ROUTER_OUTCOMES = ['offtopic', 'gibberish', 'abuse', 'blocked', 'unavailable'] as const;

/** A router answer other than a capability ({@link AI_ROUTER_OUTCOMES}). */
export type RouterOutcome = (typeof AI_ROUTER_OUTCOMES)[number];

/**
 * Result of `ai/route`. A routed capability is never run by the router: the store decides
 * (button, call or steps), starting it with `arguments` exactly like a button's {@link Action}
 * (an entity verb: `{ table }`). `limit`: this message reached the conversation's typed-message
 * cap (`sessionCap`), typing closes for it.
 */
export type RouteResult = (
  | {
      outcome: 'capability';
      name: string;
      /** Preset arguments, as a button's (`{ table }` for an entity verb); absent: none. */
      arguments?: Readonly<Record<string, unknown>>;
      confidence: number;
    }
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
  /**
   * 400: a call's `requestState` is not one this server gave this caller for this call and its
   * files, or it expired (`AI_LIMITS.UPLOAD_TTL_MS`). MCP: JSON-RPC `-32602`.
   */
  REQUEST_STATE: 'request-state-invalid',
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
  /**
   * Recommended longest line of a welcome text, in every language (W9: one line, then the
   * buttons). Longer lines are warned by `defineAI`, never refused.
   */
  WELCOME_TEXT_MAX: 100,
  /** Most turns `ai/list` returns to continue a signed-in visitor's conversation (its latest ones). */
  CONVERSATION_RESUME_MAX: 50,
  /** Longest note of a publish of the bot settings (`botSettingsPublish`: "what changed?"). */
  VERSION_NOTE_MAX: 500,
  /** Published versions kept per bot (`ai_bot_publish` deletes older ones in the same transaction). */
  BOT_VERSIONS_KEPT: 50,
  /**
   * Most cards one chat message shows (the widget's `CHAT_CARDS_MAX`), so the most a result's
   * `cards.shown` may ask (`ChatContent`). A result may hold more items: API and MCP clients get
   * them all.
   */
  CARDS_MAX: 10,
  /**
   * The entity verb `search`: most rows its text rank reads after the choice-field filter (the
   * rest of a larger table is never read), so its cost does not grow with the table.
   */
  SEARCH_READ_MAX: 500,
  /** The entity verb `search`: most rows Jev scores (the text rank's best ones when more remain). */
  SEARCH_SCORED_MAX: 50,
  /** Most files in one call (the MCP files extension's limit). */
  FILES_MAX: 10,
  /**
   * How long an `upload_required`'s `requestState` and upload URLs hold: the life of a storage
   * signed upload URL (Supabase: two hours).
   */
  UPLOAD_TTL_MS: 2 * 60 * 60 * 1000,
  /** Longest `requestState` a call sends back (MCP files extension: under 32,000 characters). */
  REQUEST_STATE_MAX: 32_000,
} as const;

/**
 * Where a capability is offered (`offeredOn`; who may use it there is its `when`):
 *   - `chat`: the text a visitor types, through the router;
 *   - `button`: pressed in the chat window (a welcome, a reply, a card, the window's own controls);
 *   - `api`: published to HTTP clients (`describe`, OpenAPI);
 *   - `mcp`: an agent, through MCP or with an `act` token over HTTP, and the public summary of the
 *     site's llms.txt.
 */
export const AI_PLACES = ['chat', 'button', 'api', 'mcp'] as const;

/** A place a capability is offered on ({@link AI_PLACES}). */
export type AIPlace = (typeof AI_PLACES)[number];

/**
 * The verbs of the entity capabilities (`entityCapabilities`): each one capability taking the
 * table as a parameter. `browse` pages rows, `search` narrows then ranks them against a typed
 * text, `get` reads one row, `update` edits one (API and MCP only, `get` too).
 */
export const AI_ENTITY_VERBS = ['browse', 'search', 'get', 'update'] as const;

/** An entity verb ({@link AI_ENTITY_VERBS}). */
export type AIEntityVerb = (typeof AI_ENTITY_VERBS)[number];

/** What a report is about: the built-ins `contact` (form), `problem`, `bug` write one each. */
export const AI_REPORT_KINDS = ['contact', 'problem', 'bug'] as const;

/** A report kind ({@link AI_REPORT_KINDS}). */
export type AIReportKind = (typeof AI_REPORT_KINDS)[number];

/**
 * The photos a signed-in visitor attaches to a `problem` report (its `photos` option): JPEG, PNG
 * or WebP (an iPhone's HEIC is turned into JPEG by the picker when HEIC is not accepted), at most
 * `maxSize` bytes each, `maxFiles` per report. Stored in the private bucket under
 * `ai_reports/<account>/`, read by admins through signed URLs. One rule, read by the `problem`
 * input and the `ai_reports` entity's `photos` field (the bucket's limits).
 */
export const AI_PROBLEM_PHOTOS = {
  accept: ['image/jpeg', 'image/png', 'image/webp'],
  maxSize: 10 * 1024 * 1024,
  maxFiles: 3,
} as const;

/**
 * Who writes a faq entry: the editor (admins, by hand) or the site crawl (the admin function's `faqSync`,
 * replacing only its own rows). The app's entries are not stored: `faq({ entries })` reads them live.
 */
export const AI_FAQ_FEEDERS = ['editor', 'crawl'] as const;

/** A faq entry's writer ({@link AI_FAQ_FEEDERS}). */
export type AIFaqFeeder = (typeof AI_FAQ_FEEDERS)[number];

/**
 * The `faq` built-in's name: a button to an entry is `{ name: FAQ_CAPABILITY, arguments: { entry } }`.
 * The server's built-in and the admin console read this one constant.
 */
export const FAQ_CAPABILITY = 'faq';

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
  /** Below this Jev confidence the router answers `offtopic`. */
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
 * them (`@donotdev/ai/entities`) and the adapter's stores that use them. The SQL functions are the
 * server's (service role). The app's admins read and edit some rows through the generated CRUD, by
 * each entity's `access` (the bot's settings, faq entries, report status; turns, versions, tasks
 * and the conversations view read only).
 */
export const AI_STORAGE = {
  /** Conversation contexts (id = the context id a client echoes). */
  CONTEXTS: 'ai_contexts',
  /** The log: calls, routes, ratings, browser-action presses. */
  TURNS: 'ai_turns',
  /** View: one row per context (`security_invoker`: read as the turns are, by the admin). */
  CONVERSATIONS: 'ai_conversations',
  /** Approval tasks (id = the task id). */
  TASKS: 'ai_tasks',
  /** Per-bot settings: the admin's draft (its CRUD) and the published ones. */
  BOTS: 'ai_bots',
  /** Every publish of a bot's settings (settings, note, author, date), the last ones kept. */
  BOT_VERSIONS: 'ai_bot_versions',
  /** SQL: publish settings and record the version, in one transaction (keeps the last ones). */
  BOT_PUBLISH: 'ai_bot_publish',
  /** SQL: resume, adopt or issue a context. */
  CONTEXT_OPEN: 'ai_context_open',
  /** SQL: whether a context is the caller's and alive (touches it). */
  CONTEXT_CHECK: 'ai_context_check',
  /** SQL: append a turn with the context's next `seq`. */
  TURN_APPEND: 'ai_turn_append',
  /** SQL: the turn log of a period, counted (the admin function's `stats`). */
  TURN_STATS: 'ai_turn_stats',
  /** SQL: the typed texts the router answered off-topic of a period, grouped. */
  TURN_UNANSWERED: 'ai_turn_unanswered',
  /** SQL: flag one unanswered question's turns handled (`unansweredHandled`), returning how many. */
  TURN_UNANSWERED_HANDLED: 'ai_turn_unanswered_handled',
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

