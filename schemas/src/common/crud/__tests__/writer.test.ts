// packages/core/schemas/src/common/crud/__tests__/writer.test.ts
//
// CRUD rule 9 (writer.ts): a required field is demanded from a caller who supplies it
// (`fieldSupplied`), and only from them. Per caller (guest, owner, non-owner user, pro tier,
// an app role the hierarchy does not know, admin, super, a tenant role), on create and on
// update: what is demanded, what is not, and that a field not demanded stays refused when
// sent, except a locked one an admin may still send (demanded from nobody). One answer per
// field (`fieldWriteOf`) gives rule 5, rule 9 and the forms' `editableFor`. Drafts and the
// status rules are unchanged. The types (`CreateInput`, `UpdatePatch`) follow the same rule
// for a caller they cannot know. A store without the database `required` CHECK refuses a
// stored row missing a required field (`storedRequiredIssues`, `storedRequired`).

import { describe, expect, expectTypeOf, it } from 'vitest';

import { INCOMPLETE_STATUSES } from '@donotdev/types';
import type { Caller, CreateInput, UpdatePatch } from '@donotdev/types';

import { createSchemas } from '../../createSchema';
import { defineEntity } from '../../defineEntity';
import { describeEntity, fieldWriteOf } from '../../fieldSemantics';
import { fieldSupplied, fieldWritable, writeAccessRefusal } from '../access';
import { prepareCreate } from '../create';
import { prepareUpdate } from '../update';
import { storedRequired, storedRequiredIssues, unwritableRequired, writeSchemasFor } from '../writer';

const OWNER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';

const text = (name: string) => ({ name, label: name, type: 'text', visibility: 'user' }) as const;
const required = { validation: { required: true } } as const;

/** Guests create (a contact form); users update the rows they own; every field required. */
const ticketEntity = defineEntity({
  name: 'Ticket',
  collection: 'tickets',
  access: { create: 'guest', read: 'user', update: 'user', delete: 'admin' },
  ownership: { ownerFields: ['createdById'] },
  fields: {
    subject: { ...text('subject'), ...required },
    priority: { ...text('priority'), ...required, editable: 'admin' },
    rating: { ...text('rating'), ...required, editable: 'user' },
    answer: { ...text('answer'), ...required, editable: 'owner' },
    reference: { ...text('reference'), ...required, editable: false },
    vault: { ...text('vault'), ...required, editable: 'super' },
    proNote: { ...text('proNote'), ...required, editable: { tier: 'pro' } },
    note: text('note'),
  },
});

const descriptor = describeEntity(ticketEntity);
const schemas = createSchemas(ticketEntity);
const REQUIRED = ['subject', 'priority', 'rating', 'answer', 'reference', 'vault', 'proNote'];
/** Locked (`editable: false`): filled by program code, demanded from nobody, an admin may send it */
const LOCKED = ['reference'];

const as = (role: string, over: Partial<Caller> = {}): Caller => ({
  uid: role === 'guest' ? null : OWNER,
  role,
  tier: 'free',
  memberships: [],
  ...over,
});

/** Callers, and the required fields each must send on create / on update of a row OWNER owns. */
const CASES: { name: string; caller: Caller; create: string[]; update: string[] }[] = [
  { name: 'guest', caller: as('guest'), create: ['subject'], update: ['subject'] },
  { name: 'user (owner)', caller: as('user'), create: ['subject', 'rating', 'answer'], update: ['subject', 'rating', 'answer'] },
  { name: 'user (not the owner)', caller: as('user', { uid: OTHER }), create: ['subject', 'rating', 'answer'], update: ['subject', 'rating'] },
  {
    name: 'user, tier pro',
    caller: as('user', { tier: 'pro' }),
    create: ['subject', 'rating', 'answer', 'proNote'],
    update: ['subject', 'rating', 'answer', 'proNote'],
  },
  { name: 'app role the hierarchy does not know', caller: as('editor'), create: ['subject', 'answer'], update: ['subject', 'answer'] },
  {
    name: 'admin',
    caller: as('admin'),
    create: ['subject', 'priority', 'rating', 'answer', 'proNote'],
    update: ['subject', 'priority', 'rating', 'answer', 'proNote'],
  },
  {
    name: 'super',
    caller: as('super'),
    create: REQUIRED.filter((field) => !LOCKED.includes(field)),
    update: REQUIRED.filter((field) => !LOCKED.includes(field)),
  },
];

/** Not demanded and refused when sent: a lock admits admin and above (rule 5). */
const refusedWhenSent = (caller: Caller, field: string): boolean =>
  !(LOCKED.includes(field) && ['admin', 'super'].includes(caller.role));

const filled = (names: readonly string[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, 'x']));
const notDemanded = (demanded: readonly string[]): string[] => REQUIRED.filter((name) => !demanded.includes(name)).sort();
const sorted = (names: readonly string[]): string[] => [...names].sort();
const issuePaths = (result: ReturnType<typeof prepareCreate>): string[] =>
  result.ok ? [] : [...new Set(result.issues.map((issue) => String(issue.path?.[0]?.key)))].sort();

describe('CRUD rule 9 on create: a required field is demanded from a caller who may write it', () => {
  for (const { name, caller, create } of CASES) {
    describe(name, () => {
      const values = filled(create);
      const callerSchemas = writeSchemasFor(schemas, descriptor, { op: 'create', caller, values });

      it('not demanded: the required fields it may not write', () => {
        expect(sorted(unwritableRequired(descriptor, { op: 'create', caller, values }))).toEqual(notDemanded(create));
      });

      it('a create with the fields it may write passes', () => {
        expect(prepareCreate(callerSchemas, values).ok).toBe(true);
        expect(writeAccessRefusal(descriptor, { op: 'create', caller, values })).toBeNull();
      });

      for (const field of create) {
        it(`demanded: ${field} left out fails`, () => {
          const { [field]: _left, ...without } = values;
          expect(issuePaths(prepareCreate(callerSchemas, without))).toEqual([field]);
        });
      }

      for (const field of notDemanded(create)) {
        if (refusedWhenSent(caller, field)) {
          it(`not demanded, refused when sent: ${field}`, () => {
            expect(writeAccessRefusal(descriptor, { op: 'create', caller, values: { ...values, [field]: 'x' } })).toMatchObject({
              reason: 'field',
              field,
            });
          });
        } else {
          it(`locked: not demanded, may still be sent: ${field}`, () => {
            expect(writeAccessRefusal(descriptor, { op: 'create', caller, values: { ...values, [field]: 'x' } })).toBeNull();
            expect(prepareCreate(callerSchemas, { ...values, [field]: 'x' }).ok).toBe(true);
          });
        }
      }
    });
  }

  it('without the caller (the entity schemas), every required field is demanded, as before', () => {
    expect(issuePaths(prepareCreate(schemas, { subject: 's' }))).toEqual(notDemanded(['subject']));
  });
});

describe('CRUD rule 9 on update (the stored row decides owner rules)', () => {
  /** A draft OWNER owns, only its subject filled: publishing it checks the whole record */
  const stored = { id: 't1', status: 'draft', createdById: OWNER, subject: 's' };

  for (const { name, caller, update } of CASES) {
    describe(name, () => {
      const callerSchemas = writeSchemasFor(schemas, descriptor, { op: 'update', caller, stored });
      const patch = { status: 'available', ...filled(update.filter((field) => field !== 'subject')) };

      it('not demanded: the required fields it may not write on this row', () => {
        expect(sorted(unwritableRequired(descriptor, { op: 'update', caller, stored }))).toEqual(notDemanded(update));
      });

      it('publishing with the fields it may write passes', () => {
        expect(prepareUpdate(callerSchemas, { id: 't1', patch, stored }).ok).toBe(true);
      });

      for (const field of update.filter((name) => name !== 'subject')) {
        it(`demanded: publishing without ${field} fails`, () => {
          const { [field]: _left, ...without } = patch;
          expect(issuePaths(prepareUpdate(callerSchemas, { id: 't1', patch: without, stored }))).toEqual([field]);
        });
      }

      /** The row published, every required field filled */
      const published = { ...stored, status: 'available', ...filled(REQUIRED) };

      for (const field of update) {
        it(`demanded: ${field} sent empty fails`, () => {
          const onPublished = writeSchemasFor(schemas, descriptor, { op: 'update', caller, stored: published });
          expect(issuePaths(prepareUpdate(onPublished, { id: 't1', patch: { [field]: null }, stored: published }))).toEqual([field]);
        });
      }

      for (const field of notDemanded(update)) {
        if (refusedWhenSent(caller, field)) {
          it(`not demanded, refused when changed: ${field}`, () => {
            expect(writeAccessRefusal(descriptor, { op: 'update', caller, values: { [field]: 'changed' }, stored: published })).not.toBeNull();
          });
        } else {
          it(`locked: not demanded, may still be changed: ${field}`, () => {
            expect(writeAccessRefusal(descriptor, { op: 'update', caller, values: { [field]: 'changed' }, stored: published })).toBeNull();
          });
        }
      }
    });
  }
});

describe('CRUD rule 9: tenant roles (scoped entity, memberships)', () => {
  const siteTicket = defineEntity({
    name: 'SiteTicket',
    collection: 'site_tickets',
    access: { create: { tenantRole: true }, read: { tenantRole: true }, update: { tenantRole: true }, delete: 'admin' },
    scope: { field: 'siteId', provider: 'site' },
    fields: {
      subject: { ...text('subject'), ...required },
      verdict: { ...text('verdict'), ...required, editable: { tenantRole: 'manager' } },
    },
  });
  const site = describeEntity(siteTicket);
  const manager = as('user', { memberships: [{ tenantId: 's1', role: 'manager' }] });
  const member = as('user', { memberships: [{ tenantId: 's1', role: 'member' }, { tenantId: 's2', role: 'manager' }] });

  it('a manager of the row tenant must send it; a member of it must not', () => {
    expect(unwritableRequired(site, { op: 'create', caller: manager, values: { siteId: 's1' } })).toEqual([]);
    expect(unwritableRequired(site, { op: 'create', caller: member, values: { siteId: 's1' } })).toEqual(['verdict']);
  });

  it('update: the tenant field (create-only, locked on update) is demanded from nobody, admins included; the role reads the stored row', () => {
    expect(sorted(unwritableRequired(site, { op: 'update', caller: member, stored: { id: 'r1', siteId: 's1' } }))).toEqual(['siteId', 'verdict']);
    expect(unwritableRequired(site, { op: 'update', caller: member, stored: { id: 'r1', siteId: 's2' } })).toEqual(['siteId']);
    expect(unwritableRequired(site, { op: 'update', caller: as('admin'), stored: { id: 'r1', siteId: 's1' } })).toEqual(['siteId']);
  });

  it('a member sending it is refused', () => {
    expect(writeAccessRefusal(site, { op: 'create', caller: member, values: { siteId: 's1', subject: 's', verdict: 'v' } })).toMatchObject({
      reason: 'field',
      field: 'verdict',
    });
  });
});

describe('CRUD rule 9: drafts, status, performance', () => {
  it('a draft still saves incomplete, for every caller', () => {
    for (const { caller } of CASES) {
      const values = { status: 'draft' };
      expect(prepareCreate(writeSchemasFor(schemas, descriptor, { op: 'create', caller, values }), values).ok).toBe(true);
    }
  });

  it('status keeps the status rules: never left out, a create always stores one', () => {
    const values = filled(['subject']);
    const result = prepareCreate(writeSchemasFor(schemas, descriptor, { op: 'create', caller: as('guest'), values }), values);
    expect(result).toMatchObject({ ok: true, written: { status: 'available' } });
  });

  it('a caller who must send every required field validates with the entity schemas themselves', () => {
    const openEntity = defineEntity({
      name: 'OpenNote',
      collection: 'open_notes',
      // A create test: only admins update
      access: { create: 'guest', read: 'guest', update: 'admin', delete: 'admin' },
      fields: { subject: { ...text('subject'), ...required } },
    });
    const openSchemas = createSchemas(openEntity);
    expect(writeSchemasFor(openSchemas, describeEntity(openEntity), { op: 'create', caller: as('guest'), values: {} })).toBe(openSchemas);
  });

  it("a caller's schema is built once per field set, whoever the caller", () => {
    const guest = writeSchemasFor(schemas, descriptor, { op: 'create', caller: as('guest'), values: {} });
    expect(guest.create).not.toBe(schemas.create);
    expect(guest.draft).toBe(schemas.draft);
    // Another caller left with the same fields shares the schema (an app role without uid)
    const sameSet = writeSchemasFor(schemas, descriptor, { op: 'create', caller: as('editor', { uid: null }), values: { note: 'n' } });
    expect(sameSet.create).toBe(guest.create);
    // A tier rule needs no role: a pro guest must send proNote, another set
    const proGuest = writeSchemasFor(schemas, descriptor, { op: 'create', caller: as('guest', { tier: 'pro' }), values: {} });
    expect(proGuest.create).not.toBe(guest.create);
  });
});

describe('one answer per field (fieldWriteOf): rule 5, rule 9 and the forms read it alike', () => {
  /** Users create and update their rows; `summary` is derived (the app computes it with the row). */
  const noteEntity = defineEntity({
    name: 'DerivedNote',
    collection: 'derived_notes',
    access: { create: 'user', read: 'user', update: 'user', delete: 'admin' },
    ownership: { ownerFields: ['createdById'] },
    fields: {
      body: { ...text('body'), ...required },
      summary: { ...text('summary'), ...required, editable: 'computed' },
      reference: { ...text('reference'), ...required, editable: false },
      answer: { ...text('answer'), ...required, editable: 'owner' },
    },
  });
  const note = describeEntity(noteEntity);
  const row = { createdById: OWNER };
  /** [may send (rule 5), supplies (rule 9), form input (editableFor)] for a caller on create */
  const answers = (caller: Caller, field: string, on?: Record<string, unknown>) => [
    fieldWritable(note, caller, 'create', field, on),
    fieldSupplied(note, caller, 'create', field, on),
    note.fields[field]!.editableFor(caller, 'create', on),
  ];

  it('an input admitting the caller: sent, supplied, a form input', () => {
    expect(answers(as('user'), 'body', row)).toEqual([true, true, true]);
    expect(fieldWriteOf(note.fields['body']!.editRule.create, as('user'), note.access, row)).toEqual({ by: 'input', verdict: 'yes' });
  });

  it('a derived field: sent and supplied by whoever writes the row, never a form input', () => {
    expect(answers(as('user'), 'summary', row)).toEqual([true, true, false]);
    expect(unwritableRequired(note, { op: 'create', caller: as('user'), values: row })).not.toContain('summary');
  });

  it('a locked field: an admin may send it, nobody supplies it, no form shows it as an input', () => {
    expect(answers(as('admin'), 'reference', row)).toEqual([true, false, false]);
    expect(answers(as('user'), 'reference', row)).toEqual([false, false, false]);
    expect(fieldWriteOf(note.fields['reference']!.editRule.create, as('admin'), note.access)).toEqual({ by: 'locked', verdict: 'yes' });
    expect(unwritableRequired(note, { op: 'create', caller: as('admin'), values: row })).toEqual(['reference']);
  });

  it('an answer needing row values not given (row): may send and supplied (the database decides), not a form input', () => {
    expect(fieldWriteOf(note.fields['answer']!.editRule.edit, as('user'), note.access)).toEqual({ by: 'input', verdict: 'row' });
    expect([
      fieldWritable(note, as('user'), 'update', 'answer', undefined),
      fieldSupplied(note, as('user'), 'update', 'answer', undefined),
      note.fields['answer']!.editableFor(as('user'), 'edit'),
    ]).toEqual([true, true, false]);
  });

  it('a field the entity does not have: neither sent nor supplied', () => {
    expect([fieldWritable(note, as('super'), 'create', 'nope', row), fieldSupplied(note, as('super'), 'create', 'nope', row)]).toEqual([false, false]);
  });
});

describe('stored row: the required fields outside the hidden statuses (storedRequiredIssues)', () => {
  const published = { status: 'available', createdById: OWNER, ...filled(REQUIRED) };
  const issueKeys = (row: Record<string, unknown>): string[] =>
    storedRequiredIssues(descriptor, row).map((issue) => String(issue.path?.[0]?.key));

  it('lists every required field but the base ones, text kinds marked', () => {
    expect(storedRequired(descriptor)).toEqual(REQUIRED.map((name) => ({ name, text: true })));
  });

  it('a row holding every required field has no issue', () => {
    expect(issueKeys(published)).toEqual([]);
  });

  it('a published row missing a field nobody supplied has one, naming it', () => {
    const { reference: _left, ...without } = published;
    expect(issueKeys(without)).toEqual(['reference']);
  });

  it('null and an empty text are empty', () => {
    expect(issueKeys({ ...published, priority: null, vault: '' })).toEqual(['priority', 'vault']);
  });

  it('a row without status (an update keeps the stored one) is checked', () => {
    const { status: _status, priority: _priority, ...without } = published;
    expect(issueKeys(without)).toEqual(['priority']);
  });

  it('the statuses that may hold an incomplete row (holdIncomplete: draft, deleted) are not checked', () => {
    expect([...INCOMPLETE_STATUSES]).toEqual(['draft', 'deleted']);
    for (const status of INCOMPLETE_STATUSES) expect(issueKeys({ status })).toEqual([]);
  });
});

describe('CRUD rule 9 in the types: CreateInput / UpdatePatch', () => {
  type Create = CreateInput<typeof ticketEntity>;
  type Patch = UpdatePatch<typeof ticketEntity>;

  it('create: a required field open to every writer is a required key; one gated by editable is optional', () => {
    expectTypeOf<Create['subject']>().toEqualTypeOf<string>();
    expectTypeOf<Create['priority']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<Create['answer']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<Create['reference']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<Create['proNote']>().toEqualTypeOf<string | null | undefined>();
    ({ subject: 's' }) satisfies Create;
    // @ts-expect-error subject is open to every writer: demanded
    ({ priority: 'p' }) satisfies Create;
  });

  it('update: an open required field sent is filled; a gated one may be null', () => {
    expectTypeOf<Patch['subject']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Patch['priority']>().toEqualTypeOf<string | null | undefined>();
    // @ts-expect-error subject sent in an update is filled in
    ({ subject: null }) satisfies Patch;
  });
});
