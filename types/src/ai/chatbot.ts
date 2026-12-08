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
import type { AITierId } from './constants';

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
 * Scores of the former end rating (CSAT, the three reply buttons 😞 😐 😊), worst to best. Removed
 * 2026-12-04 (replaced by the 👍 / 👎 rating of the latest answer, {@link ChatRating}): stored turns
 * may still carry one (`ChatTurnRecord.input.csat`), parsed as history, never written.
 */
export const CHAT_CSAT_SCORES = [1, 2, 3] as const;

/** A score of the former end rating (stored turns only). */
export type ChatCsatScore = (typeof CHAT_CSAT_SCORES)[number];

/**
 * The visitor's rating of a bot answer: 👍 (`up`) or 👎 (`down`), on any answer of the
 * conversation, earlier visits included (`engine.rate`; owner decisions 2026-12-04 D4,
 * 2026-12-05 D8). Changeable; `null` in a turn clears it.
 */
export const CHAT_RATINGS = ['up', 'down'] as const;

/** A rating of a bot answer. */
export type ChatRating = (typeof CHAT_RATINGS)[number];

/**
 * Wordings of one line, at most: its `key` and up to two `alt` keys ({@link ChatText.alt}). The
 * engine says one of them, never the same one twice in a row.
 */
export const CHAT_TEXT_WORDINGS_MAX = 3;

/**
 * Past conversations a signed-in visitor's History lists, at most (the newest; the current
 * conversation is not one of them).
 */
export const CHAT_HISTORY_CONVERSATIONS_MAX = 5;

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

/** Current tree format version. */
export const CHAT_TREE_VERSION = 1;

/**
 * Intents the framework gives every tree that takes typed text (`ChatTree.freeText`, a `prompt` or
 * a `propose` step; owner decision 2026-12-08). The router reads each one's meaning from the
 * framework (`ai:chatbot.intents.<id>`, in every framework language); a tree intent may not take
 * one of these ids (`reservedIntent`). `greeting` runs the visitor's welcome step again; the others
 * say their reply ({@link CHAT_REPLIES}) and leave the visitor where they were: `contact` says
 * `replies.contact` and shows the hand-over button ({@link CHAT_CONTACT_NODE}), never runs it.
 * `faq` is a candidate only in a tree that turns its knowledge on (`ChatTree.knowledge`): the
 * bot's FAQ entry matching the question, verbatim, else the `outOfScope` reply.
 */
export const CHAT_RESERVED_INTENTS = [
  'greeting',
  'goodbye',
  'thanks',
  'isAI',
  'joke',
  'contact',
  'faq',
] as const;

/**
 * The engine's hand-over step, the only one (owner 2026-12-08): it runs the host's hand-over
 * action (`ChatContractAction.handoff`) when the visitor presses a button leading straight to it
 * (a menu reply whose `next` is this id, or the engine's hand-over button); reached any other way
 * (the reserved `contact` intent) it shows `replies.contact` and that button. A tree offers the
 * hand-over with a reply whose `next` is this id; a tree step running a hand-over action is
 * refused (`handoffNode`).
 */
export const CHAT_CONTACT_NODE = '@contact';

/**
 * Key of a generated reply's text output (a `generate` step's): its words are `rendered`, the
 * only copy, never translated from the key.
 */
export const CHAT_GENERATED_TEXT_KEY = 'ai:chatbot.generated';

/**
 * Key of a knowledge answer's text output (the reserved `faq` intent's): its words are
 * `rendered`, the matched entry's answer verbatim, never translated from the key.
 */
export const CHAT_KNOWLEDGE_TEXT_KEY = 'ai:chatbot.knowledge';

/** A framework-reserved intent ({@link CHAT_RESERVED_INTENTS}). */
export type ChatReservedIntent = (typeof CHAT_RESERVED_INTENTS)[number];

/**
 * The engine's replies to typed text a tree may reword (`ChatTree.replies`): the router outcomes
 * `outOfScope` (a real question nothing covers: its lines and the hand-over button) and `unclear`
 * (a message that cannot be understood), and the reserved intents that say lines: `goodbye`,
 * `thanks`, `isAI` (then the tree's `scope`), `joke` (then « Otherwise, I can help you with: » and
 * the `scope`), `contact` (its line and the hand-over button), and `contactButton`: the title of
 * every hand-over button (one line; framework `ai:chatbot.recovery.contact`). The others have
 * framework lines `ai:chatbot.replies.<id>` (every framework language); none moves the visitor.
 */
export const CHAT_REPLIES = [
  'outOfScope',
  'unclear',
  'goodbye',
  'thanks',
  'isAI',
  'joke',
  'contact',
  'contactButton',
] as const;

/** An engine reply a tree may reword ({@link CHAT_REPLIES}). */
export type ChatReplyId = (typeof CHAT_REPLIES)[number];

/**
 * Live value every bot text is translated with, set by the bot itself: the app's name
 * (`appConfig.app.name`), e.g. in the framework's `isAI` reply (« Yes, I am {{app}}'s AI
 * assistant. »). A contract may not declare a live value of that name (`contractReserved`).
 */
export const CHAT_APP_PARAM = 'app';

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
 * The bot's audiences, lowest first (owner model 2026-12-06). Each level sees its own
 * content and everything below. `public` is everyone; the app maps the others to page-access
 * rules (`ChatHostContract.audiences`); a level it does not map is not used. The visitor's level is
 * the highest used level whose rule they pass (`can.navigate`, `@donotdev/auth`).
 */
export const CHAT_AUDIENCES = ['public', 'customer', 'pro', 'staff'] as const;

/** One bot audience ({@link CHAT_AUDIENCES}). */
export type ChatAudience = (typeof CHAT_AUDIENCES)[number];

/**
 * Facts a published bot sets itself from the visitor's session. A host contract may not declare
 * them. `audience`: the audience of the release the visitor reads ({@link CHAT_AUDIENCES}).
 * Fixed per release at publish: the tree is cut once per used level, row-level security serves a
 * level's release only to visitors who pass its rule, so a condition on `audience` (`{ fact:
 * 'audience', op: 'in', value: ['pro', 'staff'] }`) is enforced by the database.
 */
export const CHATBOT_SESSION_FACTS = {
  AUDIENCE: 'audience',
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
   * (`text` of message, menu, action, prompt and propose nodes): the engine leaves out a line whose
   * condition is false when the node runs. Ignored on labels, placeholders and other texts.
   */
  when?: ChatCondition;
  /**
   * Other wordings of the same line: 1 or 2 more keys (same namespace rules as `key`), at most
   * {@link CHAT_TEXT_WORDINGS_MAX} wordings in all, each with its text in every language. When
   * the engine says the line, it picks one of `[key, ...alt]` at random that this conversation
   * has not shown yet; once all were shown, any but the last one shown. The output carries the
   * chosen key and no `alt`. Applies to the lines a step says (node lines, a lookup's pending
   * line, the text outputs of a lookup); not allowed on labels, placeholders and other texts
   * (`validateTree`: `altNotAllowed`).
   */
  alt?: readonly string[];
}

// =============================================================================
// Nodes
// =============================================================================

/** Fields shared by every node. */
interface ChatNodeBase {
  /** Answer level of this node. Default `L0` (resolve nodes must set it). */
  level?: ChatLevel;
}

/**
 * Says one or more lines, then continues to `next`. Without `next` the branch is over and the
 * conversation waits: the conversation never ends, menus above stay tappable and typing stays
 * open where the tree allows it.
 */
export interface ChatMessageNode extends ChatNodeBase {
  kind: 'message';
  text: ChatText | readonly ChatText[];
  next?: string;
}

/** A button the visitor can press. */
export interface ChatChoice {
  /** Unique within its menu. Echoed in turn records. */
  id: string;
  /**
   * The button's title. Required, except on the hand-over reply (`next` {@link CHAT_CONTACT_NODE}),
   * which has none of its own: it shows `replies.contactButton` like every hand-over button
   * (`choiceLabel`, `contactChoiceLabel`).
   */
  label?: ChatText;
  /** Shown only when the condition holds. */
  when?: ChatCondition;
  /** Node to run when chosen: a tree node, or {@link CHAT_CONTACT_NODE} (the hand-over). */
  next: string;
}

/** Says optional text, offers buttons, waits for a choice. */
export interface ChatMenuNode extends ChatNodeBase {
  kind: 'menu';
  text?: ChatText | readonly ChatText[];
  choices: readonly ChatChoice[];
}

/**
 * Runs an app action by name (open a sheet, open the cart, navigate), then continues. It runs only
 * when the visitor presses the button leading straight to it (a menu reply whose `next` is this
 * step, or the button the engine shows for it); reached any other way, the engine shows its line
 * and that button instead (owner 2026-12-08).
 */
export interface ChatActionNode extends ChatNodeBase {
  kind: 'action';
  /** Key in the engine's `actions` registry. */
  action: string;
  payload?: Readonly<Record<string, ChatFactValue>>;
  /** Optional line said before the action runs. */
  text?: ChatText;
  /**
   * Title of the button the engine shows for this step (its offer, when the step is reached
   * other than by a press of a button leading straight to it); absent: the contract action's.
   */
  label?: ChatText;
  next?: string;
}

/**
 * Typed answers collected by a step, by key: a `prompt`'s answer (`{ [answer]: text }`), a
 * `propose` step's descriptions (`{ first, latest }`).
 */
export type ChatAnswers = Readonly<Record<string, string | readonly string[]>>;

/**
 * Asks one question the visitor answers in their own words, in the conversation itself: the
 * chat's typing field is the input (at most `CHAT_ROUTE.TEXT_MAX` characters). Every typed
 * message while the node waits is routed (the step's own candidate `step:<nodeId>` with the node's
 * `intent`): on topic (the step itself, or a candidate leading back to it) is the answer
 * (`answers[nodeId][answer]`), then `next` runs; another topic runs that topic; the engine's
 * replies (out of scope, unclear, abuse, a reserved intent's) leave the question waiting. Typing is open
 * while the node waits, also where `freeText` does not allow it; the engine needs its router.
 */
export interface ChatPromptNode extends ChatNodeBase {
  kind: 'prompt';
  text?: ChatText | readonly ChatText[];
  /** Key of the answer in `answers[nodeId]` (the resolvers read it). */
  answer: string;
  /** Typing-field placeholder: an example answer. */
  placeholder?: ChatText;
  /**
   * What an answer to the question looks like, for routing typed text (`step:<nodeId>`), in
   * the visitor's language like other intents (« a description of the shop's clients: their
   * skin, age, what they come for »). Required: a tree whose prompt has none does not publish
   * (`promptIntent`).
   */
  intent: ChatText;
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
  /** Node run when the resolver throws; absent: the tree's `fallback`. */
  onError?: string;
}

/**
 * Scored proposals: asks what the visitor looks for, waits for their typed description and
 * answers with the items of a contract source that fit it (`chatbot-propose`, one Jev request
 * scoring every item), best first. Every typed message while the step waits is routed (the step's
 * own candidate `step:<nodeId>` with the step's `intent`): on topic runs the search, another topic
 * leaves the step, the engine's replies (out of scope, unclear, abuse, a reserved intent's) leave
 * the step waiting. A new request after results re-runs the search with the first
 * description and the latest message (`answers[nodeId] = { first, latest }`). Typing stays open
 * while it waits, even without `freeText` (at most `CHAT_ROUTE.TEXT_MAX` characters a message).
 * Every line takes `alt` wordings.
 */
export interface ChatProposeNode extends ChatNodeBase {
  kind: 'propose';
  /** Contract source (`ChatHostContract.sources[].name`) whose items are scored. */
  source: string;
  /** The question, e.g. « Parlez-moi de vos clientes : que viennent-elles chercher chez vous ? » */
  text?: ChatText | readonly ChatText[];
  /** Typing-field placeholder: an example description. */
  placeholder?: ChatText;
  /** What a search here means, for routing typed text (`step:<nodeId>`). */
  intent: ChatText;
  /** Fit level an item must reach, 0-4 (`CHAT_PROPOSE.FIT_LEVELS`), default 2 (acceptable). */
  cut?: number;
  /** Most items shown, 1 to `CHAT_CARDS_MAX`, default 3. */
  max?: number;
  /** Line before the best group's card; `{{group}}` is its label. Without it no group shows. */
  groupText?: ChatText;
  /** Line before the items; `{{count}}` is how many (plural keys). */
  results: ChatText;
  /** Line after the items (typing stays open: a new request re-runs the search). */
  followUp: ChatText;
  /** Nothing reaches the cut. */
  none: ChatText;
  /** Run after `none` (e.g. a menu with a hand-over); absent: the step keeps waiting. */
  noneNext?: string;
  /** Line shown while the search runs. */
  pending?: ChatText;
  /** Node run when the search fails; absent: the tree's `fallback`. */
  onError?: string;
  level: 'L3';
}

/**
 * Freestyle answer (owner 2026-12-08: free text → intent → template or freestyle): the model
 * writes the reply to the visitor's typed message from the step's `sources` only, in the
 * visitor's language (the app's `chatbot-generate` function, `CHAT_GENERATE`). Reached only from
 * typed text routed to it (a tree intent's `next`; a button, a `next` or a welcome step leading to
 * it is refused: `generateFromButton`). The reply is checked before it is shown (only the
 * sources, no promise, no action claimed, the visitor's language); a refused or failed reply is
 * never shown and the conversation goes to `onError`, else the tree's `fallback`.
 */
export interface ChatGenerateNode extends ChatNodeBase {
  kind: 'generate';
  /** The model's role, tone and limits, in the tree's texts (rendered in the visitor's language). */
  instructions: readonly ChatText[];
  /**
   * Tree text keys: the only knowledge the model may use, rendered in the visitor's language with
   * the live params, like any line.
   */
  sources: readonly string[];
  /** Model tier (`AI_TIERS`): the app maps it to a model (`AIAppConfig.tiers`). */
  tier: AITierId;
  /** Most tokens of the reply; the function's cap (`CHAT_GENERATE.MAX_TOKENS`) wins over it. */
  maxTokens?: number;
  /** Node run when the reply is refused or the call fails; absent: the tree's `fallback`. */
  onError?: string;
  next?: string;
  /** Always `L3` (a model call). */
  level?: 'L3';
}

/** Any tree node. */
export type ChatNode =
  | ChatMessageNode
  | ChatMenuNode
  | ChatActionNode
  | ChatPromptNode
  | ChatResolveNode
  | ChatProposeNode
  | ChatGenerateNode;

/** Node kind id. */
export type ChatNodeKind = ChatNode['kind'];

// =============================================================================
// Tree and tenant
// =============================================================================

/**
 * The welcome step of each level (owner 2026-12-08), keyed by {@link CHAT_AUDIENCES}: a visitor
 * starts on their level's entry, else on the nearest lower level's (`chatWelcomeNode`). Variants
 * within a level are lines with `when` in that step, never more welcome steps. The `greeting`
 * intent replays it; an app's explicit start node (a teaser) still wins at start.
 */
export type ChatWelcome = Readonly<Partial<Record<ChatAudience, string>>>;

/**
 * A global intent typed text can reach from anywhere (not tied to the current menu). Its `id` is
 * never one of {@link CHAT_RESERVED_INTENTS} (`reservedIntent`).
 */
export interface ChatIntent {
  id: string;
  /** What the intent means, for the router (not shown to the visitor). */
  intent: ChatText;
  when?: ChatCondition;
  next: string;
}

/**
 * Typed-text policy of a tree, outside a waiting `prompt` or `propose` step (those are always open
 * to typing). Absent: buttons only. A message is at most `CHAT_ROUTE.TEXT_MAX` characters (the
 * framework's limit, for every typed text). What a typed message does is the framework's (another
 * topic, on topic, a reserved intent, out of scope, unclear, abuse); the tree sets no fallback
 * node, only its `scope` and the wording of the replies (`ChatTree.replies`).
 */
export interface ChatFreeText {
  /** Who may type (e.g. signed-in visitors only). */
  when: ChatCondition;
  /**
   * Typed messages allowed per conversation (cost and abuse cap, e.g. for visitors who are not
   * signed in). Once reached, typing stops (`state.typingLimitReached`); buttons keep working and
   * a restart resets the count. Absent: no cap.
   */
  maxMessages?: number;
}

/** A complete decision tree. Plain JSON. */
export interface ChatTree {
  version: typeof CHAT_TREE_VERSION;
  /** The welcome step of each level; every level the bot uses resolves to one. */
  welcome: ChatWelcome;
  nodes: Readonly<Record<string, ChatNode>>;
  intents?: readonly ChatIntent[];
  freeText?: ChatFreeText;
  /**
   * What the bot does, one line each (« Follow your orders »), each with its `when` so every
   * audience reads its own list: said after the `isAI` and `joke` replies. Required when the tree
   * takes typed text (`noScope`).
   */
  scope?: readonly ChatText[];
  /**
   * The tree's own lines for the engine's replies ({@link CHAT_REPLIES}), each with its text in
   * every language of the tree; a reply absent here says the framework's lines.
   */
  replies?: Readonly<Partial<Record<ChatReplyId, readonly ChatText[]>>>;
  /**
   * Where the conversation goes when it has nowhere to go (owner 2026-12-08): a jump to a step the
   * tree does not have, a `generate`, `resolve` or `propose` step that fails without `onError`, a
   * blocked visitor. A node of the tree, never an action step (`fallbackAction`); absent: the
   * hand-over ({@link CHAT_CONTACT_NODE}'s offer). The reserved `contact` intent always goes to
   * the hand-over.
   */
  fallback?: string;
  /**
   * Answer typed questions from the bot's knowledge base (owner 2026-12-08): the reserved `faq`
   * intent becomes a candidate; a question it routes to gets the matching entry's answer
   * verbatim (`chatbot-faq`), else the `outOfScope` reply. Needs typing (`knowledgeTyping`).
   */
  knowledge?: boolean;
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
  welcome?: ChatWelcome;
  nodes?: Readonly<Record<string, ChatNode | null>>;
  intents?: readonly ChatIntent[];
  freeText?: ChatFreeText | null;
  scope?: readonly ChatText[];
  replies?: ChatTree['replies'];
  fallback?: string;
  knowledge?: boolean;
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

/**
 * A text an output shows: its key (and params) and, on a stored turn, `rendered`.
 */
export interface ChatOutputText extends ChatText {
  /**
   * The text verbatim as the visitor saw it: their language, that moment's param values. Every
   * turn the widget stores carries it on each displayed text (`text`, `error`, the `pending`
   * line, each `choices` label; a pick's tapped label), so a stored conversation reads the same
   * everywhere: continued after a sign-in or an audience change, in History, in the admin view,
   * whatever the tree became. A stored text without it (stored before 2026-12-08) shows
   * `ai:chatbot.history.unavailable`. Live texts have none: they render from `key`.
   */
  rendered?: string;
}

/** A visible choice, already filtered by its condition. */
export interface ChatVisibleChoice {
  id: string;
  label: ChatOutputText;
}

/**
 * What the bot (or the visitor) produced, independent of the channel.
 * Web renders it as bubbles, buttons and cards; voice speaks text and reads choices.
 */
export type ChatOutput =
  | { type: 'text'; text: ChatOutputText }
  /** Verbatim text the visitor typed (never translated). */
  | { type: 'userText'; value: string }
  | { type: 'choices'; nodeId: string; choices: readonly ChatVisibleChoice[] }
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
  | { type: 'pending'; text?: ChatOutputText }
  | { type: 'error'; text: ChatOutputText };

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
 * How the router read one typed message, stored on the visitor's turn (`input.route`) for review.
 */
export interface ChatRouting {
  /**
   * The router's answer: a candidate id (`step:…`, `intent:…`, e.g. `intent:thanks`)
   * or a reserved outcome (`CHAT_ROUTE.OUT_OF_SCOPE`, `UNCLEAR`, `ABUSE`, `BLOCKED`).
   */
  target: string;
  /**
   * The model's confidence (0-1) in the answer it chose. Under `CHAT_ROUTE.MIN_CONFIDENCE` the
   * target is `outOfScope` and this is the model's (low) confidence in its own choice. `null` for
   * `BLOCKED`: the server's decision, not a model answer.
   */
  confidence: number | null;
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
    /** A typed message: how the router read it (stored in the `input` JSON, no column). */
    route?: ChatRouting;
    /**
     * A `generate` step's bot turn whose reply the check refused: that reply, never shown, kept
     * for admin review (in the `input` JSON, no column).
     */
    refused?: string;
    /**
     * The visitor rated a bot answer (`engine.rate`): 👍 `up`, 👎 `down`, or `null` (the rating
     * cleared). The turn's `nodeId` is the rated answer's node; `ratedSeq` (and
     * `ratedConversationId` for an earlier visit's answer) names the rated bot turn. A later
     * rating of the same answer replaces it (statistics count the latest per rated turn). Level
     * `L0`, no outputs.
     */
    rating?: ChatRating | null;
    /** `seq` of the rated bot turn (set with `rating`). */
    ratedSeq?: number;
    /**
     * The visit (`conversationId`) of the rated bot turn, when it is not this turn's own (an
     * answer of an earlier visit still on screen, or of a past conversation the visitor opened
     * from History: `engine.rateStored`).
     */
    ratedConversationId?: string;
    /**
     * The former end rating (CSAT, removed 2026-12-04): turns stored before then may carry it;
     * it is parsed and shown as history, never written and never counted in the ratings.
     */
    csat?: { score: ChatCsatScore; comment?: string };
  };
  /**
   * What the turn showed: a bot turn's outputs, a pick's tapped label (`text`), a typed text
   * (`userText`). Stored with each displayed text verbatim (`ChatOutputText.rendered`): ids stay
   * the source of truth for anything actionable (a reply acts on its `id`).
   */
  outputs?: readonly ChatOutput[];
  cost?: ChatCost;
  /**
   * Former flag of a bot turn whose node ended the conversation; no longer written (a
   * conversation never ends, owner 2026-12-04). Stored turns may carry it; nothing reads it.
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
   * `seq` of the turn that recorded the message (`ChatTurnRecord.seq`); absent until its turn
   * is emitted (a lookup's pending message). A rating names the rated bot message by it.
   */
  seq?: number;
  /**
   * The visit (`ChatTurnRecord.conversationId`) whose turn recorded the message, set with `seq`:
   * a transcript spans visits (they rotate after inactivity), and a rating names the rated
   * answer's visit when it is not the current one.
   */
  conversationId?: string;
  /**
   * Messages redrawn from stored turns only (`chatMessagesFromTurns`): the visitor's stored
   * rating of this answer (a past conversation shown read-only). A resumed conversation's
   * ratings are in the engine's `state.ratings` instead.
   */
  rating?: ChatRating;
  /**
   * Visitor messages of a menu pick (`engine.choose`): the picked choice's id (`nodeId` is the
   * menu node). Renderers draw no bubble for it: the pick shows as a mark on the menu's reply.
   */
  choiceId?: string;
  /**
   * Visitor messages of a menu pick: the id of the menu message the reply was pressed on, when
   * the renderer named it (`engine.choose(choiceId, nodeId, messageId)`). A menu node shown twice
   * (the welcome step again after « Anything else? ») keeps each pick on its own copy. Absent (older
   * transcripts, stored turns, headless picks): the latest earlier message of the node that
   * showed the reply.
   */
  menuMessageId?: string;
}
