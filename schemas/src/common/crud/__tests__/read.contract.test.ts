// packages/core/schemas/src/common/crud/__tests__/read.contract.test.ts
//
// The read contract (fixtures/accessContract.ts CONTRACT_READS) against the shared read rule
// (`readAccessRefusal` / `assertCanRead`) and the list filter (`readFilterOf`, evaluated on
// the row: same answer for callers who own none of the rows), then the read functions
// themselves (operands, expiry). The same table runs against the generated select policies
// on Postgres: supabase enforcement/__tests__/db (contractSql.ts).

import { describe, expect, it } from 'vitest';

import { DoNotDevError, type Caller, type QueryWhereClause } from '@donotdev/types';

import {
  CONTRACT_READ_CALLERS,
  CONTRACT_READS,
  readNoticeEntity,
  readOrderLineEntity,
  readProductEntity,
  type ContractReadCaller,
} from '../../__tests__/fixtures/accessContract';
import { describeEntity } from '../../fieldSemantics';
import {
  assertCanRead,
  hasTimeCondition,
  passesCondition,
  readAccessRefusal,
  readExpiryOf,
  readFilterOf,
  resolveOperand,
} from '../read';

const OWNER = '11111111-1111-1111-1111-111111111111';
const OTHER = '33333333-3333-3333-3333-333333333333';
const THIRD = '55555555-5555-5555-5555-555555555555';
/** 2026-12-07 12:00 in Paris (UTC+1) */
const AT = new Date('2026-12-07T11:00:00.000Z');
const TODAY = '2026-12-07';
const YESTERDAY = '2026-12-06';
const TOMORROW = '2026-12-08';
const HOUR = 3_600_000;

/** A caller of a role and id (lowest tier, no tenant) */
const as = (role: string, uid: string | null): Caller => ({ uid, role, tier: 'free', memberships: [] });

const caller = (who: ContractReadCaller): Caller => {
  switch (who) {
    case 'guest':
      return as('guest', null);
    case 'user':
      return as('user', OTHER);
    case 'owner':
      return as('user', OWNER);
    default:
      return as(who, '22222222-2222-2222-2222-222222222222');
  }
};

const notice = (over: Record<string, unknown>): Record<string, unknown> => ({
  id: 'n',
  status: 'available',
  createdById: OWNER,
  body: 'b',
  startsOn: YESTERDAY,
  endsOn: TOMORROW,
  publishedAt: new Date(AT.getTime() - HOUR).toISOString(),
  ...over,
});

/** One row per state of CONTRACT_READS, as stored (entity field names). */
const ROWS: { [E in keyof typeof CONTRACT_READS]: { [S in keyof (typeof CONTRACT_READS)[E]]: Record<string, unknown> } } = {
  notice: {
    inside: notice({}),
    before: notice({ startsOn: TOMORROW }),
    after: notice({ endsOn: YESTERDAY }),
    unpublished: notice({ publishedAt: new Date(AT.getTime() + HOUR).toISOString() }),
    draft: notice({ status: 'draft' }),
    endEmpty: notice({ endsOn: null }),
  },
  product: {
    brandAvailable: { id: 'p', status: 'available', brandId: 'b', brandStatus: 'available' },
    brandHidden: { id: 'p', status: 'available', brandId: 'b', brandStatus: 'draft' },
    noBrand: { id: 'p', status: 'available', brandId: null, brandStatus: null },
    productDraft: { id: 'p', status: 'draft', brandId: 'b', brandStatus: 'available' },
  },
  orderLine: {
    ownOrder: { id: 'l', status: 'available', orderId: 'o', orderUserId: OWNER },
    otherOrder: { id: 'l', status: 'available', orderId: 'o', orderUserId: THIRD },
  },
};

const ENTITIES = { notice: readNoticeEntity, product: readProductEntity, orderLine: readOrderLineEntity };

/** Whether a row passes list filter clauses (status not-in, comparisons; empty fails). */
function matches(row: Record<string, unknown>, where: readonly QueryWhereClause[]): boolean {
  return where.every(({ field, operator, value }) => {
    const stored = row[field];
    if (operator === 'not-in') return Array.isArray(value) && !value.includes(stored);
    if (stored === null || stored === undefined) return false;
    const a = typeof stored === 'string' && typeof value === 'string' && value.length === 10 ? stored.slice(0, 10) : stored;
    const left = typeof value === 'string' && /T/.test(value) ? Date.parse(String(a)) : a;
    const right = typeof value === 'string' && /T/.test(value) ? Date.parse(value) : value;
    // why: same primitive types on both sides in these fixtures
    const [l, r] = [left as string | number, right as string | number];
    return operator === '==' ? l === r : operator === '<' ? l < r : operator === '<=' ? l <= r : operator === '>' ? l > r : l >= r;
  });
}

describe('read contract: callers x row states', () => {
  for (const [entityKey, states] of Object.entries(CONTRACT_READS) as [keyof typeof CONTRACT_READS, Record<string, readonly ContractReadCaller[]>][]) {
    const descriptor = describeEntity(ENTITIES[entityKey]);
    for (const [state, readers] of Object.entries(states)) {
      const row = (ROWS[entityKey] as Record<string, Record<string, unknown>>)[state]!;
      it.each(CONTRACT_READ_CALLERS)(`${entityKey} ${state}: %s`, (who) => {
        const expected = readers.includes(who);
        const check = { caller: caller(who), row, at: AT };
        expect(readAccessRefusal(descriptor, check) === null).toBe(expected);
        if (expected) expect(() => assertCanRead(descriptor, check)).not.toThrow();
        else expect(() => assertCanRead(descriptor, check)).toThrow(DoNotDevError);
        // The list filter gives the same rows to callers who own none of them
        const owns = descriptor.access.owners.some((field) => row[field] === check.caller.uid);
        const reachesRead = who === 'admin' || who === 'super' || !descriptor.access.audience.read.some((rule) => rule.role === 'admin');
        if (!owns && reachesRead) expect(matches(row, readFilterOf(descriptor, caller(who), AT))).toBe(expected);
      });
    }
  }
});

describe('readFilterOf', () => {
  it('admins get no filter; others the hidden statuses and the resolved conditions', () => {
    const descriptor = describeEntity(readNoticeEntity);
    expect(readFilterOf(descriptor, as('admin', 'a'), AT)).toEqual([]);
    expect(readFilterOf(descriptor, as('guest', null), AT)).toEqual([
      { field: 'status', operator: 'not-in', value: ['draft', 'deleted'] },
      { field: 'startsOn', operator: '<=', value: TODAY },
      { field: 'endsOn', operator: '>=', value: TODAY },
      { field: 'publishedAt', operator: '<=', value: AT.toISOString() },
    ]);
  });

  it('an entity without conditions keeps the hidden-status clause alone', () => {
    const descriptor = describeEntity(readOrderLineEntity);
    expect(readFilterOf(descriptor, as('user', OWNER), AT)).toEqual([
      { field: 'status', operator: 'not-in', value: ['draft', 'deleted'] },
    ]);
  });
});

describe('assertCanRead', () => {
  it('outside the read audience: permission-denied; a hidden row: not-found', () => {
    const descriptor = describeEntity(readOrderLineEntity);
    const row = ROWS.orderLine.otherOrder;
    expect(() => assertCanRead(descriptor, { caller: as('user', OWNER), row, at: AT })).toThrow(
      expect.objectContaining({ code: 'permission-denied' })
    );
    const notices = describeEntity(readNoticeEntity);
    expect(() => assertCanRead(notices, { caller: as('guest', null), row: ROWS.notice.after, at: AT })).toThrow(
      expect.objectContaining({ code: 'not-found', details: expect.objectContaining({ reason: 'condition', field: 'endsOn' }) })
    );
  });
});

describe('operands', () => {
  it('a date in a zone is that zone\'s calendar day', () => {
    // 23:30 UTC on Dec 6 is already Dec 7 in Paris, still Dec 6 in New York
    const late = new Date('2026-12-06T23:30:00.000Z');
    expect(resolveOperand({ now: 'date', timeZone: 'Europe/Paris' }, late)).toBe('2026-12-07');
    expect(resolveOperand({ now: 'date', timeZone: 'America/New_York' }, late)).toBe('2026-12-06');
    expect(resolveOperand({ now: 'instant' }, late)).toBe('2026-12-06T23:30:00.000Z');
    expect(resolveOperand('available', late)).toBe('available');
  });

  it('an empty condition field fails the condition', () => {
    const condition = { field: 'endsOn', operator: '>=', value: { now: 'date', timeZone: 'Europe/Paris' } } as const;
    expect(passesCondition({ endsOn: '' }, condition, AT)).toBe(false);
    expect(passesCondition({}, condition, AT)).toBe(false);
    expect(passesCondition({ endsOn: TODAY }, condition, AT)).toBe(true);
  });
});

describe('readExpiryOf', () => {
  it('a date condition expires at the next midnight of its zone', () => {
    const descriptor = describeEntity(readNoticeEntity);
    expect(hasTimeCondition(descriptor)).toBe(true);
    // Next midnight in Paris after 2026-12-07 12:00 (UTC+1): 2026-12-07T23:00Z
    expect(readExpiryOf(descriptor, [], AT)?.toISOString()).toBe('2026-12-07T23:00:00.000Z');
  });

  it('across a time change, midnight is the zone\'s (Paris, last Sunday of March)', () => {
    const descriptor = describeEntity(readNoticeEntity);
    const saturday = new Date('2026-03-28T12:00:00.000Z');
    // Sunday 2026-03-29 00:00 in Paris is still UTC+1: 2026-03-28T23:00Z
    expect(readExpiryOf(descriptor, [], saturday)?.toISOString()).toBe('2026-03-28T23:00:00.000Z');
    const sunday = new Date('2026-03-29T12:00:00.000Z');
    // Monday 2026-03-30 00:00 in Paris is UTC+2: 2026-03-29T22:00Z
    expect(readExpiryOf(descriptor, [], sunday)?.toISOString()).toBe('2026-03-29T22:00:00.000Z');
  });

  it('an instant condition expires at the earliest listed row instant ahead', () => {
    const descriptor = describeEntity(readNoticeEntity);
    const soon = new Date(AT.getTime() + 10 * 60_000);
    const rows = [{ publishedAt: soon.toISOString() }, { publishedAt: new Date(AT.getTime() - HOUR).toISOString() }];
    expect(readExpiryOf(descriptor, rows, AT)?.toISOString()).toBe(soon.toISOString());
  });

  it('no time condition: null', () => {
    const descriptor = describeEntity(readProductEntity);
    expect(hasTimeCondition(descriptor)).toBe(false);
    expect(readExpiryOf(descriptor, [ROWS.product.brandAvailable], AT)).toBeNull();
  });
});
