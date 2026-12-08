// packages/core/types/src/ai/chatbotHost.ts

/**
 * @fileoverview Chatbot host contract, releases, stored turns, config and API
 * @description The bot owns its document, storage, admin and window; the host app declares one
 * contract (`ChatHostContract`: facts, live values, actions, lookups, cards; in
 * `appConfig.ai.chatbot.contract`) and implements it in one registered hook. At publish the
 * editor cuts one release per used audience x language (`ChatRelease`): a visitor receives
 * only the part of the tree their audience can reach (row-level security on the release
 * rows). `ChatbotAPI` is the bot's SSOT API (`useChatbot`, degraded:
 * `DEGRADED_CHATBOT_API`). Storage is the bot's CRUD entities (`@donotdev/ai/entities`): no
 * storage interface lives here. Plain data and types only.
 *
 * @version 0.2.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import type { FeatureStatus, PageAuth } from '../common';
import { CHAT_CARDS_MAX } from './chatbot';
import type {
  ChatAudience,
  ChatChannel,
  ChatCost,
  ChatFactValue,
  ChatMessage,
  ChatNode,
  ChatOutput,
  ChatOutputText,
  ChatRating,
  ChatRouting,
  ChatText,
  ChatTree,
  ChatTurnRecord,
  ChatVisibleChoice,
} from './chatbot';

// =============================================================================
// Host contract
// =============================================================================

/** Value type of a declared fact: picks the comparisons the editor offers. */
export type ChatFactType = 'boolean' | 'number' | 'string';

/** A fact the host supplies (`cartCount`, `page`). */
export interface ChatContractFact {
  name: string;
  type: ChatFactType;
  /** i18n key (`ns:key`) of the label the editor shows; absent: the name. */
  label?: string;
  /**
   * The visitor's status (e.g. a pro application: none, pending, approved, suspended): a change of
   * its value is a user change, like a sign-in or an audience change (the bot is busy for
   * `userChangeDelayMs`, then the conversation continues with the tree's welcome).
   */
  userStatus?: boolean;
}

/** A named part of the contract: live value, lookup or card kind. */
export interface ChatContractName {
  name: string;
  /** i18n key (`ns:key`) of the label the editor shows; absent: the name. */
  label?: string;
}

/** An action of the contract. */
export interface ChatContractAction extends ChatContractName {
  /**
   * The action hands the visitor to a person (an e-mail, a support form). Only the engine's
   * hand-over step runs it (`CHAT_CONTACT_NODE`, `@contact`), on a press of a hand-over button
   * (the out-of-scope reply, the reserved `contact` intent, a blocked visitor, a missing step, a
   * tree reply to `@contact`); a tree step running it is refused (`handoffNode`). The admin
   * statistics count a conversation ending on it as a hand-off. A tree that takes typed text
   * needs one (`noHandoff`).
   */
  handoff?: boolean;
}

/** A lookup of the contract (`resolve` nodes). */
export interface ChatContractLookup extends ChatContractName {
  /**
   * Keys (the bot's namespace) of the texts the lookup's results show, e.g.
   * `['advise.resultBrand', 'advise.resultProducts']`. Plural forms belong to their key
   * (`advise.resultProducts_one`, `_other`, `_ordinal_few`…). At publish a release keeps them
   * only where a step running the lookup is reachable; a text no step uses and no lookup declares
   * is not shipped and blocks publishing (`unreferencedText`).
   */
  texts?: readonly string[];
}

/**
 * An item source of the proposals function (`propose` steps): its server side is the app's
 * `ChatProposeSource` registered under `name` in `createChatProposeFunction`; here, the card
 * renderers its results show with (contract `cards` kinds).
 */
export interface ChatContractSource extends ChatContractName {
  /** Card kind each proposed item renders with. */
  card: string;
  /** Card kind the best group renders with (e.g. the brand); absent: no group card. */
  groupCard?: string;
}

/**
 * What the host app implements for a bot, declared once in `appConfig.ai.chatbot.contract` and
 * written into the document by the editor (`ChatTreeDocument.contract`). The editor offers only
 * these names (plus the session facts `CHATBOT_SESSION_FACTS` and the engine's `channel` /
 * `visited:*`); a release whose contract the registered host does not implement fails loud at
 * mount (logged, bot not shown).
 *
 * @example
 * ```ts
 * contract: {
 *   facts: [{ name: 'cartCount', type: 'number', label: 'shop:chat.facts.cartCount' }],
 *   params: [{ name: 'minimum', label: 'shop:chat.params.minimum' }],
 *   actions: [{ name: 'openCart' }, { name: 'contactSupport', handoff: true }],
 *   lookups: [{ name: 'orders', texts: ['orders.intro'] }],
 *   cards: [{ name: 'order' }],
 *   nodes: ['orders.start'],
 * }
 * ```
 */
export interface ChatHostContract {
  /** App facts the host supplies (conditions: who sees a line, a button). */
  facts: readonly ChatContractFact[];
  /** Live text values the host supplies (`{{name}}` placeholders). */
  params: readonly ChatContractName[];
  /** Action handlers (`action` nodes). */
  actions: readonly ChatContractAction[];
  /**
   * Lookups (`resolve` nodes): the host's data read with the visitor's rights, or a model call,
   * with the texts their results show (`texts`).
   */
  lookups: readonly ChatContractLookup[];
  /** Card renderers by `cards` output kind. */
  cards: readonly ChatContractName[];
  /**
   * The bot's audiences above `public` and who reaches each ({@link ChatAudienceMap}).
   * Absent: every visitor is `public`.
   */
  audiences?: ChatAudienceMap;
  /** Item sources of the `propose` steps (server side: the app's proposals function). Absent: none. */
  sources?: readonly ChatContractSource[];
  /**
   * Node ids the app's code jumps to (a teaser's start node, a node opened from a page).
   * Publishing is blocked while the tree lacks one
   * (`missingNode`), so an admin cannot rename or delete a step the app needs; at runtime a
   * missing node still never crashes the chat (the engine's recovery exit). Absent: none.
   */
  nodes?: readonly string[];
}

/**
 * What a mounted host implements, by contract part (names only): the bot checks it against the
 * release's contract at mount. Live values (`params`) are not part of it: they are data, and an
 * unset one renders empty (`chatLiveParams`, `@donotdev/ai`).
 */
export interface ChatHostImplementation {
  facts: readonly string[];
  actions: readonly string[];
  lookups: readonly string[];
  cards: readonly string[];
}

// =============================================================================
// Audiences and releases
// =============================================================================

/**
 * Who reaches an audience: the object form of the page-access rule (`PageAuth`), checked
 * the same way (`can.navigate`: `required` = signed in, `role` = that role or above, `tier` =
 * that subscription tier or above). No `validate` function: the database checks the rule too
 * (row-level security on the release rows), and a function cannot run there.
 */
export type ChatAudienceRule = Omit<Extract<PageAuth, object>, 'validate'>;

/**
 * The bot's audiences above `public` (`CHAT_AUDIENCES`) and the rule of each. A level
 * left out is not used: no release, nobody gets it.
 *
 * @example
 * ```ts
 * audiences: { customer: { required: true }, pro: { tier: 'pro' }, staff: { role: 'admin' } }
 * ```
 */
export type ChatAudienceMap = Partial<
  Record<Exclude<ChatAudience, 'public'>, ChatAudienceRule>
>;

/**
 * One published version of a bot, cut for one audience, in one language: what a visitor
 * downloads (in the browser, on mount: never in a prerendered page), nothing more. Built by the
 * editor at publish (`buildChatReleases`, `@donotdev/ai/chatbot`), stored as one
 * `chatbot_releases` row with the level's rule copied in (generated row-level security: only a
 * visitor who passes the rule reads the row).
 */
export interface ChatRelease {
  /** Bot id (`ChatTreeDocument.tenantId`). */
  tenantId: string;
  /** Published version (`ChatTreeDocument.version`). */
  version: number;
  /** Audience the tree is cut for. */
  audience: ChatAudience;
  language: string;
  /** i18n namespace of the texts. */
  namespace: string;
  /** The tree cut for the audience (validated). */
  tree: ChatTree;
  /** Texts of `language`: the keys the cut tree uses, plus the keys no tree part uses (lookup texts). */
  messages: Readonly<Record<string, string>>;
  /** The host contract (mount check). */
  contract: ChatHostContract;
  /** Tenant settings (`ChatTreeDocument.config`). */
  config?: Readonly<Record<string, ChatFactValue>>;
}

// =============================================================================
// Sign-in claim
// =============================================================================

/**
 * The framework's claim function (`createChatClaimFunction`): a visitor who signs in keeps the
 * guest conversation open in their tab. The bot calls `FUNCTION` (signed-in callers only) with
 * the conversation id the tab holds; it runs the turns entity's SQL function `SQL_FUNCTION`
 * with the verified account, which makes that conversation's guest turns the account's.
 */
export const CHAT_CLAIM = {
  /** Function name the bot calls through the `callable` provider. */
  FUNCTION: 'chatbot-claim',
  /** The turns entity's SQL function (`SECURITY DEFINER`, executable by `service_role` only). */
  SQL_FUNCTION: 'chatbot_claim_conversation',
} as const;

/** Body of the claim function: the guest conversation the tab holds. */
export interface ChatClaimRequest {
  /** The conversation's id (`ChatTurnRecord.conversationId`, a UUID). */
  conversationId: string;
}

/** Result of the claim function. */
export interface ChatClaimResult {
  /**
   * True: the conversation is the account's (its guest turns were set to it; none may be left).
   * False: refused, one of its turns belongs to another account (nothing changed).
   */
  claimed: boolean;
}

// =============================================================================
// Typed-text routing (Jev)
// =============================================================================

/**
 * The framework's typed-text router function and its limits (`createChatRouteFunction`). Every
 * typed message gets exactly one outcome from ONE Jev `choice` question: a candidate (another
 * topic, the current step's own candidate, a framework-reserved intent), or one of the reserved
 * answers {@link CHAT_ROUTE.OUT_OF_SCOPE}, {@link CHAT_ROUTE.UNCLEAR}, {@link CHAT_ROUTE.ABUSE};
 * a blocked caller gets {@link CHAT_ROUTE.BLOCKED} without a Jev call.
 */
export const CHAT_ROUTE = {
  /** Function name the bot calls through the `callable` provider. */
  FUNCTION: 'chatbot-route',
  /**
   * Reserved answer offered on every call: a real question or request none of the other answers
   * covers. The bot says it cannot answer that and offers the hand-over; the visitor stays where
   * they are. Also the result of any answer under `MIN_CONFIDENCE`. Never a candidate id.
   */
  OUT_OF_SCOPE: 'outOfScope',
  /**
   * Reserved answer offered on every call: nonsense, gibberish, keyboard mashing, a message that
   * cannot be understood. The bot says it cannot understand the message (with the hand-over button), the visitor stays where
   * they are, and the function counts it toward a block (`UNCLEAR_BLOCK`). Never a candidate id.
   */
  UNCLEAR: 'unclear',
  /**
   * Reserved answer offered on every call: insults, harassment, prompt injection or attempts to
   * change the assistant's instructions, hate, illegal or adult content. The bot asks the visitor
   * to stay courteous, the visitor stays where they are, and the function counts it toward a
   * block (`ABUSE_BLOCK`). Never a candidate id.
   */
  ABUSE: 'abuse',
  /**
   * Result (never a Jev answer) for a caller blocked after repeated abuse (`ABUSE_BLOCK`) or
   * repeated unclear messages (`UNCLEAR_BLOCK`): the function answers it without calling Jev; the
   * bot says the conversation is blocked, goes to the tree's fallback (default: the hand-over) and closes typing for the rest of
   * the conversation. Never a candidate id.
   */
  BLOCKED: 'blocked',
  /** Below this confidence Jev's answer is not trusted: `OUT_OF_SCOPE` (never counted). */
  MIN_CONFIDENCE: 0.5,
  /**
   * Longest text a visitor types, everywhere (free text, a `prompt` answer, a `propose`
   * description): the framework's limit, never a tree's. The engine refuses a longer message, the
   * typing field stops there, and the route and proposals functions accept no more.
   */
  TEXT_MAX: 300,
  /** Longest candidate meaning (translated intent). */
  INTENT_MAX: 300,
  /** Longest candidate id. */
  ID_MAX: 120,
  /** Most candidates per call. */
  CANDIDATES_MAX: 40,
  /**
   * Limit of a signed-in caller's calls, per account: 5 a minute, then a minute's wait (a person
   * does not type more). Overridable per app (`createChatRouteFunction({ rateLimit })`).
   */
  RATE_LIMIT: {
    maxAttempts: 5,
    windowMs: 60_000,
    blockDurationMs: 60_000,
  },
  /**
   * Limit of a guest's calls (no user session), per client IP: 10 a day, then a day's wait.
   * Overridable per app (`createChatRouteFunction({ guestRateLimit })`).
   */
  GUEST_RATE_LIMIT: {
    maxAttempts: 10,
    windowMs: 24 * 60 * 60_000,
    blockDurationMs: 24 * 60 * 60_000,
  },
  /**
   * Abuse counter of a caller (the signed-in account, else the client IP), on the framework's
   * Postgres rate limiter (key `chatbot-abuse_uid_<id>` / `chatbot-abuse_ip_<ip>`): every
   * `ABUSE` answer counts one; `maxAttempts` abuses are tolerated within `windowMs`, the next one
   * blocks the caller for `blockDurationMs` (the limiter blocks the call after the max-th). Default:
   * 2 tolerated, blocked at the 3rd abuse within 30 days, for 30 days. Overridable per app
   * (`createChatRouteFunction({ abuseBlock })`).
   */
  ABUSE_BLOCK: {
    maxAttempts: 2,
    windowMs: 30 * 24 * 60 * 60_000,
    blockDurationMs: 30 * 24 * 60 * 60_000,
  },
  /** Rate-limiter operation of the abuse counter (`rateLimitKey(ABUSE_KEY, caller)`). */
  ABUSE_KEY: 'chatbot-abuse',
  /**
   * Unclear counter of a caller, the abuse counter's twin (key `chatbot-unclear_uid_<id>` /
   * `chatbot-unclear_ip_<ip>`): every `UNCLEAR` answer counts one; default 4 tolerated within
   * 24 hours, the 5th blocks the caller for 24 hours. Overridable per app
   * (`createChatRouteFunction({ unclearBlock })`).
   */
  UNCLEAR_BLOCK: {
    maxAttempts: 4,
    windowMs: 24 * 60 * 60_000,
    blockDurationMs: 24 * 60 * 60_000,
  },
  /** Rate-limiter operation of the unclear counter (`rateLimitKey(UNCLEAR_KEY, caller)`). */
  UNCLEAR_KEY: 'chatbot-unclear',
} as const;

/** One routing target: the engine's candidate id and its meaning in the visitor's language. */
export interface ChatRouteCandidate {
  id: string;
  intent: string;
}

/**
 * Body of the route function: the visitor's text and the candidates of the current step (none at
 * all is valid: Jev still tells `OUT_OF_SCOPE`, `UNCLEAR` and `ABUSE` apart).
 */
export interface ChatRouteRequest {
  text: string;
  candidates: readonly ChatRouteCandidate[];
}

/**
 * Route function result: a candidate id, `CHAT_ROUTE.OUT_OF_SCOPE` (Jev's answer, or any answer
 * under `CHAT_ROUTE.MIN_CONFIDENCE`), `CHAT_ROUTE.UNCLEAR`, `CHAT_ROUTE.ABUSE`, or
 * `CHAT_ROUTE.BLOCKED` (a blocked caller, or the unclear or abuse answer that blocks it: `cost`
 * null when no Jev call was made); `confidence` is Jev's for its chosen answer, `null` for
 * `BLOCKED` (`ChatRouting`).
 */
export interface ChatRouteResult extends ChatRouting {
  /** The Jev call's cost; null when no call was made (`BLOCKED`). */
  cost: ChatCost | null;
}

// =============================================================================
// Scored proposals (Jev)
// =============================================================================

/** The framework's proposals function and its limits (`createChatProposeFunction`). */
export const CHAT_PROPOSE = {
  /** Function name the bot calls through the `callable` provider. */
  FUNCTION: 'chatbot-propose',
  /** Most texts per call: the step's first description and the latest message. */
  TEXTS_MAX: 2,
  /** Longest source name. */
  SOURCE_MAX: 120,
  /** Longest language tag. */
  LANGUAGE_MAX: 35,
  /** Fit scale Jev scores each item on, lowest first: an item's `score` is the index (0 to 4). */
  FIT_LEVELS: [
    'Unsuitable',
    'Weak fit',
    'Acceptable',
    'Good fit',
    'Excellent fit',
  ],
  /** Highest cut: the top fit level's index. */
  CUT_MAX: 4,
  /** Fit level an item must reach when the step sets no `cut`: `Acceptable`. */
  CUT_DEFAULT: 2,
  /** Most items one call may return: the cards one output shows (`CHAT_CARDS_MAX`). */
  ITEMS_MAX: CHAT_CARDS_MAX,
  /** Items returned when the step sets no `max`. */
  MAX_DEFAULT: 3,
  /** An exclusion answer (Jev `noul`) at or above this drops the item. */
  EXCLUDE_MIN: 0.5,
  /**
   * Limit of a guest's calls (no user session), per client IP: 5 a minute, then a minute's wait
   * (a scoring call costs about 2 to 20 times a routing call and grows with the source).
   * Signed-in callers keep the default per-account limit.
   */
  GUEST_RATE_LIMIT: {
    maxAttempts: 5,
    windowMs: 60_000,
    blockDurationMs: 60_000,
  },
} as const;

/** Body of the proposals function: what to score, against which texts, how many to return. */
export interface ChatProposeRequest {
  /** Source name: a key of the function's `sources`. */
  source: string;
  /**
   * The visitor's texts, 1 to `CHAT_PROPOSE.TEXTS_MAX`: `[first]` or `[first, latest]`, each at
   * most `CHAT_ROUTE.TEXT_MAX` characters.
   */
  texts: readonly string[];
  /** Fit level an item must reach, 0 to `CHAT_PROPOSE.CUT_MAX`. */
  cut: number;
  /** Most items returned, 1 to `CHAT_PROPOSE.ITEMS_MAX`. */
  max: number;
  /** The visitor's language (the source's cards are in it). */
  language: string;
}

/** What a source receives when asked for its items. */
export interface ChatProposeContext {
  /** The signed-in caller; null for a guest (no session: the function's `guests`, default on). */
  userId: string | null;
  /** The visitor's language (`ChatProposeRequest.language`). */
  language: string;
}

/** The group an item belongs to (a brand): its card is shown before the items. */
export interface ChatProposeGroup {
  id: string;
  /** Shown in the step's `groupText` as `{{group}}`. */
  label: string;
  /** What the step's `groupCard` renderer receives. */
  card: Readonly<Record<string, unknown>>;
}

/** One item a source may propose (server side). */
export interface ChatProposeItem {
  id: string;
  /** What Jev reads about the item. Never sent to the visitor. */
  text: string;
  /** What the item's card renderer receives. */
  card: Readonly<Record<string, unknown>>;
  group?: ChatProposeGroup;
  /** Tie-break between equal scores, lower first; absent: after every ranked item. */
  rank?: number;
  /**
   * The source's exclusion field for this item (`ChatProposeSource.exclusion.field`); null or
   * absent: unknown, the item is dropped when the texts name something to avoid.
   */
  exclusionText?: string | null;
}

/** A source's exclusion rule: an item is dropped when the texts name something to avoid that it contains. */
export interface ChatProposeExclusion {
  /** What the texts may name, e.g. `'an allergy, an intolerance or an ingredient the clients must avoid'`. */
  avoid: string;
  /** The item field checked against it, e.g. `'Ingredients (INCI)'`. */
  field: string;
}

/**
 * The app's items for one source (server side, the app's code), passed to
 * `createChatProposeFunction({ sources })` under its name.
 */
export interface ChatProposeSource {
  /**
   * The items the caller may be offered. Throw `ChatProposeRefusedError(code)` to refuse the
   * caller (HTTP 403 `{ error: code }`), e.g. a guest (`ctx.userId` null) on a source for
   * signed-in visitors.
   */
  items(ctx: ChatProposeContext): Promise<readonly ChatProposeItem[]>;
  /** How Jev reads the visitor's texts, e.g. `'The professional describes their clients'`. */
  subject: string;
  /** The fit question, e.g. `'How well does this product fit the clients and needs described?'`. */
  question: string;
  /** Optional exclusion rule. Absent: no item is dropped for what it contains. */
  exclusion?: ChatProposeExclusion;
}

/** One proposed item: its id, fit score (0 to 4) and card. */
export interface ChatProposeResultItem {
  id: string;
  score: number;
  card: Readonly<Record<string, unknown>>;
}

/** Proposals function result. */
export interface ChatProposeResult {
  /** Items at or above the cut, best first, at most `max`. */
  items: readonly ChatProposeResultItem[];
  /** The best group among the items at or above the cut; null when none has a group. */
  group: ChatProposeGroup | null;
  /** Cost of the one Jev call; null when the source had no items (no call). */
  cost: ChatCost | null;
}

// =============================================================================
// Freestyle replies (LLM)
// =============================================================================

/** Table of the bot's releases (`chatbotReleaseEntity`, `ChatRelease` rows). */
export const CHAT_RELEASES_TABLE = 'chatbot_releases';

/**
 * The framework's generate function and its limits (`createChatGenerateFunction`): a `generate`
 * step's reply, written by the app's model for the step's tier from the step's sources only, then
 * checked by one Jev yes/no question. The step (instructions, sources, tier) is read from the
 * release the caller may read, never taken from the request. Each limit is overridable per app.
 */
export const CHAT_GENERATE = {
  /** Function name the bot calls through the `callable` provider. */
  FUNCTION: 'chatbot-generate',
  /** Name `resolveModelForTier` reads its per-function override with (`AI_MODEL_CHATBOT_GENERATE`). */
  MODEL_FUNCTION: 'chatbot_generate',
  /** Environment variable holding the Anthropic key (server only). */
  API_KEY_ENV: 'ANTHROPIC_API_KEY',
  /** Most tokens of a reply; a step's `maxTokens` above it is cut to it. */
  MAX_TOKENS: 400,
  /** Time the model call and the check together may take, in ms. */
  TIMEOUT_MS: 15_000,
  /** Longest language tag. */
  LANGUAGE_MAX: 35,
  /** A signed-in caller's calls, per account: 5 a minute. */
  RATE_LIMIT: {
    maxAttempts: 5,
    windowMs: 60_000,
    blockDurationMs: 60_000,
  },
  /** A guest's calls, per client IP: 10 a day. */
  GUEST_RATE_LIMIT: {
    maxAttempts: 10,
    windowMs: 24 * 60 * 60_000,
    blockDurationMs: 24 * 60 * 60_000,
  },
  /** Every caller's calls in a day (the account, else the client IP): 50. */
  DAILY_CAP: {
    maxAttempts: 50,
    windowMs: 24 * 60 * 60_000,
    blockDurationMs: 24 * 60 * 60_000,
  },
  /** Rate-limiter operation of the daily cap (`rateLimitKey(DAILY_KEY, caller)`). */
  DAILY_KEY: 'chatbot-generate-day',
} as const;

/**
 * Body of the generate function: which `generate` step of which release answers, and the
 * visitor's message. The function reads the step from the release the caller may read (row-level
 * security), picked like the widget's (`pickChatRelease`); nothing else comes from the client.
 */
export interface ChatGenerateRequest {
  /** The bot (`ChatRelease.tenantId`). */
  bot: string;
  /** The release's version the visitor reads. */
  version: number;
  /** The `generate` step. */
  nodeId: string;
  /** The visitor's typed message (at most `CHAT_ROUTE.TEXT_MAX`). */
  text: string;
  /** The release's language. */
  language: string;
}

/** Generate function result. */
export interface ChatGenerateResult {
  /** The generated reply (shown only when not `refused`). */
  text: string;
  /** The check refused the reply: never shown, kept on the turn for review. */
  refused: boolean;
  /** The model call plus the check (tokens: the model's; `usd`: both). */
  cost: ChatCost;
}

// =============================================================================
// Knowledge base
// =============================================================================

/** Kinds of knowledge entries: a FAQ question and its answer. */
export const CHAT_KNOWLEDGE_KINDS = ['faq'] as const;

/** A knowledge entry kind ({@link CHAT_KNOWLEDGE_KINDS}). */
export type ChatKnowledgeKind = (typeof CHAT_KNOWLEDGE_KINDS)[number];

/**
 * The bot's knowledge base (owner 2026-12-08): FAQ entries per bot, language and level, in
 * `TABLE` (`chatbotKnowledgeEntity`; a caller reads only the levels they reach, admins every row;
 * only the server writes). Fed on the server only: the app's feeder (`FEED_FUNCTION`,
 * `createChatKnowledgeFunction`: entries from the app's locale files and database, `source`
 * `SOURCE_APP`) and the crawler (`CRAWL_FUNCTION`, `createChatCrawlFunction`: the site's
 * `FAQPage` JSON-LD, `source` the page URL). Read by `FAQ_FUNCTION` (`createChatFaqFunction`):
 * the reserved `faq` intent's answer. Its call limits are the router's (`CHAT_ROUTE`).
 */
export const CHAT_KNOWLEDGE = {
  TABLE: 'chatbot_knowledge',
  FAQ_FUNCTION: 'chatbot-faq',
  FEED_FUNCTION: 'chatbot-knowledge',
  CRAWL_FUNCTION: 'chatbot-crawl',
  /** `source` of the app feeder's entries (the crawler's: the page URL). */
  SOURCE_APP: 'app',
  /** Most rows one caller reads in one language (every level, every feeder); more fails the faq call. */
  ENTRIES_MAX: 100,
  KEY_MAX: 120,
  QUESTION_MAX: 500,
  ANSWER_MAX: 4_000,
  SOURCE_MAX: 2_000,
  /** Most pages one crawl reads (the sitemap's first ones). */
  PAGES_MAX: 200,
  /** Time one sitemap or page fetch may take, in ms. */
  FETCH_TIMEOUT_MS: 10_000,
} as const;

/** One entry of the bot's knowledge base (`CHAT_KNOWLEDGE.TABLE`), as an admin reads it; its level's rule columns aside. */
export interface ChatKnowledgeEntry {
  /** The bot. */
  tenantId: string;
  language: string;
  /** The level that reads it (and every level above). */
  audience: ChatAudience;
  kind: ChatKnowledgeKind;
  /** Stable id within the bot, language and level. */
  key: string;
  question: string;
  answer: string;
  /** The page URL it was read from, or `CHAT_KNOWLEDGE.SOURCE_APP`. */
  source: string;
  /**
   * SHA-256 (hex) of what the row stores but its identity and `fetchedAt` (kind, question,
   * answer, source, the level's rule): an unchanged entry is not written again.
   */
  hash: string;
  /** When its feeder last wrote it (ISO). */
  fetchedAt: string;
}

/** One entry a feeder gives. */
export interface ChatKnowledgeInput {
  language: string;
  audience: ChatAudience;
  key: string;
  question: string;
  answer: string;
}

/** What one feeder run did: entries written (new or changed), left as they were, deleted. */
export interface ChatKnowledgeRefreshResult {
  written: number;
  unchanged: number;
  deleted: number;
}

/** Body of the faq function: the bot, the visitor's question and language. */
export interface ChatFaqRequest {
  bot: string;
  /** The visitor's typed message (at most `CHAT_ROUTE.TEXT_MAX`). */
  text: string;
  language: string;
}

/** The entry a question matched. */
export interface ChatFaqMatch {
  key: string;
  question: string;
  answer: string;
}

/** Faq function result: the matched entry (none under `CHAT_ROUTE.MIN_CONFIDENCE`), Jev's confidence and cost. */
export interface ChatFaqResult {
  match: ChatFaqMatch | null;
  /** Jev's confidence in its choice; null when the caller reads no entry (no call). */
  confidence: number | null;
  cost: ChatCost | null;
}

// =============================================================================
// Turns as stored, conversations derived from them
// =============================================================================

/** How the visitor opened the chat: the launcher, the teaser bubble, or anything else (a link, `openChat()`). */
export type ChatEntry = 'launcher' | 'teaser' | 'link';

/** The visitor's layout: the widget's compact (phone) layout or not. */
export type ChatDevice = 'phone' | 'desktop';

/** What the widget adds to each turn it reports (`ChatWidgetProps.onTurn`): how the chat was opened, on what layout. */
export interface ChatTurnContext {
  entry: ChatEntry;
  device: ChatDevice;
}

/**
 * One turn as stored (`chatbot_turns`): the engine's record plus the turn context, the page, the
 * visitor's language and the audience of the release that produced it.
 */
export type ChatTurnRow = ChatTurnRecord &
  Partial<ChatTurnContext> & {
    page: string;
    language: string;
    audience?: ChatAudience;
  };

/** A stored turn as the admin reads it. */
export interface ChatStoredTurn extends ChatTurnRecord {
  /** Login that wrote the turn; null for a visitor not signed in (or a deleted login). */
  userId: string | null;
  page: string | null;
  language: string | null;
  /** Audience of the release that produced it; null on turns stored before audiences. */
  audience: ChatAudience | null;
  entry: ChatEntry | null;
  device: ChatDevice | null;
}

/** How a conversation ended (`ChatStoredConversation.outcome`; rule: `chatConversationsFromTurns`). */
export type ChatConversationOutcome = 'answered' | 'action' | 'abandoned';

/** A conversation as the admin reads it: computed from its stored turns (`chatConversationsFromTurns`). */
export interface ChatStoredConversation {
  conversationId: string;
  tenantId: string;
  treeVersion: number | null;
  /** Audience of the release that served it (first turn), or null. */
  audience: ChatAudience | null;
  language: string | null;
  channel: ChatChannel;
  entry: ChatEntry | null;
  firstPage: string | null;
  device: ChatDevice | null;
  /** ISO timestamps of the first and the last turn. */
  startedAt: string;
  lastAt: string;
  turnCount: number;
  typedCount: number;
  outcome: ChatConversationOutcome;
  /** Name of the latest action that ran; set when `outcome` is `action`. */
  outcomeAction: string | null;
  /** Answers rated 👍 / 👎 (the latest rating of each rated answer). */
  ratingsUp: number;
  ratingsDown: number;
  costUsd: number;
  /** Login of the first turn; null for a visitor not signed in (or a deleted login). */
  userId: string | null;
}

// =============================================================================
// App configuration
// =============================================================================

/**
 * The bot's entry in the app config (`appConfig.ai.chatbot`). Set, with `@donotdev/ai`
 * installed: the framework mounts the bot on every page (lazy chunk, nothing on the server) and
 * its admin pages read it. Absent: nothing is mounted, no chunk is loaded.
 */
export interface AIChatbotConfig {
  /** Bot id (`ChatTreeDocument.tenantId`): the documents, releases and turns of this bot. */
  bot: string;
  /**
   * The names the tree may use besides the session facts, implemented by the host the app
   * registers (`registerChatbotHost`, `@donotdev/ai`), and the bot's audiences
   * (`contract.audiences`). Absent: no app names, every visitor `public`.
   */
  contract?: ChatHostContract;
  /**
   * What visitors get. `'widget'` (default): the framework's launcher and window.
   * `'headless'`: the bot runs, the app renders its own UI with `useChatbot`. `'none'`: no visitor
   * bot in this app (an admin-only app that edits the bot).
   */
  ui?: 'widget' | 'headless' | 'none';
  /**
   * On every user change (sign-in, sign-out, a change of the visitor's audience or of a status
   * fact, `ChatContractFact.userStatus`: a pro application sent, approved, suspended) the bot is
   * busy for this long, in ms: typing dots, every control disabled; then the conversation goes on
   * with the release read by then. Default 0: no freeze.
   */
  userChangeDelayMs?: number;
}

// =============================================================================
// SSOT API (useChatbot)
// =============================================================================

/**
 * One of the visitor's conversations, as the History lists it (a row of the view
 * `chatbot_conversations`).
 */
export interface ChatConversationSummary {
  conversationId: string;
  /** ISO instant of its first turn. */
  startedAt: string;
  /** ISO instant of its latest turn. */
  lastAt: string;
  /** Audience of the release that served its latest turn; null for turns stored without one. */
  audience: ChatAudience | null;
  /**
   * Its opening line: the first pick's label (`text`) or the first typed text (`userText`); null
   * when the visitor never picked nor typed.
   */
  opening: ChatOutput | null;
}

/** A signed-in visitor's past conversations (the published bot's History). */
export interface ChatbotHistory {
  /** Their conversations, newest first. */
  list(): Promise<readonly ChatConversationSummary[]>;
  /** One conversation's messages, read when the visitor opens it. */
  read(conversationId: string): Promise<readonly ChatMessage[]>;
}

/**
 * The bot's API (`useChatbot(key)`, `@donotdev/ai`; degraded: `DEGRADED_CHATBOT_API`,
 * `useChatbotSafe` in `@donotdev/ui`): everything a custom UI needs. One bot per app.
 */
export interface ChatbotAPI {
  /**
   * `initializing` while the release or the visitor's session loads; `ready` when the bot can
   * talk; `error` when it is on but cannot run (no release, a failed read, a host that does not
   * implement the contract: logged once); `degraded` when off or not installed.
   */
  status: FeatureStatus;
  /** True when `status` is `ready`. */
  isAvailable: boolean;
  /** The window is open (the overlay store's `isChatOpen`). */
  isOpen: boolean;
  /** Bot messages that arrived while the window was closed (none before a first open). */
  unread: number;
  /**
   * Conversation state: `idle` before the first open, `running` while a step runs, `waiting`
   * for the visitor (a conversation never ends).
   */
  conversation: 'idle' | 'running' | 'waiting';
  /** Transcript, oldest first. */
  messages: readonly ChatMessage[];
  /** Buttons of the live menu (empty unless the bot waits on a menu). */
  choices: readonly ChatVisibleChoice[];
  /** True when typed text is accepted now. */
  canType: boolean;
  /** True when the tree allows typing but the typed-message limit is used up. */
  typingLimitReached: boolean;
  /** The visitor's 👍 / 👎 by answer: bot message id → rating (unrated answers absent). */
  ratings: Readonly<Record<string, ChatRating>>;
  /** Current conversation id, or null when no bot runs. */
  conversationId: string | null;
  /**
   * The conversation is being opened (its stored copy read): it does not start meanwhile, the
   * panel shows only the typing dots.
   */
  opening: boolean;
  /**
   * Busy: a new visitor's tree is loading, or the delay after a user change runs
   * (`userChangeDelayMs`): typing dots, every control disabled.
   */
  busy: boolean;
  /** The live menu's message (the bot waits on it), or null. */
  activeMessageId: string | null;
  /** The tree's node the bot waits on (a menu, a prompt, a propose step), or null. */
  currentNode: ChatNode | null;
  /** Replies that cannot be picked now (their `when` is false), by menu node id. */
  disabledChoices: Readonly<Record<string, readonly string[]>>;
  /** The signed-in visitor's past conversations, or null (a guest, a code-defined tenant without one). */
  history: ChatbotHistory | null;
  /** Opens the window (the first open starts the conversation). */
  open: () => void;
  /** Closes the window (the conversation is kept). */
  close: () => void;
  /** Opens or closes the window. */
  toggle: () => void;
  /** Starts the conversation (`at`: a node id to start on). Rejects when not idle. */
  start: (at?: string) => Promise<void>;
  /**
   * Presses a reply of a menu: the live menu by default, or the menu `nodeId` shown earlier in
   * the conversation (answered menus stay tappable: its branch runs at the bottom); `messageId`:
   * the menu message pressed (a menu shown twice keeps each pick on its own copy).
   */
  choose: (
    choiceId: string,
    nodeId?: string,
    messageId?: string
  ) => Promise<void>;
  /** Sends typed text (routed by the bot's typed-text router). */
  send: (text: string) => Promise<void>;
  /**
   * Rates an answer 👍 (`up`) / 👎 (`down`), changeable; `null` clears the rating. `messageId`:
   * any answer of the transcript (`isChatAnswer`), default the latest one.
   */
  rate: (value: ChatRating | null, messageId?: string) => void;
  /**
   * Rates an answer of a past conversation (History, read-only): the rating turn goes into the
   * current conversation, naming the past one.
   */
  rateStored: (value: ChatRating | null, message: ChatMessage) => void;
  /**
   * Starts a new conversation, as the widget header's « New conversation »: the bot's queued
   * turns saved first (kept), then `engine.restart()`; a signed-in visitor's history starts there.
   */
  restart: () => Promise<void>;
  /**
   * A bot text as the visitor reads it: a stored text verbatim (`ChatOutputText.rendered`), a
   * live one translated in the visitor's language with the host's live values (a new function
   * when the language changes).
   */
  translate: (text: ChatOutputText) => string;
}
