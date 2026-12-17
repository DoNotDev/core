// packages/core/utils/src/common/audience.ts

/**
 * @fileoverview Audiences: who an entity rule admits
 * @description The one evaluation of an entity's audiences (`access.*`, field `visibility`,
 * field `editable`) for a {@link Caller}: every rule site that is not the database (CRUD
 * service, client adapter, forms, readers) asks it; the generated database rules translate
 * the same normalized data (`describeEntity(entity).access.audience`, `fields[f].visibleTo`,
 * `fields[f].editRule`).
 *
 * - {@link normalizeAudience}: an audience as declared → its one data form (a list of rules,
 *   OR between rules, AND inside one), role shorthands keeping their meaning.
 * - {@link audienceVerdict}: whether a caller passes it on a row (`'row'` when the answer
 *   needs row values not given).
 * - {@link scopeVerdict}: the tenant rule of a scoped entity (rows of the caller's tenants).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import {
  SERVER_ONLY,
  SUBSCRIPTION_TIERS,
  USER_ROLES,
  VISIBILITY,
  type Audience,
  type AudienceRule,
  type AudienceRules,
  type Caller,
  type FieldVisibility,
} from '@donotdev/types';

import { hasRoleAccess } from './roleHierarchy';
import { hasTierAccess } from './tierHierarchy';

/** A row as rules read it, keyed by entity field name. */
export type AudienceRow = Readonly<Record<string, unknown>>;

/**
 * What owner and tenant rules read on a row: the entity's owner fields
 * (`ownership.ownerFields`) and tenant field (`scope.field`).
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface AudienceContext {
  /** Owner fields (empty: no row is owned) */
  readonly owners: readonly string[];
  /** Tenant field, or null (no tenant rule holds) */
  readonly scope: string | null;
}

/** Operation an entity audience is declared for (`access.<op>`). */
export type AudienceOperation = 'create' | 'read' | 'update' | 'delete';

/**
 * Answer of an audience for a caller: `yes`, `no`, or `row` when it depends on row values
 * not given (no row, or a row read without the owner / tenant fields).
 */
export type AudienceVerdict = 'yes' | 'no' | 'row';

/** No row, no rule context: owner and tenant rules do not hold. */
const NO_CONTEXT: AudienceContext = { owners: [], scope: null };

/**
 * A caller without a session: role guest, the lowest tier, no tenant.
 *
 * @returns The guest caller
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function guestCaller(): Caller {
  return { uid: null, role: USER_ROLES.GUEST, tier: SUBSCRIPTION_TIERS.FREE, memberships: [] };
}

/**
 * Whether the caller is admin or above: they read every row (statuses, read conditions,
 * tenants) and pass field locks.
 *
 * @param caller - The caller
 * @returns True for admin and above
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function isAdminCaller(caller: Caller): boolean {
  return hasRoleAccess(caller.role, USER_ROLES.ADMIN);
}

/** Whether a rule has a key besides `role` (a condition admins pass). */
function hasCondition(rule: AudienceRule): boolean {
  return rule.tier !== undefined || rule.owner !== undefined || rule.tenantRole !== undefined;
}

/** Whether an admin passes the rule's role (no role, or a role an admin reaches). */
function adminReaches(rule: AudienceRule): boolean {
  return rule.role === undefined || hasRoleAccess(USER_ROLES.ADMIN, rule.role);
}

/** Whether a rule is `{ owner: true }` alone. */
function isOwnerOnly(rule: AudienceRule): boolean {
  return rule.owner === true && rule.role === undefined && rule.tier === undefined && rule.tenantRole === undefined;
}

/** Narrows a rule-form audience to its list form. */
function isRuleList(audience: AudienceRule | readonly AudienceRule[]): audience is readonly AudienceRule[] {
  return Array.isArray(audience);
}

/** Rules of an audience as declared, shorthands spelled out. */
function declaredRules(audience: Audience, op: AudienceOperation | undefined): AudienceRule[] {
  if (typeof audience !== 'string') {
    return (isRuleList(audience) ? audience : [audience]).map((rule) => ({ ...rule }));
  }
  if (audience === SERVER_ONLY) return [];
  if (audience === VISIBILITY.OWNER) return [{ owner: true }];
  // Today's meaning: below admin, a caller changes only the rows they own
  if ((op === 'update' || op === 'delete') && !hasRoleAccess(audience, USER_ROLES.ADMIN)) {
    return [{ role: audience, owner: true }];
  }
  return [{ role: audience }];
}

/**
 * An audience in its one data form: a list of rules (OR between rules, AND inside one).
 * - A role string: `[{ role }]`; `'owner'`: `[{ owner: true }]`; `'server'`: `[]` (no
 *   caller); on `update` / `delete` a role below admin: `[{ role, owner: true }]` (the rows
 *   the caller owns).
 * - A rule or list of rules: copied as is.
 * - Admins pass every key but `role`: when a rule admits them that way and no rule admits
 *   them by role alone, `{ role: 'admin' }` is added.
 * - `read` of an entity with owners: `{ owner: true }` is added (owners read their own rows
 *   whatever the read audience), unless the audience is server only or open to anyone.
 *
 * @param audience - The audience as declared
 * @param options - `op`: the operation of an `access` audience (none for a field's
 *   editable); `owners`: the entity's owner fields
 * @returns The rules
 *
 * @example
 * ```typescript
 * normalizeAudience('user', { op: 'update', owners: ['createdById'] });
 * // [{ role: 'user', owner: true }, { role: 'admin' }]
 * normalizeAudience({ tier: 'pro' });
 * // [{ tier: 'pro' }, { role: 'admin' }]
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function normalizeAudience(
  audience: Audience,
  options: { op?: AudienceOperation; owners?: readonly string[] } = {}
): AudienceRules {
  const rules = declaredRules(audience, options.op);
  const adminByRole = rules.some((rule) => !hasCondition(rule) && rule.role !== undefined && adminReaches(rule));
  if (!adminByRole && rules.some((rule) => hasCondition(rule) && adminReaches(rule))) {
    rules.push({ role: USER_ROLES.ADMIN });
  }
  const open = rules.some((rule) => !hasCondition(rule) && rule.role === USER_ROLES.GUEST);
  if (options.op === 'read' && (options.owners?.length ?? 0) > 0 && rules.length > 0 && !open && !rules.some(isOwnerOnly)) {
    rules.push({ owner: true });
  }
  return rules;
}

/**
 * Who sees a field, normalized: `'technical'` → admins; `'hidden'` → nobody (`[]`); any
 * other shorthand or rule as {@link normalizeAudience}. Undefined: anyone.
 *
 * @param visibility - The field's `visibility`
 * @returns The rules
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function normalizeVisibility(visibility: FieldVisibility | undefined): AudienceRules {
  if (visibility === undefined) return [{ role: USER_ROLES.GUEST }];
  if (visibility === VISIBILITY.HIDDEN) return [];
  if (visibility === VISIBILITY.TECHNICAL) return [{ role: USER_ROLES.ADMIN }];
  return normalizeAudience(visibility);
}

/**
 * An audience as people read it, for messages: rules joined with ` | `, keys of a rule with
 * ` & ` (`user & owner | admin`, `tier pro | admin`); `[]` reads `server`.
 *
 * @param rules - Normalized audience
 * @returns The text
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function describeAudience(rules: AudienceRules): string {
  if (rules.length === 0) return SERVER_ONLY;
  return rules
    .map((rule) => {
      const parts: string[] = [];
      if (rule.role !== undefined) parts.push(rule.role);
      if (rule.tier !== undefined) parts.push(`tier ${rule.tier}`);
      if (rule.owner === true) parts.push('owner');
      if (rule.tenantRole !== undefined) parts.push(rule.tenantRole === true ? 'tenant member' : `tenant ${rule.tenantRole}`);
      return parts.join(' & ');
    })
    .join(' | ');
}

/** Tenants a caller's rows may belong to: their memberships, a visitor's site tenant. */
function tenantsOf(caller: Caller): ReadonlySet<string> {
  const tenants = new Set(caller.memberships.map((membership) => membership.tenantId));
  if (caller.visitor) tenants.add(caller.visitor.tenantId);
  return tenants;
}

/**
 * Tenants whose rows a caller reads and writes on a scoped entity (below admin): their
 * memberships, and a visitor's site tenant.
 *
 * @param caller - The caller
 * @returns Tenant ids
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function callerTenants(caller: Caller): string[] {
  return [...tenantsOf(caller)];
}

/** Whether a value names a caller (non-empty, equal as text). */
function names(value: unknown, id: string): boolean {
  return value !== null && value !== undefined && value !== '' && String(value) === id;
}

function ownerVerdict(caller: Caller, context: AudienceContext, row: AudienceRow | undefined): AudienceVerdict {
  if (caller.uid === null || context.owners.length === 0) return 'no';
  if (!row || !context.owners.some((field) => Object.hasOwn(row, field))) return 'row';
  const uid = caller.uid;
  return context.owners.some((field) => names(row[field], uid)) ? 'yes' : 'no';
}

function tenantVerdict(
  tenantRole: string | true,
  caller: Caller,
  context: AudienceContext,
  row: AudienceRow | undefined
): AudienceVerdict {
  const scope = context.scope;
  if (scope === null) return 'no';
  const tenants = caller.memberships
    .filter((membership) => tenantRole === true || membership.role === tenantRole)
    .map((membership) => membership.tenantId);
  if (tenants.length === 0) return 'no';
  if (!row || !Object.hasOwn(row, scope)) return 'row';
  return tenants.some((tenant) => names(row[scope], tenant)) ? 'yes' : 'no';
}

/** AND of the verdicts of one rule's keys. */
function ruleVerdict(rule: AudienceRule, caller: Caller, context: AudienceContext, row: AudienceRow | undefined): AudienceVerdict {
  if (rule.role !== undefined && rule.role !== USER_ROLES.GUEST && !hasRoleAccess(caller.role, rule.role)) return 'no';
  if (rule.tier !== undefined && !hasTierAccess(caller.tier, rule.tier)) return 'no';
  let verdict: AudienceVerdict = 'yes';
  if (rule.owner === true) verdict = ownerVerdict(caller, context, row);
  if (verdict === 'no') return 'no';
  if (rule.tenantRole !== undefined) {
    const tenant = tenantVerdict(rule.tenantRole, caller, context, row);
    if (tenant !== 'yes') return tenant;
  }
  return verdict;
}

/**
 * Whether a caller passes a normalized audience on a row: `yes` when one rule holds, `no`
 * when none can, `row` when the answer needs row values not given (no row, or a row
 * without the owner / tenant fields: the database decides).
 *
 * @param rules - Normalized audience (`normalizeAudience`, a descriptor's audience)
 * @param caller - The caller
 * @param context - Owner fields and tenant field of the entity
 * @param row - The row (stored row; on create, the row to be)
 * @returns The verdict
 *
 * @example
 * ```typescript
 * const { access } = describeEntity(noteEntity);
 * audienceVerdict(access.audience.update, caller, access, stored); // 'yes'
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function audienceVerdict(
  rules: AudienceRules,
  caller: Caller,
  context: AudienceContext = NO_CONTEXT,
  row?: AudienceRow
): AudienceVerdict {
  let verdict: AudienceVerdict = 'no';
  for (const rule of rules) {
    const answer = ruleVerdict(rule, caller, context, row);
    if (answer === 'yes') return 'yes';
    if (answer === 'row') verdict = 'row';
  }
  return verdict;
}

/**
 * Whether a caller passes a normalized audience on a row ({@link audienceVerdict} `yes`):
 * an answer that needs row values not given is no (fail closed).
 *
 * @param rules - Normalized audience
 * @param caller - The caller
 * @param context - Owner fields and tenant field of the entity
 * @param row - The row
 * @returns True when admitted
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function admitsAudience(
  rules: AudienceRules,
  caller: Caller,
  context: AudienceContext = NO_CONTEXT,
  row?: AudienceRow
): boolean {
  return audienceVerdict(rules, caller, context, row) === 'yes';
}

/**
 * The tenant rule of a scoped entity for one row: admins and above pass; below admin the
 * row's tenant (`context.scope`) is one of the caller's memberships or a visitor's site
 * tenant. `yes` for an entity without scope; `row` without the row's tenant field.
 *
 * @param caller - The caller
 * @param context - Tenant field of the entity
 * @param row - The row (stored row; on create, the row to be)
 * @returns The verdict
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function scopeVerdict(caller: Caller, context: AudienceContext, row?: AudienceRow): AudienceVerdict {
  const scope = context.scope;
  if (scope === null || isAdminCaller(caller)) return 'yes';
  const tenants = tenantsOf(caller);
  if (tenants.size === 0) return 'no';
  if (!row || !Object.hasOwn(row, scope)) return 'row';
  const value = row[scope];
  return value !== null && value !== undefined && tenants.has(String(value)) ? 'yes' : 'no';
}
