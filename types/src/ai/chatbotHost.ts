// packages/core/types/src/ai/chatbotHost.ts

/**
 * @fileoverview Chatbot host contract, releases, stored turns, config and API
 * @description The bot owns its document, storage, admin and window; the host app declares one
 * contract (`ChatHostContract`: facts, live values, actions, lookups, cards; in
 * `appConfig.ai.chatbot.contract`) and implements it in one registered hook. At publish the
 * editor cuts one release per role x subscription tier x language (`ChatRelease`): a visitor
 * receives only the part of the tree their role and tier can reach (row-level security on the
 * release rows). `ChatbotAPI` is the bot's SSOT API (`useChatbot`, degraded:
 * `DEGRADED_CHATBOT_API`). Storage is the bot's CRUD entities (`@donotdev/ai/entities`): no
 * storage interface lives here. Plain data and types only.
 *
 * @version 0.2.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import type { FeatureStatus } from '../common';
import type {
  ChatAnswers,
  ChatChannel,
  ChatCost,
  ChatCsatScore,
  ChatFactValue,
  ChatMessage,
  ChatOutput,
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
   * The action hands the visitor to a person (an e-mail, a support form): the admin statistics
   * count a conversation ending on it as a hand-off.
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
  /** App facts the host supplies (conditions: who sees a line, a button, a start point). */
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
   * Node ids the app's code jumps to (a teaser's start node, a node opened from a page, the
   * typed-text fallback the app relies on). Publishing is blocked while the tree lacks one
   * (`missingNode`), so an admin cannot rename or delete a step the app needs; at runtime a
   * missing node still never crashes the chat (the engine's recovery exit). Absent: none.
   */
  nodes?: readonly string[];
}

/**
 * What a mounted host implements, by contract part (names only): the bot checks it against the
 * release's contract at mount.
 */
export interface ChatHostImplementation {
  facts: readonly string[];
  params: readonly string[];
  actions: readonly string[];
  lookups: readonly string[];
  cards: readonly string[];
}

// =============================================================================
// Audiences and releases
// =============================================================================

/**
 * A group of visitors the database tells apart: one role (`USER_ROLES`) and one subscription
 * tier (`SUBSCRIPTION_TIERS`), as the app resolves them. At publish the tree is cut once per
 * audience with `role` and `tier` fixed; every other fact stays a condition.
 */
export interface ChatAudience {
  role: string;
  tier: string;
}

/**
 * One published version of a bot, cut for one role and tier, in one language: what a visitor
 * downloads (in the browser, on mount: never in a prerendered page), nothing more. Built by the editor at publish
 * (`buildChatReleases`, `@donotdev/ai/chatbot`), stored as one `chatbot_releases` row; the
 * row's `role` and `tier` are its row audience (generated row-level security).
 */
export interface ChatRelease {
  /** Bot id (`ChatTreeDocument.tenantId`). */
  tenantId: string;
  /** Published version (`ChatTreeDocument.version`). */
  version: number;
  role: string;
  tier: string;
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
// Typed-text routing (Jev)
// =============================================================================

/** The framework's typed-text router function and its limits (`createChatRouteFunction`). */
export const CHAT_ROUTE = {
  /** Function name the bot calls through the `callable` provider. */
  FUNCTION: 'chatbot-route',
  /** Id Jev may answer when no candidate fits: reserved, never a candidate id. */
  NONE: 'none',
  /** Below this confidence the routed target is not trusted: the tree runs its fallback. */
  MIN_CONFIDENCE: 0.5,
  /** Longest typed text routed. */
  TEXT_MAX: 300,
  /** Longest candidate meaning (translated intent). */
  INTENT_MAX: 300,
  /** Longest candidate id. */
  ID_MAX: 120,
  /** Most candidates per call. */
  CANDIDATES_MAX: 40,
} as const;

/** One routing target: the engine's candidate id and its meaning in the visitor's language. */
export interface ChatRouteCandidate {
  id: string;
  intent: string;
}

/** Body of the route function: the visitor's text and the candidates of the current step. */
export interface ChatRouteRequest {
  text: string;
  candidates: readonly ChatRouteCandidate[];
}

/** Route function result: the chosen candidate id, or null (none fits, or not confident enough). */
export interface ChatRouteResult {
  target: string | null;
  cost: ChatCost;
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
 * visitor's language and the role and tier of the release that produced it.
 */
export type ChatTurnRow = ChatTurnRecord &
  Partial<ChatTurnContext> & {
    page: string;
    language: string;
    role?: string;
    tier?: string;
  };

/** A stored turn as the admin reads it. */
export interface ChatStoredTurn extends ChatTurnRecord {
  /** Login that wrote the turn; null for a visitor not signed in (or a deleted login). */
  userId: string | null;
  page: string | null;
  language: string | null;
  role: string | null;
  tier: string | null;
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
  /** `role/tier` of the release that served it (first turn), or null. */
  audience: string | null;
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
  csatScore: ChatCsatScore | null;
  csatComment: string | null;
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
   * registers (`registerChatbotHost`, `@donotdev/ai`). Absent: no app names (a scripted bot on
   * role, tier and `signedIn` only).
   */
  contract?: ChatHostContract;
  /**
   * What visitors get. `'widget'` (default): the framework's launcher and window.
   * `'headless'`: the bot runs, the app renders its own UI with `useChatbot`. `'none'`: no visitor
   * bot in this app (an admin-only app that edits the bot).
   */
  ui?: 'widget' | 'headless' | 'none';
}

// =============================================================================
// SSOT API (useChatbot)
// =============================================================================

/** The live form of the current step (`ChatbotAPI.form`). */
export type ChatFormOutput = Extract<ChatOutput, { type: 'form' }>;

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
  /** Conversation state: `idle` before the first open, `running` while a step runs, `waiting` for the visitor, `ended`. */
  conversation: 'idle' | 'running' | 'waiting' | 'ended';
  /** Transcript, oldest first. */
  messages: readonly ChatMessage[];
  /** Buttons of the live menu (empty unless the bot waits on a menu). */
  choices: readonly ChatVisibleChoice[];
  /** The live form, or null. */
  form: ChatFormOutput | null;
  /** True when typed text is accepted now. */
  canType: boolean;
  /** True when the tree allows typing but the typed-message limit is used up. */
  typingLimitReached: boolean;
  /** True when the conversation reached an end (the end rating is offered then). */
  atEnd: boolean;
  /** The conversation rating, or null. */
  csat: ChatCsatScore | null;
  /** The comment left with the rating, or null. */
  csatComment: string | null;
  /** Current conversation id, or null when no bot runs. */
  conversationId: string | null;
  /** Opens the window (the first open starts the conversation). */
  open: () => void;
  /** Closes the window (the conversation is kept). */
  close: () => void;
  /** Opens or closes the window. */
  toggle: () => void;
  /** Starts the conversation (`at`: a node id to start on). Rejects when not idle. */
  start: (at?: string) => Promise<void>;
  /** Presses a button of the live menu. */
  choose: (choiceId: string) => Promise<void>;
  /** Submits the live form. */
  submit: (answers: ChatAnswers) => Promise<void>;
  /** Sends typed text (routed by the bot's typed-text router). */
  send: (text: string) => Promise<void>;
  /**
   * Rates the conversation (CSAT 1-3, once), with an optional comment; after a poor score
   * without a comment, the comment is asked (see `ChatMessage.followUp`).
   */
  rateConversation: (score: ChatCsatScore, comment?: string) => void;
  /** Skips the comment the bot asked after a poor rating (the bot thanks the visitor). */
  skipCsatComment: () => void;
  /** Starts a new conversation. */
  restart: () => Promise<void>;
  /** Translates a bot text in the visitor's language with the host's live values. */
  translate: (text: ChatText) => string;
}
