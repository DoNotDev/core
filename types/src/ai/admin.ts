// packages/core/types/src/ai/admin.ts

/**
 * @fileoverview The bot console's wire contract: what each admin read and write takes and returns
 * @description One definition of the inputs and outputs of the bot's management, shared by the
 * server, whose Valibot schemas (`functions/src/shared/ai/admin`, `functions/src/shared/ai/builtins`)
 * are checked against these types at compile time (a drift on either side fails the typecheck),
 * and every client (the bot console of `@donotdev/templates`, an app's own screens):
 * - the operations of the admin function ({@link AI_ADMIN_FUNCTION}, {@link AI_ADMIN_OPERATIONS}:
 *   `botSettingsPublish`, `botSettingsRestore`, `approve` / `refuse`, `reportReply`,
 *   `unansweredHandled`, `faqSync`, `stats`, `botCapabilities`, `botTexts`, `botScript`), the admin role
 *   checked by the server;
 * - the rows the console reads and edits through the generated CRUD of the `ai_*` entities
 *   (`@donotdev/ai/entities`): the bot's settings, faq entries, reports, versions, turns, tasks
 *   waiting for approval, and the conversations view.
 * None of them is a capability: the capabilities are the public API for the app's users, with
 * their rights; the admin manages the bot's capabilities through these.
 * Inputs are what a client sends (a field with a server default is optional), outputs what the
 * server returns, as JSON: arrays and records as parsed. Instants are ISO 8601 strings, ids UUIDs.
 * The lists page like a CRUD list ({@link PagedInput} in, {@link Paged} out).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import { AI_FAQ_FEEDERS } from './capability';
import type {
  Action,
  AIEntityVerb,
  AIFaqFeeder,
  AIReportKind,
  FactValue,
  JsonSchema,
  RouterOutcome,
  TaskStatus,
} from './capability';
import type { ChatRating, ChatTurnMessage } from './chat';
import type { PrivateFileAsset } from '../crud/schemas';

// =============================================================================
// Enumerations
// =============================================================================

/** Approval modes of a capability: `auto` runs it, `manual` returns a task an approver settles. */
export const AI_APPROVAL_MODES = ['auto', 'manual'] as const;

/** An approval mode ({@link AI_APPROVAL_MODES}). */
export type ApprovalMode = (typeof AI_APPROVAL_MODES)[number];

/**
 * Where a capability's effective approval mode comes from: its code (`approval.default`, else
 * automatic) or the editor's setting (`BotSettings.approval`), which wins.
 */
export const AI_APPROVAL_SOURCES = ['code', 'editor'] as const;

/** Where an approval mode comes from ({@link AI_APPROVAL_SOURCES}). */
export type ApprovalSource = (typeof AI_APPROVAL_SOURCES)[number];

/**
 * Who wrote a capability: the framework (a built-in, an entity verb) or the app (its own
 * capabilities and browser buttons). The console groups the capabilities by it.
 */
export const AI_CAPABILITY_ORIGINS = ['framework', 'app'] as const;

/** A capability's writer ({@link AI_CAPABILITY_ORIGINS}). */
export type CapabilityOrigin = (typeof AI_CAPABILITY_ORIGINS)[number];

/** States of a report: waiting for a reply, or replied (`reportReply`). */
export const AI_REPORT_STATUSES = ['open', 'replied'] as const;

/** A report's state ({@link AI_REPORT_STATUSES}). */
export type AIReportStatus = (typeof AI_REPORT_STATUSES)[number];

/** Kinds of logged turn: a capability call, or a typed text the router answered. */
export const AI_TURN_KINDS = ['call', 'route'] as const;

/** A logged turn's kind ({@link AI_TURN_KINDS}). */
export type AITurnKind = (typeof AI_TURN_KINDS)[number];

/** How a call ended (`CapabilityResult.resultType`): done, choices asked, an approval task. */
export const AI_RESULT_TYPES = ['complete', 'input_required', 'task'] as const;

/** How a call ended ({@link AI_RESULT_TYPES}). */
export type AIResultType = (typeof AI_RESULT_TYPES)[number];

/**
 * Why a script button leads nowhere: its capability is not the app's, or is API and MCP only
 * (`api`: never pressed in the chat), or its faq entry does not exist.
 */
export const AI_BROKEN_TARGETS = ['capability', 'api', 'entry'] as const;

/** Why a button leads nowhere ({@link AI_BROKEN_TARGETS}). */
export type BrokenTarget = (typeof AI_BROKEN_TARGETS)[number];

/** Who feeds a faq entry of the script: the app's code (live entries, never stored), else a stored entry's feeder. */
export const AI_ENTRY_FEEDERS = ['app', ...AI_FAQ_FEEDERS] as const;

/** Who feeds a faq entry ({@link AI_ENTRY_FEEDERS}). */
export type EntryFeeder = (typeof AI_ENTRY_FEEDERS)[number];

/** The settings layers an editor's override sits in. */
export const AI_SETTINGS_LAYERS = ['draft', 'published'] as const;

/** A settings layer ({@link AI_SETTINGS_LAYERS}). */
export type SettingsLayer = (typeof AI_SETTINGS_LAYERS)[number];

// =============================================================================
// The admin function
// =============================================================================

/**
 * The deployed admin function of the bot: its operations are its paths
 * (`POST ai-admin/<operation>`), each for the app's admins only (the session's CRUD role,
 * checked by the server). Separate from the `ai` function (`AI_ROUTE.FUNCTION`), the public API
 * of the capabilities: nothing here is a capability, listed, routed or exposed to agents.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export const AI_ADMIN_FUNCTION = 'ai-admin';

/**
 * The operations of the admin function ({@link AI_ADMIN_FUNCTION}). Body
 * `{ language, arguments }` ({@link AIAdminCall}); a write also takes an `Idempotency-Key`. Each
 * answers like a capability call (`CapabilityResult`: `structuredContent` of its wire type below,
 * or `isError` with issues on the fields).
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export const AI_ADMIN_OPERATIONS = [
  'botSettingsPublish',
  'botSettingsRestore',
  'approve',
  'refuse',
  'reportReply',
  'unansweredHandled',
  'faqSync',
  'stats',
  'botCapabilities',
  'botTexts',
  'botScript',
] as const;

/** An operation of the admin function ({@link AI_ADMIN_OPERATIONS}). */
export type AIAdminOperationName = (typeof AI_ADMIN_OPERATIONS)[number];

/** The body of `POST ai-admin/<operation>`: the language its texts are rendered in, and its input. */
export interface AIAdminCall {
  language: string;
  arguments: Record<string, unknown>;
}

// =============================================================================
// Paging, write results
// =============================================================================

/** The paging fields of a list's input (`capability.paging.*` titles). */
export interface PagedInput {
  /** Rows per page (server default and maximum: the page maximum). */
  limit?: number;
  /** The previous page's `lastVisible`; absent or null: the first page. */
  startAfter?: string | null;
}

/** The paging fields of a list's output. */
export interface Paged {
  hasMore: boolean;
  /** The cursor of the next page; null on the last one. */
  lastVisible: string | null;
}

/** What a write that saves returns (`faqEntrySave`, `botSettingsSave`). */
export interface SavedResult {
  saved: true;
}

/** What a write that deletes returns (`faqEntryDelete`). */
export interface DeletedResult {
  deleted: true;
}

// =============================================================================
// Settings: draft, published, versions
// =============================================================================

/**
 * A bot's settings (`botSettings`, `botVersion`): what the editor writes in the draft and the
 * server applies once published.
 */
export interface BotSettings {
  /**
   * Capabilities turned off: called, they answer 403 like a false `when`. An entity verb on one
   * table is `"<verb>.<table>"` (`browse.orders`).
   */
  disabled: string[];
  /**
   * The editor's approval mode per capability, an entity verb per table (`update.orders`)
   * (absent: the capability's code decides, `approvalOf`).
   */
  approval: Record<string, ApprovalMode>;
  /** Text overrides, the last text layer: language → text key → text. */
  texts: Record<string, Record<string, string>>;
  /** Days the conversations' turns are kept; null: until deleted. */
  retentionDays: number | null;
  /** The buttons of welcome variants, by variant id (`AIWelcomeVariant.id`), replacing the code's (absent: the code's). */
  welcome?: Record<string, Action[]>;
  /** The scope buttons (router `offtopic` / `gibberish`), replacing the code's (absent or null: the code's). */
  scope?: Action[] | null;
}

/** `botSettings` output: the draft the editor edits, and the published settings. */
export interface BotSettingsRead {
  draft: BotSettings;
  /** Null until the first publish. */
  published: BotSettings | null;
  publishedAt: string | null;
}

/** One text edit (`botSettingsSave` `textEdits`): the draft's override of `key` in `language`; null removes it (the default applies). */
export interface TextEdit {
  language: string;
  key: string;
  text: string | null;
}

/**
 * `botSettingsSave` input: changes the server merges into the current draft in one step (an
 * unknown field is refused), so a save sends only what changed and two admins saving at once lose
 * nothing. In each edit, null removes the editor's override (the default text, the code's
 * buttons, the code's approval mode); `scope` and `retentionDays` are set whole. Applied in this
 * order: `textEdits`, `welcomeEdit`, `capabilityEdits` (each list in its order), `scope`,
 * `retentionDays`.
 */
export interface BotDraftEdits {
  textEdits?: TextEdit[];
  /** One welcome variant's buttons: null removes the override (the code's again). */
  welcomeEdit?: { id: string; actions: Action[] | null };
  /**
   * Per capability: `enabled` (absent: unchanged) turns it on or off; `approval` (absent:
   * unchanged) sets the editor's mode, null removes it (the code's again).
   */
  capabilityEdits?: { name: string; enabled?: boolean; approval?: ApprovalMode | null }[];
  /** The scope buttons, whole (null: the code's). */
  scope?: Action[] | null;
  /** Days the turns are kept (null: until deleted). */
  retentionDays?: number | null;
}

/** `botSettingsPublish` input: the editor's "what changed?" (trimmed, required). */
export interface BotSettingsPublishInput {
  note: string;
}

/** `botSettingsPublish` output: the publish time and the version it recorded. */
export interface PublishResult {
  publishedAt: string;
  versionId: string;
}

/** A published version as the history lists it (`botVersions`). */
export interface BotVersionRow {
  versionId: string;
  /** The editor's "what changed?". */
  note: string;
  /** The author's account id; null: a caller without account. Not shown (the history shows the date and the note). */
  author: string | null;
  publishedAt: string;
}

/** A version named by its id (`botSettingsRestore`). */
export interface BotVersionInput {
  versionId: string;
}

/** `botSettingsRestore` input: the version, and whether its approval modes replace the draft's (default: kept). */
export interface BotSettingsRestoreInput extends BotVersionInput {
  approval?: boolean;
}

/** `botSettingsRestore` output. */
export interface RestoreResult {
  restored: true;
  /** The draft's approval modes (kept) differ from the version's. */
  approvalDiffers: boolean;
}

// =============================================================================
// Reports, approvals, conversations
// =============================================================================

/** A report filed by `contact`, `problem` or `bug` (`reports`, `conversation` `reports`). */
export interface ReportRow {
  reportId: string;
  kind: AIReportKind;
  status: AIReportStatus;
  createdAt: string;
  contextId: string;
  /** The account; null for a guest. */
  sub: string | null;
  language: string;
  email: string | null;
  text: string;
  /** The purchase it is about (`problem`), as the app named it. */
  purchase: string | null;
  /** The purchase as its author knew it (an order number), kept as it read then. */
  purchaseTitle: string | null;
  /** The items of the purchase it is about (`problem`), their titles one per line. */
  items: string | null;
  /** Why (`problem`): the name of one of the reasons the app offered (its `reasons`). */
  reason: string | null;
  /** The visitor's photos (`problem` with `photos`), in the private bucket; empty when none. */
  photos: readonly PrivateFileAsset[];
  page: string | null;
  appVersion: string | null;
  reply: string | null;
  repliedAt: string | null;
}

/** `reports` input: one status, else every report. */
export interface ReportsInput extends PagedInput {
  status?: AIReportStatus;
}

/** `reports` output, newest first. */
export interface ReportsPage extends Paged {
  reports: ReportRow[];
}

/** An approval task waiting for an approver (`approvals`). */
export interface ApprovalTask {
  taskId: string;
  capability: string;
  createdAt: string;
  expiresAt: string;
  /** The requester's account; null for a guest. */
  requester: string | null;
  /** The agent that acted for them (`act`); null: the person themselves. */
  actor: string | null;
  language: string;
  contextId: string;
  /** The validated input the capability will run with (its own input schema). */
  input: Record<string, unknown>;
}

/** `approvals` input: one conversation's tasks, else every waiting one. */
export interface ApprovalsInput extends PagedInput {
  contextId?: string;
}

/** `approvals` output, newest first. */
export interface ApprovalsPage extends Paged {
  tasks: ApprovalTask[];
}

/**
 * `reportReply` input: the report, and the reply mailed to its author (trimmed, 1 to
 * `AI_LIMITS.REPORT_TEXT_MAX` characters).
 */
export interface ReportReplyInput {
  reportId: string;
  text: string;
}

/** `reportReply` output: the reply was mailed and recorded on the report. */
export interface ReportReplied {
  replied: true;
}

/** `approve` and `refuse` input: the task. */
export interface ApprovalDecisionInput {
  taskId: string;
}

/** `approve` and `refuse` output: the task as settled (`completed`: its input ran; `failed`: refused, or its run failed). */
export interface ApprovalSettled {
  taskId: string;
  status: TaskStatus;
}

/**
 * `conversations` input: the inbox's filters, each optional, all applying together. `from` /
 * `to` bound the last message's time (ISO; `from` after `to` is refused on `to`); `rating`: an
 * answer so rated; `capability`: a turn of it; `outcome`: a typed text the router answered so;
 * `reported`: a report filed in it, or none; `search`: a visitor text or bot reply containing it.
 */
export interface ConversationsInput extends PagedInput {
  from?: string;
  to?: string;
  rating?: ChatRating;
  capability?: string;
  outcome?: RouterOutcome;
  reported?: boolean;
  search?: string;
}

/** One conversation as the inbox lists it: its owner, size, ratings and reports. */
export interface ConversationRow {
  contextId: string;
  /** The account; null for a guest's. */
  sub: string | null;
  startedAt: string;
  lastAt: string;
  turns: number;
  /** Typed messages. */
  routes: number;
  ratingsUp: number;
  ratingsDown: number;
  reports: number;
}

/** `conversations` output, newest first (by the last message). */
export interface ConversationsPage extends Paged {
  conversations: ConversationRow[];
}

/** `conversation` input: the conversation. */
export interface ConversationInput extends PagedInput {
  contextId: string;
}

/** One turn of `conversation`: what was said, what ran, how it ended, its answer as sent. */
export interface ConversationTurn {
  seq: number;
  at: string;
  kind: AITurnKind;
  /** The visitor's text or pressed button's label; null when the turn logged none. */
  text: string | null;
  reply: string | null;
  capability: string | null;
  /** How the router answered a typed text no capability took. */
  outcome?: RouterOutcome;
  resultType: AIResultType | null;
  status: number;
  code: string | null;
  rating: ChatRating | null;
  sub: string | null;
  actor: string | null;
  language: string;
  /** What the server sent back, as sent; null for the widget's own calls. */
  message: ChatTurnMessage | null;
}

/** A capability as the conversation's visitor had it (`conversation` `capabilities`): the transcript's cards. */
export interface ConversationCapability {
  name: string;
  title: string;
  /** The text shown once it is done; null: none. */
  done: string | null;
  browser: boolean;
  readOnly: boolean;
}

/** `conversation` output: one page of turns, in order. */
export interface ConversationPage extends Paged {
  turns: ConversationTurn[];
  /** Its reports, oldest first, on every page. */
  reports: ReportRow[];
  /** The capabilities this page's turns name, rendered as the visitor read them. */
  capabilities: ConversationCapability[];
}

// =============================================================================
// Overview
// =============================================================================

/** `stats` input: the period, in days ending now. */
export interface StatsInput {
  days: number;
}

/** The KPI counts of a period. */
export interface StatsCounts {
  conversations: number;
  /** Capability calls. */
  calls: number;
  /** Typed messages. */
  routes: number;
  /** Calls not answered 200. */
  errors: number;
  ratingsUp: number;
  ratingsDown: number;
}

/** A period [`since`, `until`) and its counts. */
export interface StatsPeriod extends StatsCounts {
  since: string;
  until: string;
}

/** A capability's calls in a period, and those not answered 200. */
export interface CapabilityUse {
  capability: string;
  calls: number;
  errors: number;
}

/** The typed texts the router answered with one outcome in a period. */
export interface RouterOutcomeCount {
  outcome: RouterOutcome;
  count: number;
}

/** A visitor text the router did not take (`offtopic`), grouped by its normalized form and language. */
export interface UnansweredRow {
  /** The latest wording. */
  text: string;
  count: number;
  lastAt: string;
  /** The conversation of its latest asking. */
  contextId: string;
  /** The language it was asked in. */
  language: string;
}

/** `stats` output: the period ending now, its KPIs against the previous period of equal length. */
export interface BotStats extends StatsPeriod {
  /** Reports waiting for a reply now (not per period). */
  openReports: number;
  previous: StatsPeriod;
  capabilities: CapabilityUse[];
  outcomes: RouterOutcomeCount[];
  /** Most frequent first, at most 50; handled turns ({@link UnansweredHandledInput}) left out. */
  unanswered: UnansweredRow[];
}

/**
 * `unansweredHandled` input: an unanswered question as `stats` lists it ({@link UnansweredRow}):
 * any wording of it (grouped by its normalized form) and its language.
 */
export interface UnansweredHandledInput {
  text: string;
  language: string;
}

/**
 * What `unansweredHandled` returns: how many of the question's turns it flagged handled (0: none
 * left to flag). They leave the unanswered list; a new ask is a new turn and brings it back.
 */
export interface UnansweredHandledResult {
  handled: number;
}

// =============================================================================
// FAQ entries
// =============================================================================

/**
 * What `faqSync` returns: what the site crawl changed in the bot's crawled faq entries (rows
 * written, left as they were, deleted because their question left the site).
 */
export interface FaqSynced {
  crawl: { written: number; unchanged: number; deleted: number };
}

/** `faqEntries` input: one language and / or one key exactly, else every entry. */
export interface FaqEntriesInput extends PagedInput {
  language?: string;
  key?: string;
}

/** A stored faq entry (`faqEntries`), with its feeder and source page. */
export interface FaqEntryRow {
  language: string;
  key: string;
  question: string;
  answer: string;
  /** The permission a reader needs; null: everyone. */
  permission: string | null;
  actions: Action[];
  feeder: AIFaqFeeder;
  /** The page a crawled entry was read from; null for the editor's. */
  source: string | null;
}

/** `faqEntries` output, by language then key. */
export interface FaqEntriesPage extends Paged {
  entries: FaqEntryRow[];
}

/**
 * `faqEntrySave` input: an editor entry's identity and the fields to write. An absent field keeps
 * the stored value (`permission: null`: readable by everyone); a new entry needs `question` and
 * `answer`.
 */
export interface FaqEntrySaveInput {
  language: string;
  key: string;
  question?: string;
  answer?: string;
  permission?: string | null;
  actions?: Action[];
}

/** `faqEntryDelete` input: the editor entry. */
export interface FaqEntryDeleteInput {
  language: string;
  key: string;
}

// =============================================================================
// The bot as the code and the settings make it: texts, script, capabilities
// =============================================================================

/**
 * `botTexts` input: `key` (that one exactly), `search` (key, texts), `language` (that one only),
 * `capability`, `overridden` (draft or published), `missing` (no default and no draft override in
 * that language).
 */
export interface BotTextsInput extends PagedInput {
  key?: string;
  search?: string;
  language?: string;
  capability?: string;
  overridden?: boolean;
  missing?: string;
}

/** A text key's value in one language (`botTexts`). */
export interface BotTextValue {
  language: string;
  /** The text without override (the app's, else the framework's); null: none in this language. */
  default: string | null;
  draft: string | null;
  published: string | null;
}

/** One `botTexts` row: a text key some layer holds. */
export interface BotTextRow {
  key: string;
  /** The capability a `capability.<name>.*` key belongs to. */
  capability: string | null;
  /** The code's description, used when no layer has the key. */
  code: string | null;
  /** An override whose key no default layer defines any more (publish refuses it). */
  orphan: boolean;
  overridden: boolean;
  /** Per language: the fallback language first, then the others. */
  values: BotTextValue[];
}

/** `botTexts` output, by key. */
export interface BotTextsPage extends Paged {
  texts: BotTextRow[];
}

/** A button as `botScript` returns it. */
export interface ScriptButton {
  name: string;
  arguments: Record<string, unknown>;
  /** Text key of its label; null: the target's title. */
  title: string | null;
  /** The label, rendered (null: no text has its key). */
  label: string | null;
  /** The faq entry it opens (`faq` buttons). */
  entry: string | null;
  broken: BrokenTarget | null;
}

/** A button list as the code has it and as the draft and the published settings replace it (null: not replaced). */
export interface LayeredButtons {
  code: ScriptButton[];
  draft: ScriptButton[] | null;
  published: ScriptButton[] | null;
}

/** A persona (`defineAI` `personas`): its id and its label, rendered. */
export interface PersonaLabel {
  id: string;
  label: string;
}

/** A persona of the script, with the facts it stands for. */
export interface ScriptPersona extends PersonaLabel {
  facts: Record<string, FactValue>;
}

/** A welcome variant of the script, with who gets it and its buttons per layer. */
export interface ScriptWelcome extends LayeredButtons {
  id: string;
  /** Its `when` as a formula; null: always. */
  when: string | null;
  /** Text key of its message. */
  text: string;
  /** The personas that get it. */
  audiences: string[];
  /** The personas that may get it, depending on a fact their preset leaves open. */
  undecided: string[];
}

/** A faq entry of the script (live and stored, every language). */
export interface ScriptEntry {
  language: string;
  key: string;
  /** As stored: a text key or the text. */
  question: string;
  answer: string;
  /** The permission a reader needs; null: everyone. */
  permission: string | null;
  feeder: EntryFeeder;
  /** An editor entry: the only kind `faqEntrySave` changes. */
  editable: boolean;
  buttons: ScriptButton[];
}

/**
 * A table's card buttons (`entityCapabilities` `card.actions`), as `botScript` returns them: the
 * code's only (the settings do not replace them).
 */
export interface ScriptCard {
  table: string;
  /** The table's title (the entity's plural name), rendered. */
  title: string;
  /** Each button, with the card's row fields its arguments take (`CardAction.fields`: argument → field). */
  buttons: (ScriptButton & { fields: Record<string, string> })[];
}

/** A broken button found by `botScript`: its place (`welcome.<id>.<layer>.<i>`, `scope.<layer>.<i>`, `cards.<table>.<i>`, `entries.<lang>.<key>.<i>`). */
export interface BrokenButton {
  at: string;
  name: string;
  entry: string | null;
  broken: BrokenTarget;
}

/** `botScript` output: the bot's paths as data, and their checks. */
export interface BotScript {
  personas: ScriptPersona[];
  welcome: ScriptWelcome[];
  scope: LayeredButtons;
  cards: ScriptCard[];
  entries: ScriptEntry[];
  checks: {
    brokenButtons: BrokenButton[];
    /** Overrides of a welcome variant the code no longer has (never applied). */
    unknownWelcome: { id: string; layer: SettingsLayer }[];
  };
}

/** `botCapabilities` input: the period of the use counts, in days ending now. */
export interface BotCapabilitiesInput extends PagedInput {
  days: number;
}

/**
 * One `botCapabilities` row: what a capability does, for whom, on or off, its approval and use.
 * An entity verb is one row per table it is opted in on (`name` `"<verb>.<table>"`, the name its
 * switch, approval and use go by), never a row of its own.
 */
export interface BotCapabilityRow {
  /** The capability's name; an entity verb on a table: `"<verb>.<table>"`. */
  name: string;
  /** The framework's (a built-in, an entity verb) or the app's (its own, its browser buttons). */
  origin: CapabilityOrigin;
  /** The entity verb of a table row; null for any other capability. */
  verb: AIEntityVerb | null;
  /** The table (collection) of an entity verb's row; null for any other capability. */
  table: string | null;
  /** The table's title (the entity's plural name), rendered; null for any other capability. */
  tableTitle: string | null;
  title: string;
  description: string | null;
  browser: boolean;
  /** API and MCP only (`api`): never a chat card, router candidate or button. */
  api: boolean;
  readOnly: boolean;
  destructive: boolean;
  openWorld: boolean;
  /** Its `when` as a formula; null: everyone. */
  when: string | null;
  audiences: string[];
  undecided: string[];
  /** The facts an undecided persona's access depends on. */
  dependsOn: string[];
  /**
   * The `dependsOn` facts' conditions in words (`FactDeclaration.condition`, rendered through the
   * same texts as `title`), same order: what an undecided persona's access depends on.
   */
  conditions: string[];
  /** The chat window's own capability: never in MCP or the API (`chatOnly`). */
  chatOnly: boolean;
  enabled: { draft: boolean; published: boolean };
  /**
   * The effective mode in the draft and the published settings, where each comes from, the
   * code's mode, and whether manual approval is possible (the capability defines `approval`).
   */
  approval: {
    draft: ApprovalMode;
    published: ApprovalMode;
    draftSource: ApprovalSource;
    publishedSource: ApprovalSource;
    code: ApprovalMode;
    manual: boolean;
  };
  calls: number;
  errors: number;
  /** Its input JSON Schema, localized. */
  inputSchema: JsonSchema;
  /** Its output JSON Schema, localized; null for a browser button. */
  outputSchema: JsonSchema | null;
}

/** `botCapabilities` output, in the definition's order. */
export interface BotCapabilitiesPage extends Paged {
  /** The personas `audiences` and `undecided` name, labels rendered. */
  personas: PersonaLabel[];
  /**
   * Whether the caller may run the bot in test mode (`AITestMode`): a person (never an agent)
   * whose own facts pass the app's `testers`; false when the app names none. The console shows
   * its Test section only then.
   */
  canTest: boolean;
  /** Whether the app configured `reportReply` (its report mail): the console offers « Reply » only then. */
  canReply: boolean;
  /** Whether the app configured `faqSync` (its sitemap): the console offers « Refresh from the site » only then. */
  canSyncFaq: boolean;
  capabilities: BotCapabilityRow[];
}
