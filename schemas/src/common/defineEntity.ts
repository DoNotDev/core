// packages/core/schemas/src/common/defineEntity.ts

/**
 * @fileoverview Entity Definition Utilities
 * @description Utilities for defining and validating entities. Provides functions to define business entities with form configuration, field definitions, and validation rules.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import {
  COMMON_TIER_CONFIGS,
  DEFAULT_ENTITY_ACCESS,
  EDITABLE,
  SERVER_ONLY,
  VISIBILITY,
} from '@donotdev/types';
import type {
  AudienceRules,
  BusinessEntity,
  Entity,
  EntityField,
  EntityAccessConfig,
  FormConfig,
  MutableMergedEntityFieldMap,
  ResolvedEntityAccess,
  RequireValueShapes,
  ScopeConfig,
  UniqueKeyDefinition,
} from '@donotdev/types';
import { describeAudience, handleError, getListCardFieldNames } from '@donotdev/utils/server';

import { ROW_CONDITION_OPERATORS, operandFits } from './crud/read';
import { registerEntity } from './entityRegistry';
import { describeEntity } from './fieldSemantics';
import type { EntityDescriptor } from './fieldSemantics';
import { baseFields, DEFAULT_STATUS_OPTIONS } from './visibility';

// ============================================================================
// Literal result type (what the merge below builds, key by key)
// ============================================================================

/** Flattens an intersection into one object type (keeps readonly / optional). */
type Simplify<T> = { [K in keyof T]: T[K] } & unknown;

/** Type of `{ ...A, ...B }` */
type Spread<A, B> = Simplify<Omit<A, keyof B> & B>;

/** Literal base fields (`baseFields`) */
type BaseFields = typeof baseFields;

/** Technical fields a consumer may customize (type and visibility stay the base ones) */
type CustomizableTechnicalName =
  | 'createdAt'
  | 'updatedAt'
  | 'createdById'
  | 'updatedById';

/** `{ ...base, ...consumer, type: base.type, visibility: base.visibility }` */
type MergedTechnicalField<B, C> = Simplify<
  Omit<Spread<B, C>, 'type' | 'visibility'> &
    Pick<B, Extract<keyof B, 'type' | 'visibility'>>
>;

/** `validation` of a consumer field, `{}` when it has none */
type ValidationOf<C> = C extends { validation: infer V } ? V : {};

/** Static option objects of a consumer status field */
type StatusOptionOf<C> =
  ValidationOf<C> extends { options: readonly (infer O)[] }
    ? O extends { value: string; label: string }
      ? O
      : never
    : never;

/** Status field: base + consumer, options always merged (base first) */
type MergedStatusField<C> = Simplify<
  Omit<Spread<BaseFields['status'], C>, 'validation'> & {
    validation: Simplify<
      Omit<
        Spread<BaseFields['status']['validation'], ValidationOf<C>>,
        'options'
      > & {
        options: (
          | (typeof DEFAULT_STATUS_OPTIONS)[number]
          | StatusOptionOf<C>
        )[];
      }
    >;
  }
>;

/** Name of the scope field (`scope.field`), `never` without scope */
type ScopeFieldName<S> = S extends { field: infer N extends string } ? N : never;

/** `companyId` → `company` */
type ScopeBaseName<N extends string> = N extends `${infer B}Id` ? B : N;

/** `company` → `companies`, `org` → `orgs` */
type ScopePlural<B extends string> = B extends `${infer R}y`
  ? `${R}ies`
  : `${B}s`;

/** Collection the scope field references: `scope.collection`, else derived from the field name */
type ScopeCollection<S> = S extends { collection: infer C extends string }
  ? C
  : ScopePlural<ScopeBaseName<ScopeFieldName<S>>>;

/** Scope field `createScopeField(scope)` adds */
type AddedScopeField<S> = {
  name: ScopeFieldName<S>;
  label: `crud:fields.${ScopeFieldName<S>}`;
  type: 'reference';
  visibility: 'technical';
  editable: 'create-only';
  validation: { required: true; reference: ScopeCollection<S> };
};

/** Scope field the entity declares itself: its own, always required and set once */
type DeclaredScopeField<C> = Simplify<
  Omit<C, 'editable' | 'validation'> & {
    editable: 'create-only';
    validation: Simplify<Spread<ValidationOf<C>, { required: true }>>;
  }
>;

/** Scope field of the defined entity: the declared one, else the added one */
type ScopeField<F, S> = ScopeFieldName<S> extends keyof F
  ? DeclaredScopeField<F[ScopeFieldName<S>]>
  : AddedScopeField<S>;

/**
 * Literal field map `defineEntity` returns: consumer fields, base fields (`baseFields`:
 * `id` and `status` always, technical fields merged with the consumer's customization,
 * status options merged), and the scope field (`entity.scope`). Read by `DescribeEntity`
 * and every entity-derived type.
 *
 * @template F - Consumer field map (literal)
 * @template S - Scope configuration (literal), `undefined` without scope
 *
 * @version 0.1.0
 * @since 0.2.5
 * @author AMBROISE PARK Consulting
 */
export type DefinedEntityFields<F, S = undefined> = Extract<
  // Extract: lets TS prove the generic result is a field map (Entity's constraint)
  {
    -readonly [K in
      | keyof F
      | keyof BaseFields
      | ScopeFieldName<S>]: K extends ScopeFieldName<S>
      ? ScopeField<F, S>
      : K extends 'id'
        ? BaseFields['id']
        : K extends 'status'
          ? K extends keyof F
            ? MergedStatusField<F[K]>
            : BaseFields['status']
          : K extends CustomizableTechnicalName
            ? K extends keyof F
              ? MergedTechnicalField<BaseFields[K], F[K]>
              : BaseFields[K]
            : K extends keyof F
              ? F[K]
              : never;
  },
  Record<string, EntityField>
>;

/**
 * Literal access configuration `defineEntity` returns: `DEFAULT_ENTITY_ACCESS`
 * overridden by the consumer's `access`, plus the consumer's `readWhen` when given.
 *
 * @template A - Consumer access configuration (literal)
 *
 * @version 0.1.1
 * @since 0.2.5
 * @author AMBROISE PARK Consulting
 */
export type DefinedEntityAccess<A> = Extract<
  Simplify<
    {
      -readonly [K in keyof typeof DEFAULT_ENTITY_ACCESS]: K extends keyof A
        ?
            | Exclude<A[K], undefined>
            | (undefined extends A[K] ? (typeof DEFAULT_ENTITY_ACCESS)[K] : never)
        : (typeof DEFAULT_ENTITY_ACCESS)[K];
    } & Pick<A, Extract<keyof A, 'readWhen'>>
  >,
  ResolvedEntityAccess
>;

/**
 * Entity `defineEntity` returns, literal: merged fields ({@link DefinedEntityFields})
 * and merged access ({@link DefinedEntityAccess}).
 *
 * @version 0.1.0
 * @since 0.2.5
 * @author AMBROISE PARK Consulting
 */
export type DefinedEntity<F, A = {}, S = undefined> = Entity<
  DefinedEntityFields<F, S>,
  DefinedEntityAccess<A>
>;

/** Field names that would cause prototype pollution if used as entity field keys */
const FORBIDDEN_FIELD_NAMES = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/**
 * Validates that no field names are reserved JavaScript properties
 * Must run before any spread of entity.fields to prevent prototype pollution
 */
function validateFieldNames(entity: BusinessEntity): void {
  for (const fieldName of Object.keys(entity.fields)) {
    if (FORBIDDEN_FIELD_NAMES.has(fieldName)) {
      throw handleError(
        new Error(
          `Field name '${fieldName}' in entity '${entity.name}' is a reserved JavaScript property and cannot be used as a field name.`
        ),
        {
          userMessage: `Field name '${fieldName}' in entity '${entity.name}' is a reserved JavaScript property and cannot be used as a field name.`,
          context: {
            entityName: entity.name,
            fieldName,
            operation: 'defineEntity',
          },
          severity: 'error',
        }
      );
    }
  }
}

/**
 * Creates a scope field definition for multi-tenancy
 * @param scope - Scope configuration from entity
 * @param declared - The field the entity declares under that name, if any: kept as declared (a
 *   tenant id that is not a reference), always required and never changed after create
 * @returns EntityField definition for the scope field
 */
function createScopeField(scope: ScopeConfig, declared?: EntityField): EntityField {
  if (declared) {
    return {
      ...declared,
      editable: EDITABLE.CREATE_ONLY,
      validation: { ...declared.validation, required: true },
    };
  }

  // Derive collection from field name if not provided (e.g., 'companyId' -> 'companies')
  // Strip 'Id' suffix, then apply naive pluralization
  const baseName = scope.field.endsWith('Id')
    ? scope.field.slice(0, -2) // companyId -> company
    : scope.field;

  const collection =
    scope.collection ||
    (baseName.endsWith('y')
      ? baseName.slice(0, -1) + 'ies' // company -> companies
      : baseName + 's'); // org -> orgs

  return {
    name: scope.field,
    label: `crud:fields.${scope.field}`,
    type: 'reference',
    visibility: 'technical', // Hidden from regular users, visible to admins
    editable: EDITABLE.CREATE_ONLY, // Cannot change scope after creation
    validation: {
      required: true,
      reference: collection,
    },
  };
}

/**
 * Merges consumer status options with framework defaults
 * Deduplicates by value, base options first
 */
function mergeStatusOptions(
  baseOptions: typeof DEFAULT_STATUS_OPTIONS,
  userOptions?: Array<{ value: string; label: string }>
): Array<{ value: string; label: string }> {
  if (!userOptions || userOptions.length === 0) {
    // Cast to mutable array type to avoid readonly issues
    return baseOptions.map((opt) => ({ value: opt.value, label: opt.label }));
  }

  // Start with base options (explicitly typed as mutable array)
  const merged: Array<{ value: string; label: string }> = baseOptions.map(
    (opt) => ({ value: opt.value, label: opt.label })
  );

  // Add user options that don't duplicate base values
  const baseValues = new Set<string>(baseOptions.map((opt) => opt.value));
  for (const opt of userOptions) {
    if (!baseValues.has(opt.value)) {
      merged.push(opt);
    }
  }

  return merged;
}

/**
 * Validates uniqueKeys configuration for consistency
 * Ensures all referenced fields exist in the entity
 *
 * @version 0.1.0
 * @since 0.0.5
 * @author AMBROISE PARK Consulting
 */
function validateUniqueKeys(
  entity: BusinessEntity,
  allFieldNames: Set<string>
): void {
  if (!entity.uniqueKeys || entity.uniqueKeys.length === 0) return;

  for (let i = 0; i < entity.uniqueKeys.length; i++) {
    const uniqueKey = entity.uniqueKeys[i];
    // Guard against undefined entries in uniqueKeys array
    if (!uniqueKey) continue;

    // Validate fields array is not empty
    if (!uniqueKey.fields || uniqueKey.fields.length === 0) {
      throw handleError(
        new Error(
          `uniqueKeys[${i}] for entity '${entity.name}' must have at least one field`
        ),
        {
          userMessage: `uniqueKeys[${i}] for entity '${entity.name}' must have at least one field`,
          context: { entityName: entity.name, uniqueKeyIndex: i },
          severity: 'error',
        }
      );
    }

    // Validate all fields exist
    const invalidFields = uniqueKey.fields.filter(
      (field) => !allFieldNames.has(field)
    );
    if (invalidFields.length > 0) {
      throw handleError(
        new Error(
          `uniqueKeys[${i}] for entity '${entity.name}' references non-existent fields: ${invalidFields.join(', ')}`
        ),
        {
          userMessage: `uniqueKeys[${i}] for entity '${entity.name}' references non-existent fields: ${invalidFields.join(', ')}`,
          context: {
            entityName: entity.name,
            uniqueKeyIndex: i,
            invalidFields,
          },
          severity: 'error',
        }
      );
    }
  }
}

/** Throws a `defineEntity` error naming the entity (same shape as the other validators). */
function failEntity(entityName: string, message: string): never {
  throw handleError(new Error(`Entity '${entityName}': ${message}`), {
    userMessage: `Entity '${entityName}': ${message}`,
    context: { entityName, operation: 'defineEntity' },
    severity: 'error',
  });
}

/** What a read-only view entity cannot declare: rules and writes a view does not hold. */
const VIEW_REFUSED: readonly (readonly [string, (entity: BusinessEntity) => unknown])[] = [
  ['access.create', (entity) => entity.access?.create],
  ['access.update', (entity) => entity.access?.update],
  ['access.delete', (entity) => entity.access?.delete],
  ['access.readWhen', (entity) => entity.access?.readWhen],
  ['ownership', (entity) => entity.ownership],
  ['scope', (entity) => entity.scope],
  ['uniqueKeys', (entity) => entity.uniqueKeys],
  ['rateLimit', (entity) => entity.rateLimit],
];

/**
 * Validates a read-only view entity (`view`): a non-empty SELECT, a declared `access.read`
 * (the strictest read audience of what it selects: core cannot compute it from SQL text, the
 * generator checks it), none of the rules or writes a view cannot hold ({@link VIEW_REFUSED}).
 *
 * @param entity - The entity as given
 * @throws When `view` is not a non-empty string, `access.read` is missing, or a refused key is set
 */
function validateView(entity: BusinessEntity): void {
  if (entity.view === undefined) return;
  if (typeof entity.view !== 'string' || entity.view.trim() === '') {
    failEntity(entity.name, 'view must be the SELECT of the view (a non-empty string)');
  }
  if (entity.access?.read === undefined) {
    failEntity(
      entity.name,
      'a view entity declares access.read: the strictest read audience of the columns it selects (the base tables\' rules still apply to each caller)'
    );
  }
  for (const [key, valueOf] of VIEW_REFUSED) {
    if (valueOf(entity) !== undefined) {
      failEntity(entity.name, `a view entity is read-only and holds no rules of its own: remove ${key}`);
    }
  }
}

/** True for a plain object (not null, not an array). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keys of `access` (`EntityAccessConfig`). */
const ACCESS_KEYS: ReadonlySet<string> = new Set(['create', 'read', 'update', 'delete', 'readWhen']);

/** Former `access` keys: what replaced each (named in the error). */
const REMOVED_ACCESS_KEYS: Readonly<Record<string, string>> = {
  rowAuth:
    "removed in @donotdev/core 0.5: say who reads the rows with the read audience, e.g. access: { read: { tier: 'pro' } } or [{ role: 'user', tier: 'pro' }] (role and tier and above); see the CRUD guide, \"Audiences\"",
};

/**
 * Validates the keys of `access`: an object whose keys are `EntityAccessConfig`'s, `readWhen`
 * a list (the descriptor copies it). An unknown key would be ignored, and a rule written under
 * a removed name (`rowAuth`) would leave the rows unprotected: it throws, naming what replaced it.
 *
 * @param entityName - Entity name (error messages)
 * @param access - `access` as given (unchecked input)
 * @throws When `access` is not an object or has a key that is not an access key
 */
function validateAccessKeys(entityName: string, access: unknown): void {
  if (access === undefined) return;
  if (!isPlainObject(access)) {
    failEntity(entityName, 'access must be an object { create?, read?, update?, delete?, readWhen? }');
  }
  if (access.readWhen !== undefined && !Array.isArray(access.readWhen)) {
    failEntity(entityName, 'access.readWhen must be a list of conditions { field, operator, value }');
  }
  const unknown = Object.keys(access).filter((key) => !ACCESS_KEYS.has(key));
  if (unknown.length === 0) return;
  const named = unknown.map((key) => (REMOVED_ACCESS_KEYS[key] ? `${key} (${REMOVED_ACCESS_KEYS[key]})` : key));
  failEntity(entityName, `access has unknown keys: ${named.join(', ')} (allowed: ${[...ACCESS_KEYS].join(', ')})`);
}

/** Keys of an audience rule (`AudienceRule`). */
const AUDIENCE_RULE_KEYS: ReadonlySet<string> = new Set(['role', 'tier', 'owner', 'tenantRole']);

/**
 * Validates one audience rule: a non-empty object of `AudienceRule` keys; `role` a role name;
 * `tier` a tier with a level (`COMMON_TIER_CONFIGS`, what `hasTierAccess` compares); `owner`
 * `true`; `tenantRole` `true` or a role name.
 */
function validateAudienceRule(entityName: string, where: string, rule: unknown): void {
  if (!isPlainObject(rule)) failEntity(entityName, `${where} must be an object { role?, tier?, owner?, tenantRole? }`);
  const keys = Object.keys(rule);
  if (keys.length === 0) failEntity(entityName, `${where} is empty: it would admit anyone; write 'guest' for that`);
  const unknown = keys.filter((key) => !AUDIENCE_RULE_KEYS.has(key));
  if (unknown.length > 0) {
    failEntity(entityName, `${where} has unknown keys: ${unknown.join(', ')} (allowed: role, tier, owner, tenantRole)`);
  }
  if (rule.role !== undefined && (typeof rule.role !== 'string' || rule.role === '')) {
    failEntity(entityName, `${where}.role must be a role name, got ${JSON.stringify(rule.role)}`);
  }
  if (rule.tier !== undefined && (typeof rule.tier !== 'string' || !Object.hasOwn(COMMON_TIER_CONFIGS, rule.tier))) {
    failEntity(
      entityName,
      `${where}.tier is ${JSON.stringify(rule.tier)}: use a tier with a level (${Object.keys(COMMON_TIER_CONFIGS).join(', ')})`
    );
  }
  if (rule.owner !== undefined && rule.owner !== true) {
    failEntity(entityName, `${where}.owner must be true, got ${JSON.stringify(rule.owner)}`);
  }
  if (rule.tenantRole !== undefined && rule.tenantRole !== true && (typeof rule.tenantRole !== 'string' || rule.tenantRole === '')) {
    failEntity(entityName, `${where}.tenantRole must be true (any role) or a role name, got ${JSON.stringify(rule.tenantRole)}`);
  }
}

/**
 * Validates an audience in rule form (`AudienceRule` or a non-empty list of them); a string
 * shorthand is left as is.
 *
 * @param entityName - Entity name (error messages)
 * @param where - Where it is declared (`access.read`, `field 'notes' visibility`)
 * @param audience - The audience as given (unchecked input)
 * @throws When a rule is malformed or the list is empty
 */
function validateAudienceShape(entityName: string, where: string, audience: unknown): void {
  if (audience === undefined || typeof audience === 'string' || typeof audience === 'boolean') return;
  if (!Array.isArray(audience)) {
    validateAudienceRule(entityName, where, audience);
    return;
  }
  if (audience.length === 0) {
    failEntity(entityName, `${where} is an empty list: it admits no caller; write 'server' (access) or 'hidden' (visibility) for that`);
  }
  audience.forEach((rule: unknown, index) => validateAudienceRule(entityName, `${where}[${index}]`, rule));
}

/**
 * Validates the audiences of an entity: their shape (access per operation, each field's
 * `visibility` and `editable`), then what their rules read: an `owner` rule (an `'owner'`
 * shorthand, or `update` / `delete` below admin, which mean the rows a caller owns) needs
 * `ownership.ownerFields`; a `tenantRole` rule needs `scope`.
 *
 * @param entityName - Entity name (error messages)
 * @param access - `access` as given
 * @param descriptor - Descriptor of the defined entity (normalized audiences)
 * @throws When a rule is malformed or reads what the entity does not declare
 */
function validateAudiences(
  entityName: string,
  access: EntityAccessConfig | undefined,
  descriptor: EntityDescriptor
): void {
  const { owners, scope, audience } = descriptor.access;
  /** Where a rule is declared, its normalized rules, the role shorthand of an access operation */
  const declared: { where: string; rules: AudienceRules; op?: string; shorthand?: string }[] = (
    ['create', 'read', 'update', 'delete'] as const
  ).map((op) => {
    const given = access?.[op];
    return { where: `access.${op}`, rules: audience[op], op, ...(typeof given === 'string' && { shorthand: given }) };
  });
  for (const [name, field] of Object.entries(descriptor.fields)) {
    declared.push({ where: `field '${name}' visibility`, rules: field.visibleTo });
    for (const op of ['create', 'edit'] as const) {
      const rule = field.editRule[op];
      if ('audience' in rule && rule.derived !== true) declared.push({ where: `field '${name}' editable`, rules: rule.audience });
    }
  }
  for (const { where, rules, op, shorthand } of declared) {
    if (owners.length === 0 && rules.some((rule) => rule.owner === true)) {
      failEntity(
        entityName,
        shorthand !== undefined && shorthand !== VISIBILITY.OWNER
          ? `${where} is '${shorthand}' but nothing says which rows a non-admin may ${op}. ` +
              "Declare ownership: { ownerFields: ['createdById'] } (each user changes the rows they own), " +
              `or set ${where} to 'admin'.`
          : `${where} has an owner rule but the entity declares no ownership.ownerFields: declare them (e.g. ownership: { ownerFields: ['createdById'] })`
      );
    }
    if (scope === null && rules.some((rule) => rule.tenantRole !== undefined)) {
      failEntity(entityName, `${where} has a tenantRole rule but the entity declares no scope: add scope: { field, provider }`);
    }
  }
}

/**
 * Validates the vector fields (`type: 'vector'`): `options.fieldSpecific.dimensions` a
 * positive integer (the stored length, the database column's size).
 *
 * @param entityName - Entity name (error messages)
 * @param fields - The entity's merged fields
 * @throws When a vector field has no valid dimensions
 */
function validateVectors(entityName: string, fields: Readonly<Record<string, EntityField>>): void {
  for (const [name, field] of Object.entries(fields)) {
    if (field.type !== 'vector') continue;
    const fieldSpecific: unknown = field.options?.fieldSpecific;
    const dimensions = isPlainObject(fieldSpecific) ? fieldSpecific.dimensions : undefined;
    if (typeof dimensions !== 'number' || !Number.isSafeInteger(dimensions) || dimensions <= 0) {
      failEntity(
        entityName,
        `field '${name}' (vector) needs options.fieldSpecific.dimensions, a positive integer (the embedding size), got ${JSON.stringify(dimensions)}`
      );
    }
  }
}

/** Level of each role a field's visibility can name (`hasRoleAccess` levels); other visibilities reach no role below admin. */
const VISIBILITY_ROLE_LEVEL: Readonly<Record<string, number>> = { guest: 0, user: 1, admin: 2, super: 3 };

/** Base fields every reader of a row reads whatever their visibility (the adapters select them). */
const ALWAYS_READ_FIELDS: ReadonlySet<string> = new Set(['id', 'status']);

/**
 * Level of the lowest role an audience admits (`VISIBILITY_ROLE_LEVEL`; a rule without a role
 * admits guests), undefined when it admits no caller or only roles without a level.
 */
function lowestRoleLevel(rules: AudienceRules): number | undefined {
  let lowest: number | undefined;
  for (const rule of rules) {
    const level = rule.role === undefined ? 0 : VISIBILITY_ROLE_LEVEL[rule.role];
    if (level !== undefined && (lowest === undefined || level < lowest)) lowest = level;
  }
  return lowest;
}

/**
 * Validates `access.readWhen`: a list of `{ field, operator, value }` (no other key), each
 * naming a field of the entity, one of {@link ROW_CONDITION_OPERATORS}, and a value of the
 * field's kind (a literal of a text, number, integer or boolean field; `{ now: 'date',
 * timeZone }` with an IANA zone on a date field; `{ now: 'instant' }` on a timestamp field).
 * The field is visible to every role that reads the entity (the caller filters on it), and
 * the entity is read below admin (admins read every row: the conditions would do nothing).
 *
 * @param entityName - Entity name (error messages)
 * @param readWhen - `access.readWhen` as given (unchecked input)
 * @param descriptor - Descriptor of the defined entity
 * @throws When the shape is wrong, a field is missing or not visible to the readers, an
 *   operator is unknown, or a value does not fit the field
 */
function validateReadWhen(entityName: string, readWhen: unknown, descriptor: EntityDescriptor): void {
  // A list (validateAccessKeys checked it before the descriptor was built)
  if (!Array.isArray(readWhen)) return;
  const read = descriptor.access.audience.read;
  const readText = describeAudience(read);
  const readLevel = lowestRoleLevel(read);
  if (readWhen.length > 0 && (readLevel === undefined || readLevel >= VISIBILITY_ROLE_LEVEL.admin!)) {
    failEntity(
      entityName,
      `access.readWhen has no effect: only admins read the entity (access.read ${readText}) and admins read every row. Lower access.read, or drop readWhen.`
    );
  }
  readWhen.forEach((condition: unknown, index) => {
    const where = `access.readWhen[${index}]`;
    if (!isPlainObject(condition)) failEntity(entityName, `${where} must be an object { field, operator, value }`);
    const unknown = Object.keys(condition).filter((key) => key !== 'field' && key !== 'operator' && key !== 'value');
    if (unknown.length > 0) {
      failEntity(entityName, `${where} has unknown keys: ${unknown.join(', ')} (allowed: field, operator, value)`);
    }
    const { field: fieldName, operator, value } = condition;
    if (typeof fieldName !== 'string' || !descriptor.fields[fieldName]) {
      failEntity(entityName, `${where}.field names ${JSON.stringify(fieldName)}, which is not a field of the entity`);
    }
    const field = descriptor.fields[fieldName]!;
    if (typeof operator !== 'string' || !(ROW_CONDITION_OPERATORS as readonly string[]).includes(operator)) {
      failEntity(
        entityName,
        `${where}.operator is ${JSON.stringify(operator)}: use one of ${ROW_CONDITION_OPERATORS.join(', ')}`
      );
    }
    const misfit = operandFits(field.value.kind, value);
    if (misfit !== null) failEntity(entityName, `${where} (${fieldName}): ${misfit}`);
    const visible = ALWAYS_READ_FIELDS.has(fieldName)
      ? 0
      : typeof field.visibleAt === 'string'
        ? VISIBILITY_ROLE_LEVEL[field.visibleAt]
        : undefined;
    if (visible === undefined || visible > readLevel!) {
      failEntity(
        entityName,
        `${where}.field '${fieldName}' has visibility ${JSON.stringify(field.visibleAt)}, but every caller that reads the entity (access.read ${readText}) filters on it: give it a role visibility no higher than the lowest reader's role.`
      );
    }
  });
}

/**
 * Validates the mirror fields (`field.mirror`): `{ of, field }`, two names and no other key;
 * `of` a reference field of the entity (`validation.reference`) that is not itself a mirror;
 * the mirror field is an app field (not a base field) without `editable` (nobody writes it).
 * The source entity and field are checked once every entity is known (the provider's build).
 *
 * @param entityName - Entity name (error messages)
 * @param fields - The entity's merged fields
 * @throws When a mirror is malformed or names a field that is not a reference field
 */
function validateMirrors(entityName: string, fields: Readonly<Record<string, EntityField>>): void {
  for (const [name, field] of Object.entries(fields)) {
    const mirror: unknown = field.mirror;
    if (mirror === undefined) continue;
    const where = `field '${name}' mirror`;
    if (!isPlainObject(mirror)) failEntity(entityName, `${where} must be an object { of, field }`);
    const unknown = Object.keys(mirror).filter((key) => key !== 'of' && key !== 'field');
    if (unknown.length > 0) failEntity(entityName, `${where} has unknown keys: ${unknown.join(', ')} (allowed: of, field)`);
    if (typeof mirror.field !== 'string' || mirror.field === '') {
      failEntity(entityName, `${where}.field must be the name of a field of the referenced entity`);
    }
    if (Object.hasOwn(baseFields, name)) {
      failEntity(entityName, `${where}: base field '${name}' cannot be a mirror; mirror into a field of the entity's own`);
    }
    if (field.editable !== undefined) {
      failEntity(entityName, `${where}: the backend writes a mirror, so it takes no editable (got ${JSON.stringify(field.editable)})`);
    }
    const via = typeof mirror.of === 'string' ? fields[mirror.of] : undefined;
    if (!via || typeof via.validation?.reference !== 'string') {
      failEntity(
        entityName,
        `${where}.of names ${JSON.stringify(mirror.of)}, which is not a reference field of the entity (validation.reference)`
      );
    }
    if (via.mirror !== undefined) {
      failEntity(entityName, `${where}.of names '${String(mirror.of)}', itself a mirror: a mirror reads one hop only`);
    }
  }
}

/**
 * Validates the owner fields: every `ownership.ownerFields` entry names a field of the
 * entity (owner rules read them; `validateAudiences` checks that an owner rule has them).
 *
 * @param entityName - Entity name (error messages)
 * @param descriptor - Descriptor of the defined entity
 * @throws When an owner field is missing
 */
function validateOwnership(entityName: string, descriptor: EntityDescriptor): void {
  for (const field of descriptor.access.owners) {
    if (!descriptor.fields[field]) {
      failEntity(entityName, `ownership.ownerFields names '${field}', which is not a field of the entity`);
    }
  }
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Validates the form rows of the fields (`field.row`): the fields of a row are
 * declared one after the other (forms lay out consecutive fields), and `grow`, when
 * given, is a positive finite number (its CSS `fr` share).
 *
 * @param entityName - Entity name (error messages)
 * @param fields - The entity's fields, in declaration order
 * @throws When a row's fields are not consecutive or a `grow` is not positive
 */
function validateFieldRows(
  entityName: string,
  fields: Record<string, EntityField>
): void {
  const closed = new Set<string>();
  let open: string | undefined;
  for (const [fieldName, field] of Object.entries(fields)) {
    const row = field.row?.name;
    if (open !== undefined && row !== open) closed.add(open);
    if (row !== undefined && closed.has(row)) {
      failEntity(
        entityName,
        `field '${fieldName}' is in form row '${row}', but the fields of a row must be declared one after the other`
      );
    }
    const grow = field.row?.grow;
    if (grow !== undefined && !(Number.isFinite(grow) && grow > 0)) {
      failEntity(
        entityName,
        `field '${fieldName}' row.grow must be a positive number, got ${String(grow)}`
      );
    }
    open = row;
  }
}

/**
 * Validates `rateLimit`: an object with `create` (no other key), itself
 * `{ max, windowSeconds }`, both positive integers.
 *
 * @param entityName - Entity name (error messages)
 * @param rateLimit - `rateLimit` as given (unchecked input)
 * @throws When the shape or a value is wrong
 */
function validateRateLimit(entityName: string, rateLimit: unknown): void {
  if (rateLimit === undefined) return;
  if (!isPlainObject(rateLimit)) {
    failEntity(entityName, 'rateLimit must be an object { create: { max, windowSeconds } }');
  }
  const unknown = Object.keys(rateLimit).filter((key) => key !== 'create');
  if (unknown.length > 0) {
    failEntity(entityName, `rateLimit has unknown keys: ${unknown.join(', ')} (allowed: create)`);
  }
  const create = rateLimit.create;
  if (!isPlainObject(create)) {
    failEntity(entityName, 'rateLimit.create must be an object { max, windowSeconds }');
  }
  const extra = Object.keys(create).filter((key) => key !== 'max' && key !== 'windowSeconds');
  if (extra.length > 0) {
    failEntity(entityName, `rateLimit.create has unknown keys: ${extra.join(', ')} (allowed: max, windowSeconds)`);
  }
  if (!isPositiveInteger(create.max)) {
    failEntity(entityName, `rateLimit.create.max must be a positive integer, got ${JSON.stringify(create.max)}`);
  }
  if (!isPositiveInteger(create.windowSeconds)) {
    failEntity(
      entityName,
      `rateLimit.create.windowSeconds must be a positive integer, got ${JSON.stringify(create.windowSeconds)}`
    );
  }
}

/**
 * Validates form configuration for consistency
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
function validateFormConfig(entity: BusinessEntity): void {
  const { form, fields } = entity;
  const entityFieldNames = Object.keys(fields);

  if (!form) return;

  // Validate multi-step form configuration
  if (form.type === 'multi-step' || form.type === 'wizard') {
    if (!form.steps || form.steps.length === 0) {
      throw handleError(
        new Error(
          `Multi-step form for entity '${entity.name}' must have at least one step`
        ),
        {
          userMessage: `Multi-step form for entity '${entity.name}' must have at least one step`,
          context: { entityName: entity.name, operation: 'validateFormConfig' },
          severity: 'error',
        }
      );
    }

    // Check that all step fields exist in entity fields
    const stepFields = form.steps.flatMap((step) => step.fields);

    const invalidFields = stepFields.filter(
      (field) => !entityFieldNames.includes(field)
    );
    if (invalidFields.length > 0) {
      throw handleError(
        new Error(
          `Multi-step form for entity '${entity.name}' references non-existent fields: ${invalidFields.join(', ')}`
        ),
        {
          userMessage: `Multi-step form for entity '${entity.name}' references non-existent fields: ${invalidFields.join(', ')}`,
          context: {
            entityName: entity.name,
            invalidFields,
            operation: 'validateFormConfig',
          },
          severity: 'error',
        }
      );
    }

    // Check that all fields are included in at least one step
    const includedFields = new Set(stepFields);
    const missingFields = entityFieldNames.filter(
      (field) => !includedFields.has(field)
    );
    if (missingFields.length > 0) {
      if (process.env.NODE_ENV === 'development') {
        console.warn(
          `Entity '${entity.name}' has fields not included in any step: ${missingFields.join(', ')}`
        );
      }
    }
  }

  // Validate dynamic form rules
  if (form.rules) {
    form.rules.forEach((rule, index) => {
      // Validate condition fields exist
      const conditionFields = Array.isArray(rule.condition)
        ? rule.condition.map((c) => c.field)
        : [rule.condition.field];

      const invalidConditionFields = conditionFields.filter(
        (field) => !entityFieldNames.includes(field)
      );
      if (invalidConditionFields.length > 0) {
        throw handleError(
          new Error(
            `Dynamic form rule ${index} for entity '${entity.name}' references non-existent condition fields: ${invalidConditionFields.join(', ')}`
          ),
          {
            userMessage: `Dynamic form rule ${index} for entity '${entity.name}' references non-existent condition fields: ${invalidConditionFields.join(', ')}`,
            context: {
              entityName: entity.name,
              ruleIndex: index,
              invalidFields: invalidConditionFields,
              operation: 'validateFormConfig',
            },
            severity: 'error',
          }
        );
      }

      // Validate affected fields exist
      const affectedFields = [
        ...(rule.showFields || []),
        ...(rule.hideFields || []),
        ...(rule.disableFields || []),
        ...(rule.enableFields || []),
      ];

      const invalidAffectedFields = affectedFields.filter(
        (field) => !entityFieldNames.includes(field)
      );
      if (invalidAffectedFields.length > 0) {
        throw handleError(
          new Error(
            `Dynamic form rule ${index} for entity '${entity.name}' references non-existent affected fields: ${invalidAffectedFields.join(', ')}`
          ),
          {
            userMessage: `Dynamic form rule ${index} for entity '${entity.name}' references non-existent affected fields: ${invalidAffectedFields.join(', ')}`,
            context: {
              entityName: entity.name,
              ruleIndex: index,
              invalidFields: invalidAffectedFields,
              operation: 'validateFormConfig',
            },
            severity: 'error',
          }
        );
      }
    });
  }

  // Validate field dependencies
  Object.entries(fields).forEach(([fieldName, field]) => {
    if (field.dependsOn) {
      if (!entityFieldNames.includes(field.dependsOn.field)) {
        throw handleError(
          new Error(
            `Field '${fieldName}' in entity '${entity.name}' depends on non-existent field: ${field.dependsOn.field}`
          ),
          {
            userMessage: `Field '${fieldName}' in entity '${entity.name}' depends on non-existent field: ${field.dependsOn.field}`,
            context: {
              entityName: entity.name,
              fieldName,
              dependsOnField: field.dependsOn.field,
              operation: 'validateFormConfig',
            },
            severity: 'error',
          }
        );
      }
    }
  });
}

/**
 * Sets default form configuration if not provided
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
function setDefaultFormConfig(entity: BusinessEntity): FormConfig {
  if (entity.form) {
    return {
      type: 'single',
      behavior: {
        showProgress: false,
        allowStepNavigation: true,
        validateOnStepChange: true,
        showStepNumbers: true,
      },
      layout: {
        columns: 1,
        showLabels: true,
        showHints: true,
      },
      ...entity.form,
    };
  }

  return {
    type: 'single',
    behavior: {
      showProgress: false,
      allowStepNavigation: true,
      validateOnStepChange: true,
      showStepNumbers: true,
    },
    layout: {
      columns: 1,
      showLabels: true,
      showHints: true,
    },
  };
}

/**
 * Defines an entity with validation and default configuration
 *
 * Automatically adds technical fields (`id`, `createdAt`, `updatedAt`, `createdById`, `updatedById`)
 * with `visibility: 'technical'`. User-defined technical fields are merged with defaults, allowing
 * customization (e.g., `editable: 'admin'`, custom `label`, additional `validation`).
 *
 * @template F - Consumer field map (literal: `required`, options, `editable`, `visibility` keep their literal types)
 * @template N - Entity name (literal, named in the value-shape type error)
 * @template A - Consumer access configuration (literal: `access.read` decides which row keys are optional)
 * @template S - Scope configuration (literal: the scope field is part of the result type)
 *
 * @param input - The business entity definition
 * @returns The validated and configured entity, typed literally ({@link DefinedEntity}):
 *   `DescribeEntity`, `InferEntityRow`, `CreateInput`, `FormValues` read it
 * @throws When a field has a custom type and no value shape (`validation.schema` or `validation.reference`), and on invalid listFields, listCardFields, uniqueKeys, form configuration or form rows (`field.row`: fields of a row not consecutive, `grow` not positive)
 *
 * @example
 * ```typescript
 * export const productEntity = defineEntity({
 *   name: 'Product',
 *   collection: 'products',
 *   fields: {
 *     name: {
 *       type: 'text',
 *       visibility: 'user',
 *       validation: { required: true, minLength: 3 }
 *     },
 *     // Customize technical field (optional)
 *     createdAt: {
 *       editable: 'admin',
 *       label: 'Created Date'
 *     }
 *   },
 *   // Override access defaults (optional)
 *   access: { create: 'guest' }  // Public inquiry form
 * });
 * ```
 *
 * **Technical Fields:**
 * - Automatically added: `id`, `createdAt`, `updatedAt`, `createdById`, `updatedById`, `status`
 * - Default: `visibility: 'technical'`: not in forms (create or edit), unless made editable
 *   for a role (`editable: 'admin'`): then an input on edit for that role
 * - Customizable: Can override `editable`, `label`, `hint`, `validation` (merged with defaults)
 * - Direct adapter (neither `serverSideOnly` nor `dbLevelSecurity`): these base fields are
 *   readable by whoever can read the document and, at their default visibility, do not make
 *   the entity restricted (`hasRestrictedVisibility`); an app field that is not `guest` does.
 *   Supabase (`dbLevelSecurity`): RLS enforces rows; columns are restricted for `anon` only
 *   (guest fields + `id`, `status`, `updated_at`), not for signed-in callers
 *
 * **Access Configuration:**
 * - Defaults: `{ read: 'guest', create: 'admin', update: 'admin', delete: 'admin' }`
 * - Uses role hierarchy: guest (0) < user (1) < admin (2) < super (3)
 * - Override individual operations: `access: { create: 'guest' }` for public forms
 * - Field visibility still applies for sensitive data filtering
 * - Audiences (`access.<op>`, a field's `visibility` / `editable`): a role shorthand, a rule
 *   `{ role?, tier?, owner?, tenantRole? }` or a non-empty list of rules; a tier with a level;
 *   an owner rule (`'owner'`, `update` / `delete` below admin) needs `ownership.ownerFields`, a
 *   `tenantRole` rule needs `scope`, else it throws. `access.rowAuth` is gone: it throws,
 *   naming the read audience that replaces it.
 * - `type: 'vector'` fields need `options.fieldSpecific.dimensions` (positive integer)
 * - `access.readWhen: [{ field, operator, value }]` (read conditions, AND): fields of the
 *   entity visible to its readers, `==` `<` `<=` `>` `>=`, a literal of the field's kind or
 *   the time of the read (`{ now: 'instant' }`, `{ now: 'date', timeZone }`), else it throws
 * - `fields.<name>.mirror: { of, field }` (a value copied from the referenced entity): `of` a
 *   reference field, no `editable`, else it throws
 * - `rateLimit: { create: { max, windowSeconds } }` (database create limit per caller):
 *   positive integers, no other key, else it throws
 * - `view: 'select …'` (read-only view entity): `access.read` required; `access.create` /
 *   `update` / `delete`, `access.readWhen`, `ownership`, `scope`, `uniqueKeys`, `rateLimit`
 *   refused; create / update / delete resolve to `'server'` (no caller writes)
 *
 * **Status Field (Draft/Publish/Delete):**
 * - Auto-added with `visibility: 'admin'` and options: `['draft', 'available', 'deleted']`
 * - Default value: `'available'` (new documents are published by default)
 * - `draft` and `deleted` statuses hidden from non-admin users (server-side filtering)
 * - `validation.required` on other fields only enforced when status !== 'draft'
 * - Extend options: `status: { validation: { options: [{ value: 'sold', label: 'sold' }] } }`
 * - Declare who sets statuses: `status: { editable: 'admin' }` (the write check, the database
 *   guard and a CHECK of the allowed statuses enforce it; without it the CRUD status rules alone
 *   govern status). Setting `deleted` by update is a delete either way (`access.delete`).
 * - Hide field: `status: { visibility: 'technical' }` if you don't want it in forms (a
 *   non-default restriction: the entity then needs a server-side or `dbLevelSecurity` adapter)
 *
 * **Field values (fail loud):**
 * - Every field resolves its value at definition (`describeEntity`): `validation.schema`
 *   > `validation.reference` > built-in type. A custom type with neither, or with a
 *   `validation.schema` whose storage kind cannot be read (e.g. `v.unknown()`,
 *   `v.custom()`) and no `validation.reference`, throws, naming `entity.field`, and is
 *   a type error (`RequireValueShapes`: the field is missing a property named
 *   `Entity.field: custom type '…' has no value shape, …` / `… whose storage kind
 *   cannot be read, …`).
 *
 * **Dropdown Options Format:**
 * - For `select`, `multiselect`, and `radio` field types, options must be defined in `validation.options`
 * - Options must be an array of objects with `value` (string) and `label` (string)
 * - Labels can use i18n keys (e.g., `'entities.product.status.active'`) for translation
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function defineEntity<
  const F extends Record<string, EntityField>,
  const N extends string,
  const A extends EntityAccessConfig = {},
  const S extends ScopeConfig | undefined = undefined,
>(
  input: Omit<BusinessEntity<F>, 'name' | 'fields' | 'access' | 'scope'> & {
    name: N;
    // NoInfer: the value-shape check reports, it never drives the inference of F
    fields: F & NoInfer<RequireValueShapes<F, N>>;
    access?: A;
    scope?: S;
  }
): DefinedEntity<F, A, S> {
  const entity: Omit<BusinessEntity<F>, 'fields'> & { fields: F } = input;
  try {
    // Validate field names before any spread (prototype pollution guard)
    validateFieldNames(entity);

    // Validate form configuration
    validateFormConfig(entity);
    validateFieldRows(entity.name, entity.fields);

    // `sql` is emitted verbatim by `dn generate sql`: it must be a string
    if (entity.sql !== undefined && typeof entity.sql !== 'string') {
      throw new Error(
        `Entity '${entity.name}': sql must be a string (extra Postgres SQL), got ${typeof entity.sql}`
      );
    }

    // Database-enforced create rate limit: positive integers (generated into SQL)
    validateRateLimit(entity.name, entity.rateLimit);

    // Read-only view: its SELECT, a declared read audience, no writes, no rules of its own
    validateView(entity);

    // Set default form configuration
    const formConfig = setDefaultFormConfig(entity);

    // Merge user fields with base fields (user fields take precedence for overrides)
    const mergedFields = {
      //consumer fields first
      ...entity.fields,
      //base fields next
      ...baseFields,
      // Override base fields if user provided them, preserving type/visibility
      ...(entity.fields.createdAt && {
        createdAt: {
          ...baseFields.createdAt,
          ...entity.fields.createdAt,
          type: baseFields.createdAt.type,
          visibility: baseFields.createdAt.visibility,
        },
      }),
      ...(entity.fields.updatedAt && {
        updatedAt: {
          ...baseFields.updatedAt,
          ...entity.fields.updatedAt,
          type: baseFields.updatedAt.type,
          visibility: baseFields.updatedAt.visibility,
        },
      }),
      ...(entity.fields.createdById && {
        createdById: {
          ...baseFields.createdById,
          ...entity.fields.createdById,
          type: baseFields.createdById.type,
          visibility: baseFields.createdById.visibility,
        },
      }),
      ...(entity.fields.updatedById && {
        updatedById: {
          ...baseFields.updatedById,
          ...entity.fields.updatedById,
          type: baseFields.updatedById.type,
          visibility: baseFields.updatedById.visibility,
        },
      }),
      // Status field: base defaults + consumer overrides (options always merged)
      ...(entity.fields.status && {
        status: {
          ...baseFields.status,
          ...entity.fields.status,
          validation: {
            ...baseFields.status.validation,
            ...entity.fields.status.validation,
            // Options always merged: base (draft/available/deleted) + consumer extras
            options: mergeStatusOptions(
              DEFAULT_STATUS_OPTIONS,
              entity.fields.status.validation?.options as
                | Array<{ value: string; label: string }>
                | undefined
            ),
          },
          // The entity declares who sets its statuses: the write check covers status
          ...(entity.fields.status.editable !== undefined && { editableDeclared: true }),
          // why: spread of the consumer's generic status field; TS cannot prove the merge is a select field
        } as EntityField<'select'>,
      }),
      // Scope field for multi-tenancy (entity.scope): the declared one, else added
      ...(entity.scope && {
        [entity.scope.field]: createScopeField(entity.scope, entity.fields[entity.scope.field]),
      }),
    };

    // Validate listFields if present (Fail Fast)
    if (entity.listFields) {
      const validFieldNames = new Set(Object.keys(mergedFields));
      const invalidFields = entity.listFields.filter(
        (field) => !validFieldNames.has(field)
      );

      if (invalidFields.length > 0) {
        throw handleError(
          new Error(
            `Entity '${entity.name}' defines listFields that do not exist: ${invalidFields.join(', ')}`
          ),
          {
            userMessage: `Entity '${entity.name}' defines listFields that do not exist: ${invalidFields.join(', ')}`,
            context: {
              entityName: entity.name,
              invalidFields,
              operation: 'defineEntity',
            },
            severity: 'error',
          }
        );
      }
    }

    // Validate listCardFields if present (Fail Fast) — supports string[] and ListCardLayout
    if (entity.listCardFields) {
      const validFieldNames = new Set(Object.keys(mergedFields));
      const cardFieldNames = getListCardFieldNames(entity);
      const invalidFields = cardFieldNames.filter(
        (field) => !validFieldNames.has(field)
      );

      if (invalidFields.length > 0) {
        throw handleError(
          new Error(
            `Entity '${entity.name}' defines listCardFields that do not exist: ${invalidFields.join(', ')}`
          ),
          {
            userMessage: `Entity '${entity.name}' defines listCardFields that do not exist: ${invalidFields.join(', ')}`,
            context: {
              entityName: entity.name,
              invalidFields,
              operation: 'defineEntity',
            },
            severity: 'error',
          }
        );
      }
    }

    // Mirror fields: { of, field }, of a reference field of the entity, no editable
    validateMirrors(entity.name, mergedFields);

    // Validate uniqueKeys if present (Fail Fast)
    if (entity.uniqueKeys) {
      const validFieldNames = new Set(Object.keys(mergedFields));
      validateUniqueKeys(entity, validFieldNames);
    }

    // Access keys: an unknown (or removed) key would be ignored in silence (Fail Fast)
    validateAccessKeys(entity.name, entity.access);

    // Audience shapes: access per operation, field visibility and editable (Fail Fast)
    for (const op of ['create', 'read', 'update', 'delete'] as const) {
      validateAudienceShape(entity.name, `access.${op}`, entity.access?.[op]);
    }
    for (const [name, field] of Object.entries(mergedFields) as [string, EntityField][]) {
      validateAudienceShape(entity.name, `field '${name}' visibility`, field.visibility);
      validateAudienceShape(entity.name, `field '${name}' editable`, field.editable);
    }

    // Vector fields: their stored length
    validateVectors(entity.name, mergedFields);

    // Merge access configuration with defaults
    // A view is written by no caller: create / update / delete are the server's (none)
    const mergedAccess: ResolvedEntityAccess = {
      ...DEFAULT_ENTITY_ACCESS,
      ...(entity.access || {}),
      ...(entity.view !== undefined && { create: SERVER_ONLY, update: SERVER_ONLY, delete: SERVER_ONLY }),
    };

    // Set default namespace if not provided
    const namespace = entity.namespace || `entity-${entity.name.toLowerCase()}`;

    // why: mergedFields is built dynamically from the generic F; TS cannot map it to MutableMergedEntityFieldMap<F>
    const defined = {
      ...entity,
      form: formConfig,
      fields: mergedFields as Entity<MutableMergedEntityFieldMap<F>>['fields'],
      access: mergedAccess,
      namespace,
      ...(entity.search && { search: entity.search }),
      ...(entity.defaultSort && { defaultSort: entity.defaultSort }),
    } as Entity<MutableMergedEntityFieldMap<F>>;

    // Every field must say its value: a custom type without validation.schema or
    // validation.reference throws here, at definition, naming entity.field
    let descriptor: EntityDescriptor;
    try {
      descriptor = describeEntity(defined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw handleError(new Error(message), {
        userMessage: message,
        context: { entityName: entity.name, operation: 'defineEntity' },
        severity: 'error',
      });
    }

    // Owner and tenant rules: the entity declares what they read
    validateAudiences(entity.name, entity.access, descriptor);

    // Read conditions: existing fields, the five operators, values of the field's kind
    validateReadWhen(entity.name, entity.access?.readWhen, descriptor);

    // Owner fields exist
    validateOwnership(entity.name, descriptor);

    // Reference fields resolve their target entity by collection (no app wiring)
    registerEntity(defined);

    // why: the literal result type (DefinedEntity: merged fields, access, scope field) spells out the merge above key by key; TS cannot derive it from the spreads of the generics F, A, S
    return defined as unknown as DefinedEntity<F, A, S>;
  } catch (error) {
    throw handleError(error, {
      userMessage: `Failed to define entity '${entity.name}'`,
      context: {
        entityName: entity.name,
        operation: 'defineEntity',
      },
      severity: 'error',
    });
  }
}
