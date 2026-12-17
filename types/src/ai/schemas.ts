// packages/core/types/src/ai/schemas.ts

/**
 * @fileoverview AI schemas shared by the entities and the server
 * @description Valibot schemas of the bot's stored records that both `@donotdev/ai/entities` (a
 * field's `validation.schema`: the CRUD checks the admin's writes with it) and
 * `@donotdev/functions` (the admin function, the stores reading the `ai_*` tables back) validate
 * with: one definition. Each has the shape of its wire type (`./admin.ts`).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import * as v from 'valibot';

import { AI_APPROVAL_MODES } from './admin';
import type { BotSettings } from './admin';

/** Longest kept conversation retention, in days (10 years). */
const RETENTION_DAYS_MAX = 3_650;

/** A bot id, capability name, text key or account id, as stored (1 to 120 characters). */
export const AINameSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(120));

/** A language tag as stored (`fr`, `fr-CA`). */
export const AILanguageTagSchema = v.pipe(v.string(), v.minLength(2), v.maxLength(35));

/** A button (`Action`): a capability, its arguments, its label's text key. */
export const AIActionSchema = v.object({
  name: AINameSchema,
  arguments: v.optional(v.record(v.string(), v.unknown())),
  title: v.optional(v.string()),
});

/** A card's button (`CardAction`): a button whose `fields` give arguments from the card's row. */
export const AICardActionSchema = v.object({
  ...AIActionSchema.entries,
  fields: v.record(v.string(), v.pipe(v.string(), v.minLength(1), v.maxLength(64))),
});

/**
 * A bot's settings (`BotSettings`), as the admin writes the draft (`ai_bots.draft`, its CRUD) and
 * the server applies them once published (`ai_bots.published`).
 */
export const BotSettingsSchema = v.object({
  /** Capabilities turned off: called, they answer 403 like a false `when`. */
  disabled: v.array(AINameSchema),
  /** Approval mode per capability (absent: the capability's code decides). */
  approval: v.record(AINameSchema, v.picklist(AI_APPROVAL_MODES)),
  /** Text overrides per language (language → text key → text), the last text layer. */
  texts: v.record(AILanguageTagSchema, v.record(AINameSchema, v.string())),
  /** Days the conversations' turns are kept; null: kept until deleted. */
  retentionDays: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(RETENTION_DAYS_MAX))),
  /**
   * The buttons of welcome variants, by variant id (`AIWelcomeVariant.id`), replacing the code's
   * (`scriptOf`); a variant absent keeps the code's. Absent: none replaced.
   */
  welcome: v.optional(v.record(AINameSchema, v.array(AIActionSchema))),
  /** The scope buttons, replacing the code's (`scriptOf`). Absent or null: the code's. */
  scope: v.optional(v.nullable(v.array(AIActionSchema))),
});

/**
 * The settings of a bot never published (no `ai_bots` row, or none published): everything on,
 * the code's approval modes, no overrides, turns kept until deleted. The server serves them until
 * a publish; the console starts the first draft from them.
 */
export const DEFAULT_BOT_SETTINGS: BotSettings = {
  disabled: [],
  approval: {},
  texts: {},
  retentionDays: null,
};
