// packages/core/types/src/providers/enforcement.ts

/**
 * @fileoverview Enforcement provider contract
 * @description Core defines the rules, each backend provider implements their enforcement.
 * The rules are the entity descriptor (`describeEntity`: per-field edit rules, visibility
 * and mirror, entity audiences per operation, owners, tenant field, read conditions) and the upload storage rule
 * (`uploadStorageOf`), defined once in `@donotdev/core`. A backend provider turns them into
 * what its backend enforces (Supabase: tables, CHECKs, policies, grants, triggers, storage
 * rules, `@donotdev/supabase/enforcement`; Firebase: Firestore / Storage rules,
 * `@donotdev/firebase/enforcement`) and applies that for a deploy. Framework tooling
 * (`dn generate sql`, `dn deploy`, `dn setup`) resolves the app's provider and calls this
 * contract: it loads the app's entities and rules, writes the artifacts, and hands each
 * provider the transport to its backend; it holds no backend knowledge.
 *
 * An adapter enforces every rule of an entity, or says which it cannot
 * ({@link EnforcementCapabilities}): `dn deploy` refuses such an entity with the reason,
 * never deploys it half enforced.
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */

import type { AudienceRules, FieldVisibility } from '../crud/schemas';
import type {
  EntityAccessDescriptor,
  FieldEditRules,
  FieldMirrorDescriptor,
  FieldRequirement,
  FieldWriteClass,
  ValueKind,
} from '../crud/fieldSemantics';

// =============================================================================
// The rules, as an enforcement reads them
// =============================================================================

/**
 * Backends with an enforcement provider.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export type EnforcementBackend = 'supabase' | 'firebase';

/**
 * One field of the entity descriptor, as enforcements read it: the subset of
 * `FieldDescriptor` (`describeEntity`, `packages/core/schemas/src/common/fieldSemantics.ts`)
 * that does not depend on the running app (no `editableFor` closure).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcedFieldDescriptor {
  /** Presence-free value schema (Valibot), its storage kind, the referenced collection */
  value: { schema: unknown; kind: ValueKind; ref?: string };
  /** Presence rule */
  required: FieldRequirement;
  /** Write class */
  write: FieldWriteClass;
  /** Who writes the field on create / on edit */
  editRule: FieldEditRules;
  /** The field's declared visibility (a shorthand, or audience rules) */
  visibleAt: FieldVisibility;
  /** Who sees the field, normalized (`'technical'`: admins; `'hidden'`: `[]`) */
  visibleTo: AudienceRules;
  /** Companion field holding the other languages (`<name>I18n`), when translated */
  companion?: string;
  /** The field of another entity it copies (`mirror`), when it is a mirror */
  mirror?: FieldMirrorDescriptor;
}

/**
 * The entity descriptor (`EntityDescriptor` of `describeEntity`), as enforcements read it.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcedEntityDescriptor {
  /** Entity name */
  name: string;
  /** Collection name */
  collection: string;
  /** Descriptor of every field, keyed by field name */
  fields: Readonly<Record<string, EnforcedFieldDescriptor>>;
  /** Who does each operation and on which rows */
  access: EntityAccessDescriptor;
}

/**
 * Storage rule of one upload field: the shape of `UploadStorageRule`
 * (`packages/core/utils/src/common/uploadStorage.ts`, the rule the browser upload follows).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcedUploadRule {
  /** Bucket of the field's files */
  bucket: string;
  /** Private files (read through signed URLs), else a public bucket */
  private: boolean;
  /** Largest stored file, bytes */
  maxBytes: number;
  /** Stored MIME types (`type/*` families allowed), `null` when any type may be stored */
  mimeTypes: readonly string[] | null;
}

/**
 * `uploadStorageOf` of `@donotdev/core`: a field's storage rule, `null` for a field without
 * uploads. Throws on an invalid upload option, naming `where` (`Entity.field`).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export type EnforcedUploadRuleOf = (
  field: { type: string; options?: { fieldSpecific?: unknown } },
  where: string
) => EnforcedUploadRule | null;

/**
 * The rules of the app: the functions and constants of the `@donotdev/core` the app runs
 * (its install, after its entity files ran their `overrideUserRoles` /
 * `overrideSubscriptionTiers`), never re-derived by a provider.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementRules {
  /** `describeEntity(entity)`; throws on a custom field type without value shape */
  describeEntity(entity: unknown): EnforcedEntityDescriptor;
  /** `uploadStorageOf` */
  uploadStorageOf: EnforcedUploadRuleOf;
  /** `HIDDEN_STATUSES` (`draft`, `deleted`) */
  hiddenStatuses: readonly string[];
  /** `INCOMPLETE_STATUSES` (`draft`, `deleted`): statuses that may hold an incomplete row (`STATUS_MATRIX` `holdIncomplete`), the ones that relax `required` */
  incompleteStatuses: readonly string[];
  /** `DEFAULT_STATUS_VALUE` (`available`) */
  defaultStatus: string;
  /** `REMOVED_STATUS` (`deleted`): the status `remove(id)` writes */
  removedStatus: string;
  /** `USER_ROLES`, the live object (read when the artifacts are built) */
  userRoles: Readonly<Record<string, string>>;
  /** `SUBSCRIPTION_TIERS`, the live object */
  subscriptionTiers: Readonly<Record<string, string>>;
  /** Tier levels of `hasTierAccess` (`COMMON_TIER_CONFIGS`): tier name → level */
  tierLevels: Readonly<Record<string, number>>;
}

// =============================================================================
// Build input
// =============================================================================

/**
 * One entity of the app: a `defineEntity()` output with a name and a collection.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementEntity {
  /** The entity, as the app's entity file (or framework feature) exports it */
  entity: Readonly<Record<string, unknown>> & { readonly name: unknown; readonly collection: string };
  /** Where it comes from, as artifacts cite it: the entity file name (`product`), or `feature <name>` */
  source: string;
}

/**
 * The app's entities and rules, loaded on demand: a provider that does not derive its
 * artifacts from the entities (Firebase today) never loads the rules, so an app whose
 * `@donotdev/core` it cannot read still deploys. Firebase reads the entities for one check
 * (read conditions and mirror fields refused until its rules are generated, audit item S4).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementSource {
  /**
   * The app's entities: its entity files (in file order), then the entities of the framework
   * features its config turns on and has installed (a collection the app defines is the app's)
   */
  entities(): Promise<readonly EnforcementEntity[]>;
  /** The app's rules ({@link EnforcementRules}); call it only when there are entities */
  rules(): Promise<EnforcementRules>;
}

/**
 * Messages of a build or an apply (the CLI log in framework tooling).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementReport {
  /** Progress or a fact worth showing */
  info(message: string): void;
  /** Something the app should fix or know (the build goes on) */
  warn(message: string): void;
}

/**
 * Where an app's artifacts go.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementLocation {
  /** App folder (its config turns framework features on), when known */
  appDir: string | undefined;
  /** Folder the artifacts are written to */
  outDir: string;
}

/**
 * Input of {@link EnforcementProvider.build}.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementBuildInput {
  /** App folder ({@link EnforcementLocation.appDir}) */
  appDir: string | undefined;
  /** Folder the artifacts are written to ({@link EnforcementLocation.outDir}) */
  outDir: string;
  /** The app's entities and rules */
  source: EnforcementSource;
  /** Only these collections, into one new artifact (`dn generate sql --only`) */
  only?: readonly string[];
  /** One artifact per entity instead of one for all (`dn generate sql --no-single-file`) */
  perEntity?: boolean;
  /** Where messages go */
  report: EnforcementReport;
}

/**
 * One thing a provider enforces: a file the app keeps (written by `dn generate`) and the
 * backend receives on deploy.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementArtifact {
  /** What it is, in the provider's words (Supabase: `migration`; Firebase: the deploy target, `firestore:rules`) */
  kind: string;
  /** Absolute path of the file */
  path: string;
  /** File content */
  content: string;
}

/**
 * Options of {@link EnforcementProvider.apply}.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementApplyOptions {
  /**
   * Rehearsal: nothing changes on the backend. The target of a rehearsal logs each write it
   * is given instead of sending it; the provider sends it no read whose answer needs the live
   * backend.
   */
  dryRun: boolean;
  /** Where messages go */
  report: EnforcementReport;
}

// =============================================================================
// What an adapter cannot enforce
// =============================================================================

/**
 * One rule of an entity an adapter cannot enforce, server side, for every caller.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface EntityEnforcementGap {
  /** Entity name */
  entity: string;
  /** The rule, as the entity declares it (e.g. `access.read`, `fields.notes.visibility`, `scope`) */
  rule: string;
  /** Why the adapter cannot enforce it, and what the app can change */
  reason: string;
}

/**
 * What an adapter enforces: every rule of an entity, or the list of rules it cannot
 * (`dn deploy` refuses an entity with a gap, naming each reason). Never a silent subset.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface EnforcementCapabilities {
  /**
   * The rules of `entity` this adapter cannot enforce; `[]` when it enforces them all. A
   * read-only view entity (`view`: a declared SELECT) is one such rule for a backend that
   * cannot serve a declared query (Firebase: gap with rule `view`).
   *
   * @param entity - One entity of the app
   * @param rules - The app's rules (`describeEntity` and the constants)
   */
  unenforceable(entity: EnforcementEntity, rules: EnforcementRules): readonly EntityEnforcementGap[];
}

// =============================================================================
// The contract
// =============================================================================

/**
 * Enforcement of the rules on one backend. Each backend provider package implements it on
 * its build / server side (never in its browser entry); framework tooling calls it.
 *
 * `TTarget` is the transport to the backend the caller hands over for an apply (Supabase: a
 * SQL runner on the project; Firebase: a deploy of rules targets): the provider decides what
 * to send, the caller owns credentials and the wire.
 *
 * @example Tooling (`dn deploy`)
 * ```typescript
 * const where = supabaseEnforcement.locate({ cwd, appDir });
 * const artifacts = await supabaseEnforcement.build({ ...where, source, report });
 * await supabaseEnforcement.apply(artifacts, { run, query }, { dryRun, report });
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface EnforcementProvider<TTarget> extends EnforcementCapabilities {
  /** Backend it enforces on */
  readonly backend: EnforcementBackend;
  /**
   * Where the artifacts of an app go. `appDir` given: that app; else the app holding
   * `outDir`, else the app the command runs in (`cwd`).
   *
   * @throws When no app of this backend is found
   */
  locate(where: { cwd: string; appDir?: string; outDir?: string }): EnforcementLocation;
  /**
   * The enforcement artifacts of the app, built from its entities and rules; nothing is
   * written (the caller writes them, or applies them).
   *
   * @throws When an entity breaks a rule the backend cannot enforce (fail loud: no
   *   artifact is built)
   */
  build(input: EnforcementBuildInput): Promise<EnforcementArtifact[]>;
  /**
   * Apply artifacts on the backend for a deploy, through `target`.
   *
   * @throws When the backend refuses them (the deploy stops)
   */
  apply(
    artifacts: readonly EnforcementArtifact[],
    target: TTarget,
    options: EnforcementApplyOptions
  ): Promise<void>;
}
