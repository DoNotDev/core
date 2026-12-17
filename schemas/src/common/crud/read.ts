// packages/core/schemas/src/common/crud/read.ts

/**
 * @fileoverview CRUD read rules
 * @description The one place the read rule lives, the read twin of `writeAccessRefusal`.
 * Every read site that is not the database (server get / list / aggregate, the public
 * readers of sitemap, llms.txt and static pages, the record page) asks it instead of
 * comparing roles and statuses itself; the generated select policy translates the same
 * descriptor (`describeEntity(entity).access`).
 * - Tenant (scoped entity): below admin, a row is read only when its tenant is one of the
 *   caller's (memberships, a visitor's site tenant).
 * - Audience (`access.audience.read`, normalized): the caller passes it on the row (role,
 *   tier, owner, tenant role).
 * - Rule 4: a row is read only by roles that reach its status's `read` role (`STATUS_MATRIX`).
 * - Read conditions (`access.readWhen`): below admin, a row is read only when every
 *   condition holds; a time operand is resolved at the time of the read; a row whose
 *   condition field is empty fails it (fail closed).
 * - Admins read every row of their audience; owners (`access.owners`) read their own rows
 *   outside the hidden statuses and the conditions (`readAccessRefusal`; a list filter cannot
 *   say "or owner", so `readFilterOf` gives owners the filter of any other caller, and the
 *   database applies the owner and tenant-role rules of a list).
 * Field visibility (rule 9) stays `filterVisibleFields` (entity `visibility`).
 *
 * Isomorphic code (client and server).
 *
 * @version 0.3.0
 * @since 0.3.0
 * @author AMBROISE PARK Consulting
 */

import {
  BUILT_IN_STATUSES,
  DoNotDevError,
  ERROR_CODES,
  type Caller,
  type QueryWhereClause,
  type RowCondition,
  type RowConditionOperator,
  type RowOperand,
  type ValueKind,
} from '@donotdev/types';
import {
  audienceVerdict,
  callerTenants,
  describeAudience,
  isAdminCaller,
  scopeVerdict,
} from '@donotdev/utils/server';

import { statusOf, statusReadableBy } from './status';

import type { EntityDescriptor } from '../fieldSemantics';

/**
 * Operators of a read condition (`access.readWhen`), the comparisons every backend filters
 * a list with next to the hidden-status `not-in`.
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export const ROW_CONDITION_OPERATORS: readonly RowConditionOperator[] = ['==', '<', '<=', '>', '>='];

/** Value kinds a literal operand compares with, and the JavaScript type of the literal. */
const LITERAL_KINDS: Readonly<Partial<Record<ValueKind, 'string' | 'number' | 'boolean'>>> = {
  text: 'string',
  number: 'number',
  integer: 'number',
  boolean: 'boolean',
};

/** True when `zone` is an IANA time zone this runtime knows. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Why a read condition's value does not fit its field, or null when it does: a literal of a
 * text, number, integer or boolean field (its JavaScript type), `{ now: 'date', timeZone }`
 * (a known IANA zone) on a date field, `{ now: 'instant' }` on a timestamp field.
 *
 * @param kind - Value kind of the condition's field (`describeEntity(...).fields[f].value.kind`)
 * @param value - The condition's value (unchecked input)
 * @returns The reason, or null
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function operandFits(kind: ValueKind, value: unknown): string | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const operand = value as Record<string, unknown>;
    const keys = Object.keys(operand).sort().join(',');
    if (operand.now === 'instant' && keys === 'now') {
      return kind === 'timestamp' ? null : `{ now: 'instant' } compares with a timestamp field, this one holds ${kind}`;
    }
    if (operand.now === 'date' && keys === 'now,timeZone') {
      if (kind !== 'date') return `{ now: 'date' } compares with a date field, this one holds ${kind}`;
      return typeof operand.timeZone === 'string' && isTimeZone(operand.timeZone)
        ? null
        : `timeZone ${JSON.stringify(operand.timeZone)} is not an IANA time zone (e.g. 'Europe/Paris')`;
    }
    return "the value must be a literal, { now: 'instant' } or { now: 'date', timeZone }";
  }
  const literal = LITERAL_KINDS[kind];
  if (literal === undefined) {
    return kind === 'date' || kind === 'timestamp'
      ? `a ${kind} field compares with the time of the read: { now: '${kind === 'date' ? "date', timeZone: '<IANA zone>'" : "instant'"} }`
      : `a ${kind} field cannot be a read condition (text, number, integer, boolean, date, timestamp)`;
  }
  if (typeof value !== literal || (literal === 'number' && !Number.isFinite(value))) {
    return `the value must be a ${literal} (the field holds ${kind}), got ${JSON.stringify(value)}`;
  }
  return null;
}

/** Calendar day of `at` in `timeZone`, `YYYY-MM-DD`. */
function dayIn(at: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Offset of `timeZone` from UTC at `at`, in milliseconds (local wall clock minus UTC). */
function zoneOffset(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant day `day` (`YYYY-MM-DD`) starts in `timeZone`. */
function startOfDay(day: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const utcMidnight = Date.UTC(year, month - 1, date);
  // Two passes: the offset at the guess, then at the corrected instant (DST changes)
  let start = utcMidnight - zoneOffset(new Date(utcMidnight), timeZone);
  start = utcMidnight - zoneOffset(new Date(start), timeZone);
  return new Date(start);
}

/** The day after `day` (`YYYY-MM-DD`). */
function nextDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
}

/**
 * A read condition's value at `at`: a literal as is, `{ now: 'instant' }` the ISO instant,
 * `{ now: 'date', timeZone }` the calendar day in that zone (`YYYY-MM-DD`).
 *
 * @param value - The condition's value
 * @param at - Time of the read
 * @returns The value a query filter compares with
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function resolveOperand(value: RowOperand, at: Date): string | number | boolean {
  if (typeof value !== 'object') return value;
  return value.now === 'instant' ? at.toISOString() : dayIn(at, value.timeZone);
}

/** True when the value is empty (null, undefined, ''): a condition on it fails (fail closed). */
function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

/** Comparable form of a stored value for a condition (timestamps as epoch ms). */
function comparable(value: unknown, operand: RowOperand): unknown {
  if (typeof operand === 'object' && operand.now === 'instant') {
    const time = value instanceof Date ? value.getTime() : Date.parse(String(value));
    return Number.isNaN(time) ? undefined : time;
  }
  if (typeof operand === 'object') return typeof value === 'string' ? value.slice(0, 10) : undefined;
  return value;
}

/**
 * Whether a row passes one read condition at `at`. An empty field fails it.
 *
 * @param row - Stored row, keyed by entity field name
 * @param condition - The condition
 * @param at - Time of the read
 * @returns True when the condition holds
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function passesCondition(
  row: Readonly<Record<string, unknown>>,
  condition: RowCondition,
  at: Date
): boolean {
  const stored = row[condition.field];
  if (isEmpty(stored)) return false;
  const left = comparable(stored, condition.value);
  const resolved = resolveOperand(condition.value, at);
  const right =
    typeof condition.value === 'object' && condition.value.now === 'instant' ? at.getTime() : resolved;
  if (left === undefined || typeof left !== typeof right) return false;
  // why: both sides are the same primitive type (checked just above)
  const a = left as string | number | boolean;
  const b = right as string | number | boolean;
  switch (condition.operator) {
    case '==':
      return a === b;
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
  }
}

/**
 * CRUD rule 4: the statuses a role does not read (`STATUS_MATRIX` `read`). A list query
 * excludes them (`status not in …`, nothing to exclude when empty). Prefer
 * {@link readFilterOf}, which adds the entity's read conditions.
 *
 * @param role - Viewer role (`undefined`: unauthenticated)
 * @returns The built-in statuses whose `read` role the viewer does not reach
 *
 * @example
 * ```typescript
 * const hidden = hiddenStatusesFor(userRole);
 * if (hidden.length > 0) query = query.not('status', 'in', [...hidden]);
 * ```
 *
 * @version 0.2.0
 * @since 0.3.0
 * @author AMBROISE PARK Consulting
 */
export function hiddenStatusesFor(role: string | undefined): readonly string[] {
  return BUILT_IN_STATUSES.filter((status) => !statusReadableBy(status, role));
}

/**
 * CRUD rule 4 for one row: whether the role reads it (`STATUS_MATRIX` `read`). Prefer
 * {@link readAccessRefusal}, which adds owners and the entity's read conditions.
 *
 * @param row - Stored row (`status` read with `statusOf`)
 * @param role - Viewer role (`undefined`: unauthenticated)
 * @returns `false` when the viewer does not reach the row status's `read` role
 *
 * @version 0.2.0
 * @since 0.3.0
 * @author AMBROISE PARK Consulting
 */
export function isReadableBy(
  row: Readonly<Record<string, unknown>> | null | undefined,
  role: string | undefined
): boolean {
  return statusReadableBy(statusOf(row), role);
}

/**
 * Where clauses a list read by this caller carries: the caller's tenants on a scoped entity
 * (`<scope> in <tenants>`), CRUD rule 4 (`status not-in <hidden statuses>`) and one clause
 * per read condition, time operands resolved at `at`. `[]` for admin and above. The same
 * rows the generated select policy gives a caller who owns none of them (a filter cannot
 * say "or owner"); the database applies the owner and tenant-role rules of the audience.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param caller - The caller
 * @param at - Time of the read
 * @returns Where clauses, keyed by entity field name
 *
 * @example
 * ```typescript
 * const where = readFilterOf(describeEntity(noticeEntity), guestCaller(), new Date());
 * // [{ field: 'status', operator: 'not-in', value: ['draft', 'deleted'] },
 * //  { field: 'endsOn', operator: '>=', value: '2026-12-07' }]
 * ```
 *
 * @version 0.2.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function readFilterOf(
  descriptor: EntityDescriptor,
  caller: Caller,
  at: Date
): QueryWhereClause[] {
  if (isAdminCaller(caller)) return [];
  const where: QueryWhereClause[] = [];
  const { scope } = descriptor.access;
  if (scope !== null) where.push({ field: scope, operator: 'in', value: callerTenants(caller) });
  const hidden = hiddenStatusesFor(caller.role);
  if (hidden.length > 0) where.push({ field: 'status', operator: 'not-in', value: [...hidden] });
  for (const condition of descriptor.access.readWhen) {
    where.push({ field: condition.field, operator: condition.operator, value: resolveOperand(condition.value, at) });
  }
  return where;
}

/** One read to check ({@link readAccessRefusal}). */
export interface ReadAccessCheck {
  /** Who reads */
  caller: Caller;
  /** The stored row, keyed by entity field name */
  row: Readonly<Record<string, unknown>>;
  /** Time of the read (time operands) */
  at: Date;
}

/** Why a read is refused. */
export interface ReadAccessRefusal {
  /**
   * `audience`: not admitted by `access.read`; `scope`: a row outside the caller's tenants;
   * `status`: a hidden status; `condition`: a read condition fails
   */
  reason: 'audience' | 'scope' | 'status' | 'condition';
  /** The condition's field (`reason: 'condition'`) */
  field?: string;
  /** Message naming the entity and the rule */
  message: string;
}

/**
 * Why this caller may not read this row, or null when they may: below admin the row's
 * tenant is one of the caller's (scoped entity); an owner of the row (`access.owners`) reads
 * it; anyone else needs the read audience, then (below admin) the row outside the hidden
 * statuses and every read condition holding at `at`.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param check - Caller, stored row, time of the read
 * @returns The refusal, or null
 *
 * @version 0.2.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function readAccessRefusal(
  descriptor: EntityDescriptor,
  check: ReadAccessCheck
): ReadAccessRefusal | null {
  const { access } = descriptor;
  const { caller, row } = check;
  if (scopeVerdict(caller, access, row) === 'no') {
    return { reason: 'scope', message: `${descriptor.name}: the row's tenant (${access.scope}) is not one of the caller's tenants.` };
  }
  // Owners read their rows whatever the read audience, status or condition (the policy's owner branch)
  const owns =
    caller.uid !== null &&
    access.owners.some((field) => {
      const value = row[field];
      return !isEmpty(value) && String(value) === caller.uid;
    });
  if (owns) return null;
  if (audienceVerdict(access.audience.read, caller, access, row) === 'no') {
    return {
      reason: 'audience',
      message: `${descriptor.name}: reading needs access.read ${describeAudience(access.audience.read)}; the caller (role '${caller.role}', tier '${caller.tier}') does not pass it on this row.`,
    };
  }
  if (isAdminCaller(caller)) return null;
  if (!isReadableBy(row, caller.role)) {
    return { reason: 'status', message: `${descriptor.name}: rows in status '${statusOf(row)}' are read by admins only.` };
  }
  for (const condition of access.readWhen) {
    if (passesCondition(row, condition, check.at)) continue;
    return {
      reason: 'condition',
      field: condition.field,
      message: `${descriptor.name}: the row is read below admin only when ${condition.field} ${condition.operator} ${JSON.stringify(condition.value)} (access.readWhen).`,
    };
  }
  return null;
}

/**
 * Throws when this caller may not read this row ({@link readAccessRefusal}): outside the read
 * audience `permission-denied`; a row hidden from the caller (tenant, status, condition)
 * `not-found`, as if it did not exist.
 *
 * @param descriptor - `describeEntity(entity)`
 * @param check - Caller, stored row, time of the read
 * @throws {DoNotDevError} `permission-denied` or `not-found`, `details: { collection, reason, field? }`
 *
 * @example
 * ```typescript
 * assertCanRead(describeEntity(entity), { caller, row, at: new Date() });
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function assertCanRead(descriptor: EntityDescriptor, check: ReadAccessCheck): void {
  const refusal = readAccessRefusal(descriptor, check);
  if (!refusal) return;
  throw new DoNotDevError(
    refusal.reason === 'audience' ? refusal.message : 'Entity not found',
    refusal.reason === 'audience' ? ERROR_CODES.PERMISSION_DENIED : ERROR_CODES.NOT_FOUND,
    {
      details: {
        collection: descriptor.collection,
        reason: refusal.reason,
        ...(refusal.field !== undefined && { field: refusal.field }),
      },
    }
  );
}

/**
 * Whether the entity has a read condition on the time of the read: its readers' answer
 * changes without any write (a cached page or list expires, `readExpiryOf`).
 *
 * @param descriptor - `describeEntity(entity)`
 * @returns True when one condition's value is `{ now: … }`
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function hasTimeCondition(descriptor: EntityDescriptor): boolean {
  return descriptor.access.readWhen.some((condition) => typeof condition.value === 'object');
}

/**
 * When the read answer for these rows next changes without a write: the earliest instant
 * after `at` where a time condition starts or stops holding. A date condition (`{ now:
 * 'date', timeZone }`) changes for any row, listed or not, at the next midnight of its zone,
 * so that midnight bounds the answer; an instant condition (`{ now: 'instant' }`) changes at
 * each listed row's own value (a row not listed yet enters at its own instant, seen at the
 * reader's next refresh). `null` when nothing changes with time (no time condition, or no
 * boundary ahead).
 *
 * @param descriptor - `describeEntity(entity)`
 * @param rows - Rows the reader holds, keyed by entity field name
 * @param at - Time of the read
 * @returns The next boundary, or null
 *
 * @example
 * ```typescript
 * const expiry = readExpiryOf(describeEntity(noticeEntity), records, new Date());
 * const revalidate = expiry ? Math.ceil((expiry.getTime() - Date.now()) / 1000) : 3600;
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export function readExpiryOf(
  descriptor: EntityDescriptor,
  rows: readonly Readonly<Record<string, unknown>>[],
  at: Date
): Date | null {
  let next: number | null = null;
  const consider = (time: number): void => {
    if (time > at.getTime() && (next === null || time < next)) next = time;
  };
  for (const condition of descriptor.access.readWhen) {
    const value = condition.value;
    if (typeof value !== 'object') continue;
    if (value.now === 'date') {
      consider(startOfDay(nextDay(dayIn(at, value.timeZone)), value.timeZone).getTime());
      continue;
    }
    for (const row of rows) {
      const time = comparable(row[condition.field], value);
      // A boundary at the row's instant; `<` / `>=` flip just after it
      if (typeof time === 'number') consider(condition.operator === '<' || condition.operator === '>=' ? time + 1 : time);
    }
  }
  return next === null ? null : new Date(next);
}
