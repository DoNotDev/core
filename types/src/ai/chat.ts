// packages/core/types/src/ai/chat.ts

/**
 * @fileoverview Chatbot API (V2)
 * @description What a chat UI renders and does, over the headless chatbot store of
 * `@donotdev/ai`: the conversation as complete messages, one `loading` state, and the actions
 * (`useChatbot(key)`, the `useAuth` pattern; degraded: `DEGRADED_CHATBOT_API`, `useChatbotSafe`
 * in `@donotdev/ui`). Owner rule 2026-12-10: every bot turn is one complete `ChatMessage` (its
 * text, its titled buttons, its content, the open step or the summary in `live`), drawn whole
 * once ready; until then only `loading`. Everything the visitor may use comes from the server
 * (`ai/list`, results): no rule lives here.
 * Design: docs/plans/2026-12-09-ai-capabilities-v2.html (sections 2, 4, 8).
 *
 * @version 0.2.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import type { FeatureStatus } from '../common';
import type { Action, AIAskWhen, CapabilityResult, CardAction, RouteResult, TaskStatus } from './capability';

/** The visitor's rating of a bot answer: 👍 (`up`) or 👎 (`down`), through the `rate` capability. */
export const CHAT_RATINGS = ['up', 'down'] as const;

/** A rating of a bot answer. */
export type ChatRating = (typeof CHAT_RATINGS)[number];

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
 * Codes of the messages the store itself says (`ChatMessage.error`): no server text exists for
 * them. The widget renders each from its locale (`ai:chatbot.error.<code>`).
 * - `forbidden`: 403, the server refused the capability for this caller.
 * - `in-progress`: 409, the same [Envoyer] press is still running on the server.
 * - `key-reused`: 422, the press's key was already used with other input.
 * - `network`: no answer reached the store; the next [Envoyer] press retries with the same key.
 * - `server`: the server crashed or failed otherwise (or issues on fields no step asks: `text`
 *   holds them); a failure offers contact, and a read or a typed message its retry (`live.retry`).
 * - `invalid-limit`: too many invalid answers and router misses; the message offers contact.
 */
export const CHAT_ERROR = {
  FORBIDDEN: 'forbidden',
  IN_PROGRESS: 'in-progress',
  KEY_REUSED: 'key-reused',
  NETWORK: 'network',
  SERVER: 'server',
  INVALID_LIMIT: 'invalid-limit',
} as const;

/** One of {@link CHAT_ERROR}. */
export type ChatError = (typeof CHAT_ERROR)[keyof typeof CHAT_ERROR];

/**
 * Why the store refused a step's answer (typing comfort only: the server checks again). The
 * widget renders each from its locale (`ai:chatbot.invalid.<reason>`).
 */
export const CHAT_ANSWER_REASONS = [
  'required',
  'format',
  'pattern',
  'range',
  'length',
  'option',
  'file',
] as const;

/** One of {@link CHAT_ANSWER_REASONS}. */
export type ChatAnswerReason = (typeof CHAT_ANSWER_REASONS)[number];

/**
 * What a bot message shows besides its text: a capability's `structuredContent`, as validated
 * against its `outputSchema` on the server. Components render it by type (text, cards through the
 * app's renderers, links).
 */
export type ChatContent = Readonly<Record<string, unknown>> & {
  text?: string;
  /**
   * Cards drawn by the app's renderer of `kind`. `shown`: how many of `items` the chat window
   * shows, the first ones (1 to `AI_LIMITS.CARDS_MAX`); the result keeps every item for API and
   * MCP clients (the entity verb `search`: every eligible row, best first). Absent: every item, up
   * to `AI_LIMITS.CARDS_MAX`. `actions`: the buttons of every card (the table's `card.actions`,
   * those the caller may press, titled), each item's built from its row (`CardAction.fields`); the
   * app's renderer draws them.
   */
  cards?: {
    kind: string;
    items: readonly Readonly<Record<string, unknown>>[];
    shown?: number;
    actions?: readonly CardAction[];
  };
  /**
   * The group (a brand) of a `search` answer: the row its table's `group` field references
   * (`card`: `{ id, name, slug }`), drawn by the host's `group` renderer before the items.
   */
  group?: { id: string; label: string; card: Readonly<Record<string, unknown>> } | null;
  links?: readonly { title: string; url: string }[];
};

/**
 * One message of the conversation. Bot texts come from the server (rendered there in the
 * visitor's language); `error` is the store's own message, translated by the widget. A visitor's
 * press of a button or an option is their message too (`text`: the pressed title).
 */
export interface ChatMessage {
  id: string;
  actor: 'user' | 'bot';
  /** ISO time the store added it. */
  at: string;
  text?: string;
  content?: ChatContent;
  /**
   * Buttons the visitor may press (filtered by `when` on the server), each titled when the store
   * built the message (its own title, else its capability's), never afterwards.
   */
  actions?: readonly Action[];
  /** The capability that answered. */
  capability?: string;
  /** An approval task the visitor waits on. */
  task?: { taskId: string; ttlMs: number; status: TaskStatus };
  /**
   * Server turn number in this context: on a bot message, what the `rate` capability names; on a
   * visitor's message, set once the server logged it (the single delivery tick).
   */
  seq?: number;
  error?: ChatError;
  /** A visitor's press of a message's button: that message and the button's index. */
  pressed?: ChatPressSource;
  /**
   * The launcher's hint as the visitor saw it, opening the conversation (W8) in place of the
   * welcome: the bot's first message with its own buttons (`actions`), shown at once (already
   * read), never a server turn.
   */
  hint?: true;
  /**
   * The result of a completed write (the send is closed): the UI ends its text with « Anything
   * else? » (`ai:chatbot.followUp`), in the same bubble; its buttons are the result's follow-ups,
   * none: no buttons.
   */
  followUp?: true;
  /**
   * What the visitor answers now, built by the store with the message (never stored, never on a
   * past message): the open step, the summary before a write, or [Annuler]. A press here
   * names no message (no `ChatPress.from`): these buttons go once the turn moves on.
   */
  live?: ChatLiveTurn;
}

/**
 * The live part of a bot turn (`ChatMessage.live`). `step`: the open step, its question the
 * message's text; drawn as its choices (or the host's step component), [Passer] when optional.
 * `summary`: the answers before a write, each with its pencil, then [Envoyer]. `cancel`: [Annuler], which leaves the
 * step, the form, the summary or the conversation capability. `form`: every question of the
 * capability at once (`CapabilityCard.form`), then [Envoyer]. `retry`: [Réessayer], which sends the request
 * the server just failed again (a write is sent again from its summary).
 */
export interface ChatLiveTurn {
  step?: ChatStepView;
  summary?: readonly ChatSummaryLine[];
  form?: ChatFormView;
  cancel?: true;
  retry?: true;
}

/**
 * A capability asked as one form (`ChatLiveTurn.form`), as it stands now: the questions the answers
 * call for, in order (a refused one with its `invalid`), and the answers by field (a required
 * choice with one option left is answered; files as their references, `AIFileRef`).
 */
export interface ChatFormView {
  steps: readonly ChatStepView[];
  values: Readonly<Record<string, unknown>>;
  /** Its last [Envoyer] failed: the store's message, said next to the button too (the form hides the bubble above it). */
  failed?: Pick<ChatMessage, 'error' | 'text'>;
}

/** The message whose button a press came from, and the button's index in its `actions`. */
export interface ChatPressSource {
  messageId: string;
  index: number;
}

/**
 * A visitor's press: a button (action), a step option, [Passer], an answer given or changed on the
 * form (`fill`: its `files` as the references kept and the `File`s added), [Envoyer] (a summary's or
 * a form's) or [Réessayer].
 */
export type ChatPress =
  | { kind: 'action'; action: Action; from?: ChatPressSource }
  | { kind: 'option'; value: unknown }
  | { kind: 'skip' }
  | { kind: 'fill'; field: string; value: unknown }
  | { kind: 'submit' }
  | { kind: 'retry' };

/** One choice of a step (see {@link ChatStepView}). */
export interface ChatStepOption {
  value: unknown;
  title: string;
  when?: AIAskWhen;
}

/** One link shown under a form's question (`AI_LINKS_MARKER`), once the answers of `when` are given. */
export interface ChatStepLink {
  title: string;
  url: string;
  when?: AIAskWhen;
}

/**
 * One step: a field of the capability's input the store asks for, built from its JSON Schema
 * (elicitation subset). `min` / `max` bound the text length, the number, or the count of picked
 * options, by `kind`. `invalid` is the reason of the last refused answer: a
 * {@link ChatAnswerReason} from the store's check, or the server's issue message. A `files` step
 * (a file argument, `AI_FILE_MARKER`) takes up to `max` picked files of the types in `accept`, each
 * at most `maxSize` bytes, never typed: the widget draws the picker (camera, attach).
 * `when` (`AI_WHEN_MARKER`, on the step or an option): the earlier answers it needs; the
 * open step the store shows (`live.step`) holds only the options they leave. `requiredWhen`
 * (`AI_REQUIRED_WHEN_MARKER`): the earlier answers that make an optional step required.
 */
export interface ChatStepView {
  field: string;
  title: string;
  description?: string;
  kind: 'text' | 'number' | 'boolean' | 'enum' | 'multi' | 'files';
  format?: string;
  options?: readonly ChatStepOption[];
  when?: AIAskWhen;
  requiredWhen?: AIAskWhen;
  links?: readonly ChatStepLink[];
  required: boolean;
  min?: number;
  max?: number;
  pattern?: string;
  integer?: true;
  accept?: readonly string[];
  maxSize?: number;
  invalid?: string;
}

/**
 * One line of the summary shown before a write (`ChatLiveTurn.summary`): a field's title and its
 * answer, as text, with its step's `kind` and `format` (a text or number answer can be edited in
 * place) and `textMax`, the most characters of that answer typed (see `ChatbotAPI.textMax`).
 */
export interface ChatSummaryLine {
  field: string;
  title: string;
  value: string;
  kind: ChatStepView['kind'];
  format?: string;
  textMax: number;
}

/** One of the visitor's past conversations, as the `history` capability returns it. */
export interface ChatPastConversation {
  contextId: string;
  /** ISO instant of its first exchange. */
  startedAt: string;
  /** ISO instant of its latest exchange. */
  lastAt: string;
  /**
   * Every exchange in order: what the visitor said (or pressed), what the bot answered, the
   * turn's number (`seq`) and the visitor's rating of that answer.
   */
  messages: readonly {
    at: string;
    seq: number;
    text: string | null;
    reply: string | null;
    rating: ChatRating | null;
  }[];
}

/**
 * What the server sent back for one turn, as the client received it (without `_meta`: the turn's
 * own `seq`): a call's result or its error body (`{ error, code }`), or a route's result. Stored
 * with the turn (`ai_turns.message`) so a signed-in visitor's conversation is rebuilt as it was.
 */
export type ChatTurnMessage = CapabilityResult | RouteResult | { error: string; code: string };

/**
 * One stored turn of the conversation `ai/list` continues for a signed-in visitor
 * (`ListResult.turns`): what they said, what the server answered, the turn's number and their
 * rating of the answer. The store rebuilds its messages with the live builder.
 */
export interface ChatTurn {
  seq: number;
  /** ISO instant the server logged it. */
  at: string;
  /** What the visitor said: the typed text or the pressed button's label; null when the turn logged none. */
  text: string | null;
  /**
   * The capability called or routed to (an entity verb on a table: `"<verb>.<table>"`, the
   * name its switch and use go by); null for a router outcome.
   */
  capability: string | null;
  message: ChatTurnMessage;
  rating: ChatRating | null;
}

/**
 * What History shows (`ChatbotAPI.historyView`): the visitor's past conversations (`rows` null
 * while they are read, `failed` when the read failed), or one of them read-only with the visitor's
 * ratings of its answers by message id.
 */
export type ChatHistoryView =
  | { at: 'list'; rows: readonly ChatPastConversation[] | null; failed: boolean }
  | {
      at: 'past';
      contextId: string;
      messages: readonly ChatMessage[];
      ratings: Readonly<Record<string, ChatRating>>;
    };

/** History's actions (through the `history` capability): what it shows is `historyView`. */
export interface ChatbotHistory {
  /** Shows the list: the visitor's past conversations read again, the current one left out. */
  open(): Promise<void>;
  /** Shows one conversation of the list, read-only. */
  show(contextId: string): void;
  /** Back to the current conversation (a read still on its way is dropped). */
  close(): void;
  /**
   * Rates an answer (its turn) of the past conversation shown; `null` clears the rating. Shown
   * once recorded (a refusal is the store's error message).
   */
  rate(seq: number, value: ChatRating | null): Promise<void>;
}

/**
 * Dictation into the typing field (the window's microphone, on-device speech). `status`:
 * `checking` while on-device support is checked (the first press in a language), `installing`
 * while its language pack downloads, `listening` while the microphone is open. `support`: the
 * device's on-device support by language (BCP 47), checked once per language.
 */
export interface ChatDictation {
  status: 'idle' | 'checking' | 'installing' | 'listening';
  support: Readonly<Record<string, 'available' | 'downloadable' | 'downloading' | 'unavailable'>>;
}

/**
 * The bot's API (`useChatbot(key)`, `@donotdev/ai`; degraded: `DEGRADED_CHATBOT_API`,
 * `useChatbotSafe` in `@donotdev/ui`): everything a custom UI needs. One bot per app.
 */
export interface ChatbotAPI {
  /**
   * `initializing` until the server's first `list` answered; `ready` when the bot can talk;
   * `error` when that read failed, until a read answers (the next open or `retry`); `degraded`
   * when off or not installed.
   */
  status: FeatureStatus;
  /** True when `status` is `ready`. */
  isAvailable: boolean;
  /** The window is open (the overlay store's `isChatOpen`). */
  isOpen: boolean;
  /** Bot messages that arrived since the window was last closed (none before a first close). */
  unread: number;
  /**
   * The bot's next message is not ready (owner rule 2026-12-10): a request runs (a call, a route,
   * a rating, the list), a new bot message waits for its typing time (the human pace, owner
   * decision 2026-12-02), or nothing is on screen yet (the bot not unavailable: `status` `error`
   * has nothing coming). Draw the typing dots and nothing more of the turn; every control is off
   * but the typing field (only sending waits).
   */
  loading: boolean;
  /**
   * The conversation, oldest first, as complete messages: each bot turn whole (text, titled
   * buttons, content, its `live` step, summary or [Annuler]), shown once ready, never in
   * parts. A message that is not ready is not here yet (`loading`).
   */
  messages: readonly ChatMessage[];
  /**
   * Typing is open (routed text, a step's answer, or a conversation message), as the visitor sees
   * it: while `loading` it keeps the value on screen (no flicker on every turn), then follows the
   * turn shown.
   */
  canType: boolean;
  /**
   * Most characters of one typed message: the open text step's own `maxLength` (a report's text:
   * `AI_LIMITS.REPORT_TEXT_MAX`), else the server's cap (`list` settings `textMax`), else
   * `AI_LIMITS.TEXT_MAX` before the first list.
   */
  textMax: number;
  /**
   * The conversation reached its typed-message cap (the server's `sessionCap`): typing is closed
   * until a new conversation, and the widget says so.
   */
  limitReached: boolean;
  /** The conversation's context id (server-issued), or null before the first list. */
  conversationId: string | null;
  /** The visitor's 👍 / 👎 by message id, once the server recorded them. */
  ratings: Readonly<Record<string, ChatRating>>;
  /** History's actions when the server lists the `history` capability, else null. */
  history: ChatbotHistory | null;
  /** What History shows, null for the current conversation (always null without `history`). */
  historyView: ChatHistoryView | null;
  /**
   * The last message the visitor saw at the bottom of the log, null before: the window counts the
   * bot's messages after it on its scroll-to-bottom button.
   */
  seen: string | null;
  /** Answered messages whose buttons the pencil of their press brought back (ids). */
  reopened: readonly string[];
  /** Dictation into the typing field: the device's support and the microphone's state. */
  dictation: ChatDictation;
  /** Opens the window (the store reads what this caller may use now). */
  open: () => void;
  /** Closes the window (the conversation is kept). */
  close: () => void;
  /** Opens or closes the window. */
  toggle: () => void;
  /** Typed text: the open step's answer, the conversation's next message, or routed by the server. */
  send: (text: string) => Promise<void>;
  /** A press: a button, a step option, [Passer], an answer on the form or [Envoyer]. */
  choose: (choice: ChatPress) => Promise<void>;
  /**
   * The pencil of a summary line: without `text`, reopens that field's step; with `text`, the
   * line edited in place: the new answer, checked like a typed one (refused: the step reopens
   * with the reason). Either way the next [Envoyer] takes a new idempotency key.
   */
  edit: (field: string, text?: string) => Promise<void>;
  /** [Annuler]: leaves the step, the summary or the conversation capability. */
  cancel: () => void;
  /** « New conversation »: a new context, the welcome again. */
  restart: () => Promise<void>;
  /** Rates a bot message (one the server numbered, `seq`); `null` clears the rating. */
  rate: (messageId: string, value: ChatRating | null) => Promise<void>;
  /** The visitor saw the log's bottom, `messageId` its last message (`seen`). */
  see: (messageId: string) => void;
  /** The pencil of a press: its message's buttons back (`reopened`) until one is pressed. */
  reopen: (messageId: string) => void;
  /** Dictation's new state, and the support just checked in a language (merged into `support`). */
  setDictation: (
    status: ChatDictation['status'],
    support?: ChatDictation['support']
  ) => void;
  /** The unavailable bot's retry (`status` `error`): reads what this caller may use again. */
  retry: () => Promise<void>;
}

/**
 * The bot's entry in the app config (`appConfig.ai.chatbot`). Set, with `@donotdev/ai`
 * installed: the framework mounts the bot on every page (lazy chunk, nothing on the server).
 * Absent: nothing is mounted, no chunk is loaded. What the bot offers, to whom, is the server's
 * (`defineAI` behind the `ai` function); the admin screens need no entry here.
 */
export interface AIChatbotConfig {
  /** Bot id: the `bot` of the server's `defineAI` (its contexts, turns and settings). */
  bot: string;
  /**
   * What visitors get. `'widget'` (default): the framework's launcher and window.
   * `'headless'`: the bot runs, the app renders its own UI with `useChatbot`. `'none'`: no visitor
   * bot in this app (an admin-only app).
   */
  ui?: 'widget' | 'headless' | 'none';
}
