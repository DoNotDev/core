// packages/core/types/src/ai/chatbot.ts

/**
 * @fileoverview Chatbot contract types
 * @description Serialisable decision-tree chatbot contract shared by the headless engine
 * (`@donotdev/ai/chatbot`), its renderers (web widget now, voice later) and servers
 * (resolvers, turn storage, tenant stores). Everything here is plain data: a tree is JSON,
 * so a tenant store can load it and a voice channel can play the same outputs.
 *
 * Levels (the answer ladder, cheapest first):
 * - L0 scripted: fixed i18n text or an app action.
 * - L1 cached: a known question mapped to a prepared answer (0 model tokens).
 * - L2 lookup: typed data from the app or the database, no model.
 * - L3 model: a model call (judgement model such as Jev, or an LLM) on structured context.
 *
 * @version 0.1.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import type { ChatHostContract } from './chatbotHost';

// =============================================================================
// Constants
// =============================================================================

/** Answer levels, cheapest first. Every node and every turn record carries one. */
export const CHAT_LEVELS = {
  SCRIPTED: 'L0',
  CACHED: 'L1',
  LOOKUP: 'L2',
  MODEL: 'L3',
} as const;

/** Answer level id (`'L0'`…`'L3'`). */
export type ChatLevel = (typeof CHAT_LEVELS)[keyof typeof CHAT_LEVELS];

/** Channels a conversation runs on. The engine exposes the channel as the `channel` fact. */
export const CHAT_CHANNELS = {
  WEB: 'web',
  VOICE: 'voice',
} as const;

/** Channel id. */
export type ChatChannel = (typeof CHAT_CHANNELS)[keyof typeof CHAT_CHANNELS];

/** Who produced a message or turn. */
export type ChatActor = 'user' | 'bot';

/**
 * Conversation satisfaction scores (CSAT, the end rating's three reply buttons 😞 😐 😊), worst
 * to best. Turns stored before 2026-11-30 may hold the former 1-5 scale.
 */
export const CHAT_CSAT_SCORES = [1, 2, 3] as const;

/** A conversation satisfaction score. */
export type ChatCsatScore = (typeof CHAT_CSAT_SCORES)[number];

/**
 * Highest score that counts as a poor rating: after it the bot asks what went wrong and the
 * visitor's next typed message is stored as the rating's comment (the comment is the point of
 * the rating). Above it, the bot only thanks.
 */
export const CHAT_CSAT_POOR_MAX: ChatCsatScore = 2;

/** Reply buttons shown under a bot message, at most (WhatsApp limit); more choices open a list. */
export const CHAT_REPLY_BUTTONS_MAX = 3;

/** Rows of a choice list, at most (WhatsApp list message limit; `validateTree` reports more). */
export const CHAT_LIST_ROWS_MAX = 10;

/**
 * Characters of a button title, at most (`validateChatTreeDocument` reports more): two lines in a
 * reply button of the chat panel, which wraps. Was WhatsApp's 20, but the chat has no WhatsApp
 * channel and 20 made labels cryptic (owner 2026-12-01).
 */
export const CHAT_BUTTON_TITLE_MAX = 40;

/** Cards of one `cards` output shown, at most (stacked under the message, one compact row each). */
export const CHAT_CARDS_MAX = 10;

/** Longest comment a visitor can leave with a CSAT score (characters, after trimming). */
export const CHAT_CSAT_COMMENT_MAX_LENGTH = 500;

/** Longest image reference an `image` answer may hold (URL or storage key returned by the app's upload). */
export const CHAT_IMAGE_REF_MAX = 2048;

/** Current tree format version. */
export const CHAT_TREE_VERSION = 1;

// =============================================================================
// Facts and conditions
// =============================================================================

/**
 * Prefix of the facts the engine adds for nodes already run in the conversation:
 * `visited:<nodeId>` is `true` once that node ran (cleared on restart). Lets a tree hide what
 * was already answered, e.g. `{ fact: 'visited:about', op: 'falsy' }` on a follow-up menu's
 * choice, so menus never loop on the same buttons.
 */
export const CHAT_VISITED_FACT_PREFIX = 'visited:';

/**
 * Facts a published bot sets itself from the visitor's session (`@donotdev/auth`; without it,
 * or signed out: role `USER_ROLES.GUEST`, tier `SUBSCRIPTION_TIERS.FREE`, not signed in). A host
 * contract may not declare them. All three are fixed per release at publish: the tree is cut once
 * per role x tier, `signedIn` derived from the role (`guest` = signed out, every other role =
 * signed in), and row-level security serves each visitor their own cut.
 */
export const CHATBOT_SESSION_FACTS = {
  ROLE: 'role',
  TIER: 'tier',
  SIGNED_IN: 'signedIn',
} as const;

/** A fact value: what guards compare against. */
export type ChatFactValue = string | number | boolean | null;

/**
 * Facts the app supplies about the visitor and page (`signedIn`, `isPro`, `orderCount`,
 * `cartCount`, `page`…). Flat on purpose: conditions stay data, never code.
 */
export type ChatFacts = Readonly<Record<string, ChatFactValue>>;

/**
 * A guard, as data. Missing facts compare as `null`.
 *
 * @example
 * ```ts
 * const proWithOrders: ChatCondition = {
 *   all: [
 *     { fact: 'isPro', op: 'truthy' },
 *     { fact: 'orderCount', op: 'gt', value: 0 },
 *   ],
 * };
 * ```
 */
export type ChatCondition =
  | { fact: string; op: 'eq' | 'neq'; value: ChatFactValue }
  | { fact: string; op: 'gt' | 'gte' | 'lt' | 'lte'; value: number }
  | { fact: string; op: 'in'; value: readonly ChatFactValue[] }
  | { fact: string; op: 'truthy' | 'falsy' }
  | { all: readonly ChatCondition[] }
  | { any: readonly ChatCondition[] }
  | { not: ChatCondition };

// =============================================================================
// Text
// =============================================================================

/** One interpolation value of a {@link ChatText}: a list feeds i18next's `list` formatter. */
export type ChatTextParam = string | number | readonly string[];

/**
 * Translatable text: an i18n key in the tenant's namespace (or `otherNamespace:key`, to quote an
 * app text such as an FAQ answer from its single source), with interpolation params. A list
 * param is formatted by the translation (`{{carriers, list(type: disjunction)}}`), in the
 * visitor's language. Renderers translate it (web: `t(key, { ...liveParams, ...params })`, the
 * widget's `params` prop holding the app's live values; voice: the same, then speech).
 */
export interface ChatText {
  key: string;
  /** Fixed values of this text; they win over the renderer's live params of the same name. */
  params?: Readonly<Record<string, ChatTextParam>>;
  /**
   * Shown only when the condition holds on the current facts. Applies to the lines of a node
   * (`text` of message, menu, action, ask and prompt nodes): the engine leaves out a line whose
   * condition is false when the node runs. Ignored on labels, placeholders and other texts.
   */
  when?: ChatCondition;
}

// =============================================================================
// Nodes
// =============================================================================

/** Fields shared by every node. */
interface ChatNodeBase {
  /** Answer level of this node. Default `L0` (resolve nodes must set it). */
  level?: ChatLevel;
}

/** Says one or more lines, then continues to `next` (or waits when there is none). */
export interface ChatMessageNode extends ChatNodeBase {
  kind: 'message';
  text: ChatText | readonly ChatText[];
  next?: string;
  /**
   * The message invites the visitor to type (e.g. "Write your question"): without `next`, the
   * conversation waits for typed text instead of being at its end (`state.atEnd` stays false, so
   * no satisfaction rating is asked yet). The typed text goes through the router as usual.
   */
  awaitsTyping?: boolean;
}

/** A button the visitor can press. */
export interface ChatChoice {
  /** Unique within its menu. Echoed in turn records. */
  id: string;
  label: ChatText;
  /** Shown only when the condition holds. */
  when?: ChatCondition;
  /** Node to run when chosen. */
  next: string;
  /** What this choice means, for routing typed text (defaults to the label). */
  intent?: ChatText;
}

/** Says optional text, offers buttons, waits for a choice. */
export interface ChatMenuNode extends ChatNodeBase {
  kind: 'menu';
  text?: ChatText | readonly ChatText[];
  choices: readonly ChatChoice[];
}

/** Runs an app action by name (open a sheet, open the cart, navigate), then continues. */
export interface ChatActionNode extends ChatNodeBase {
  kind: 'action';
  /** Key in the engine's `actions` registry. */
  action: string;
  payload?: Readonly<Record<string, ChatFactValue>>;
  /** Optional line said before the action runs. */
  text?: ChatText;
  next?: string;
}

/** One option of a single or multi field. */
export interface ChatAskOption {
  value: string;
  label: ChatText;
}

/** A question inside an ask node. */
export type ChatAskField =
  | {
      id: string;
      kind: 'single' | 'multi';
      label: ChatText;
      options: readonly ChatAskOption[];
      required?: boolean;
    }
  | {
      id: string;
      kind: 'text';
      label: ChatText;
      placeholder?: ChatText;
      /** Hard cap on characters, enforced by the engine. */
      maxLength: number;
      /** `email`: the engine accepts an e-mail address only (lead capture, follow-up); renderers use an e-mail input. */
      format?: 'email';
      required?: boolean;
    }
  | {
      id: string;
      /**
       * One picture: the renderer uploads it through the app (web widget `uploadImage`) and the
       * answer is the reference the app returned (URL or storage key, at most
       * {@link CHAT_IMAGE_REF_MAX} characters). Resolvers read the picture from that reference.
       */
      kind: 'image';
      label: ChatText;
      /** Accepted MIME types, e.g. `['image/jpeg', 'image/png', 'image/webp']`. */
      accept: readonly string[];
      /** Largest file accepted, in bytes (checked by the renderer before upload). */
      maxBytes: number;
      required?: boolean;
    };

/** Answers to one ask node: field id → value (multi: array; image: the app's reference). */
export type ChatAnswers = Readonly<Record<string, string | readonly string[]>>;

/** Asks guided questions (chips and/or free text), waits for a submit, then continues. */
export interface ChatAskNode extends ChatNodeBase {
  kind: 'ask';
  text?: ChatText | readonly ChatText[];
  fields: readonly ChatAskField[];
  submit: ChatText;
  next: string;
}

/**
 * Asks one question the visitor answers in their own words, in the conversation itself: no form,
 * the chat's typing field is the input. The next typed message is the answer
 * (`answers[nodeId][answer]`), never routed. Typing is open while the node waits, also where
 * `freeText` does not allow it and without a router.
 */
export interface ChatPromptNode extends ChatNodeBase {
  kind: 'prompt';
  text?: ChatText | readonly ChatText[];
  /** Key of the answer in `answers[nodeId]` (the resolvers read it). */
  answer: string;
  /** Typing-field placeholder: an example answer. */
  placeholder?: ChatText;
  /** Hard cap on characters, enforced by the engine. */
  maxLength: number;
  next: string;
}

/**
 * Calls an app resolver by name (algorithm, database lookup or model call).
 * The resolver returns outputs and may pick the next node.
 */
export interface ChatResolveNode extends ChatNodeBase {
  kind: 'resolve';
  /** Key in the engine's `resolvers` registry. */
  resolver: string;
  level: Exclude<ChatLevel, 'L0'>;
  /** Line shown while the resolver runs. */
  pending?: ChatText;
  /** Default next node when the resolver does not pick one. */
  next?: string;
  /** Node run when the resolver throws. */
  onError: string;
}

/** Any tree node. */
export type ChatNode =
  | ChatMessageNode
  | ChatMenuNode
  | ChatActionNode
  | ChatAskNode
  | ChatPromptNode
  | ChatResolveNode;

/** Node kind id. */
export type ChatNodeKind = ChatNode['kind'];

// =============================================================================
// Tree and tenant
// =============================================================================

/** Entry point: the first root whose condition holds starts the conversation. */
export interface ChatRoot {
  when?: ChatCondition;
  node: string;
}

/** A global intent typed text can reach from anywhere (not tied to the current menu). */
export interface ChatIntent {
  id: string;
  intent: ChatText;
  when?: ChatCondition;
  next: string;
}

/** Typed-text policy of a tree. Absent: buttons only. */
export interface ChatFreeText {
  /** Who may type (e.g. signed-in visitors only). */
  when: ChatCondition;
  /** Hard cap on characters per message. */
  maxLength: number;
  /**
   * Typed messages allowed per conversation (cost and abuse cap, e.g. for visitors who are not
   * signed in). Once reached, typing stops (`state.typingLimitReached`); buttons keep working and
   * a restart resets the count. Absent: no cap.
   */
  maxMessages?: number;
  /** Node run when the router finds no target. */
  fallback: string;
}

/** A complete decision tree. Plain JSON. */
export interface ChatTree {
  version: typeof CHAT_TREE_VERSION;
  /** Ordered; the last one usually has no condition. */
  roots: readonly ChatRoot[];
  nodes: Readonly<Record<string, ChatNode>>;
  intents?: readonly ChatIntent[];
  freeText?: ChatFreeText;
}

/**
 * Who the bot works for: its tree, i18n namespace and config. One tenant per app today;
 * a tenant store (several businesses on one engine) loads them by id later.
 */
export interface ChatTenant {
  id: string;
  /** i18n namespace every `ChatText.key` of this tenant resolves in. */
  namespace: string;
  tree: ChatTree;
  /** Tenant settings, readable by resolvers (tone, limits, ids). */
  config?: Readonly<Record<string, ChatFactValue>>;
  /**
   * Published version of the tree (`ChatTreeDocument.version`, set by `chatTenantFromDocument`).
   * The engine copies it on every turn record. Absent for a code-defined tenant.
   */
  treeVersion?: number;
}

/**
 * Per-tenant changes on top of a shared base tenant (shared knowledge + client overlay).
 * Nodes replace base nodes with the same id; `null` removes one.
 */
export interface ChatTenantOverlay {
  id: string;
  namespace?: string;
  roots?: readonly ChatRoot[];
  nodes?: Readonly<Record<string, ChatNode | null>>;
  intents?: readonly ChatIntent[];
  freeText?: ChatFreeText | null;
  config?: Readonly<Record<string, ChatFactValue>>;
}

// =============================================================================
// Published tree document
// =============================================================================

/**
 * Texts of a tenant namespace, as data: language → flat i18n key (`menu.title`) → text.
 * `{{placeholders}}` are filled at runtime from the `ChatText.params` (live values).
 */
export type ChatTreeMessages = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

/**
 * A tenant's tree with its texts, stored as one row (draft or published version): what the
 * visual editor edits and what an app runs instead of a code-defined tenant. Plain JSON.
 * The `messages` are the whole tenant namespace (tree copy and resolver texts): once a
 * document is published, it is that namespace's single source.
 *
 * @example
 * ```ts
 * const doc: ChatTreeDocument = {
 *   tenantId: 'shop',
 *   namespace: 'chatbot',
 *   version: 3,
 *   tree,
 *   messages: { en: { welcome: 'Hi {{name}}!' }, fr: { welcome: 'Bonjour {{name}} !' } },
 * };
 * ```
 */
export interface ChatTreeDocument {
  /** Tenant id (`ChatTenant.id`). */
  tenantId: string;
  /** i18n namespace the texts are registered in (`ChatTenant.namespace`). */
  namespace: string;
  /**
   * Publication number: each publish stores the next one (latest + 1). A draft keeps the version
   * it was edited from; `0` = never published (a new bot's empty start).
   */
  version: number;
  tree: ChatTree;
  messages: ChatTreeMessages;
  /** Tenant settings (`ChatTenant.config`). */
  config?: Readonly<Record<string, ChatFactValue>>;
  /**
   * The host contract the tree was written against (`ChatHostContract`, written by the editor
   * from `appConfig.ai.chatbot.contract`): every release carries it and the mounted host is
   * checked against it. Absent before the first save.
   */
  contract?: ChatHostContract;
}

// =============================================================================
// Outputs (channel-neutral)
// =============================================================================

/** A visible choice, already filtered by its condition. */
export interface ChatVisibleChoice {
  id: string;
  label: ChatText;
}

/**
 * What the bot (or the visitor) produced, independent of the channel.
 * Web renders it as bubbles, buttons and cards; voice speaks text and reads choices.
 */
export type ChatOutput =
  | { type: 'text'; text: ChatText }
  /** Verbatim text the visitor typed (never translated). */
  | { type: 'userText'; value: string }
  | { type: 'choices'; nodeId: string; choices: readonly ChatVisibleChoice[] }
  | {
      type: 'form';
      nodeId: string;
      fields: readonly ChatAskField[];
      submit: ChatText;
    }
  /** App-rendered results; `kind` selects the app's card renderer (e.g. `product`). */
  | {
      type: 'cards';
      kind: string;
      items: readonly Readonly<Record<string, unknown>>[];
    }
  | {
      type: 'action';
      action: string;
      payload?: Readonly<Record<string, ChatFactValue>>;
    }
  | { type: 'pending'; text?: ChatText }
  | { type: 'error'; text: ChatText };

// =============================================================================
// Cost and turn records
// =============================================================================

/** Cost of one model call inside a turn. */
export interface ChatCost {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Provider cost in USD. */
  usd: number;
}

/**
 * One step of a conversation, emitted by the engine (`onTurn`) for storage and metrics:
 * level, node, what the visitor did, what the bot showed, what it cost.
 */
export interface ChatTurnRecord {
  conversationId: string;
  tenantId: string;
  /** Tree version that produced the turn (`ChatTenant.treeVersion`); absent for a code-defined tenant. */
  treeVersion?: number;
  /** 1-based, increasing within the conversation. */
  seq: number;
  /** ISO timestamp. */
  at: string;
  channel: ChatChannel;
  actor: ChatActor;
  nodeId: string;
  level: ChatLevel;
  input?: {
    choiceId?: string;
    text?: string;
    answers?: ChatAnswers;
    /**
     * The visitor rated the whole conversation (CSAT, `engine.rateConversation`); latest wins.
     * `comment` is the optional free text left with the score (trimmed, 1 to
     * `CHAT_CSAT_COMMENT_MAX_LENGTH` characters).
     */
    csat?: { score: ChatCsatScore; comment?: string };
  };
  outputs?: readonly ChatOutput[];
  cost?: ChatCost;
  /**
   * Set on a bot turn whose node ends the conversation (a message or action with no `next`):
   * the statistics' "answered" outcome.
   */
  ended?: true;
}

/**
 * One message of a conversation's transcript (engine state, `ChatbotAPI.messages`).
 */
export interface ChatMessage {
  id: string;
  actor: ChatActor;
  /** Node that produced it (for user messages: the node the visitor answered). */
  nodeId: string;
  outputs: readonly ChatOutput[];
  /** ISO timestamp. */
  at: string;
  /**
   * Visitor messages only: set once the turn that recorded the message is saved (the engine's
   * `onTurn` returned a promise that resolved, or returned nothing). Renderers show it as a
   * tick (two once a bot message follows).
   */
  saved?: true;
  /**
   * Set on a bot message the engine posts itself to follow up a rating (it emits no turn):
   * `csat` the end rating question (answered by `rateConversation`), `csatComment` what went
   * wrong after a poor rating (answered by the next typed message, or `skipCsatComment`),
   * `thanks` the thanks closing a rating.
   */
  followUp?: ChatFollowUp;
}

/** What a bot follow-up message asks (see {@link ChatMessage.followUp}). */
export type ChatFollowUp =
  | { kind: 'csat' }
  | { kind: 'csatComment' }
  | { kind: 'thanks' };
