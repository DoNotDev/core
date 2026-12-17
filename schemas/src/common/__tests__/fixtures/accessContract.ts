// packages/core/schemas/src/common/__tests__/fixtures/accessContract.ts
//
// The write access contract: one table of roles x operations x field kinds, the answer
// every layer must give for `contractNoteEntity` (guests create, users read, owners update
// and delete). Checked against the descriptor and `assertCanWrite`
// (crud/__tests__/access.contract.test.ts) and against the generated SQL on a throwaway
// Postgres (supabase enforcement/__tests__/db: generateSql.ts writes contract.test.sql from
// this table, run.sh runs it). Written by hand from the rules, not from the code.

export { contractNoteEntity, ownedTaskEntity } from './testEntities';

/** Caller roles, lowest first. */
export const CONTRACT_ROLES = ['guest', 'user', 'admin', 'super'] as const;
export type ContractRole = (typeof CONTRACT_ROLES)[number];

/** Field kind → the contract entity's field of that kind. */
export const CONTRACT_FIELDS = {
  open: 'body',
  user: 'userNote',
  admin: 'adminNote',
  super: 'superNote',
  'create-only': 'createOnly',
  program: 'program',
  derived: 'derived',
  technical: 'techNote',
  never: 'hiddenNote',
} as const;
export type ContractKind = keyof typeof CONTRACT_FIELDS;

/** Operations of the field table (update: the caller owns the row, or is admin). */
export type ContractOp = 'create' | 'update';

const ALL = CONTRACT_ROLES;
const SIGNED_IN = ['user', 'admin', 'super'] as const;
const ADMINS = ['admin', 'super'] as const;

/**
 * Who writes each field kind: create (guests create the entity) and update of an owned row
 * (guests never update: access.update is user). Locks (create-only on update, program,
 * technical, never) admit admin and above; role rules admit that role and above; a derived
 * field (`editable: 'computed'`, the app computes and writes it) whoever writes the row.
 */
export const CONTRACT: Readonly<Record<ContractKind, Readonly<Record<ContractOp, readonly ContractRole[]>>>> = {
  open: { create: ALL, update: SIGNED_IN },
  user: { create: SIGNED_IN, update: SIGNED_IN },
  admin: { create: ADMINS, update: ADMINS },
  super: { create: ['super'], update: ['super'] },
  'create-only': { create: ALL, update: ADMINS },
  program: { create: ADMINS, update: ADMINS },
  derived: { create: ALL, update: SIGNED_IN },
  technical: { create: ADMINS, update: ADMINS },
  never: { create: ADMINS, update: ADMINS },
};

/** Expected edit rule data of each kind (`describeEntity(contractNoteEntity).fields[f].editRule`). */
export const CONTRACT_EDIT_RULES: Readonly<Record<ContractKind, { create: object; edit: object }>> = {
  open: { create: { audience: [{ role: 'guest' }] }, edit: { audience: [{ role: 'guest' }] } },
  user: { create: { audience: [{ role: 'user' }] }, edit: { audience: [{ role: 'user' }] } },
  admin: { create: { audience: [{ role: 'admin' }] }, edit: { audience: [{ role: 'admin' }] } },
  super: { create: { audience: [{ role: 'super' }] }, edit: { audience: [{ role: 'super' }] } },
  'create-only': { create: { audience: [{ role: 'guest' }] }, edit: { locked: 'create-only' } },
  program: { create: { locked: 'program' }, edit: { locked: 'program' } },
  // The row's create audience (guest) and update audience (user owners, admins)
  derived: {
    create: { audience: [{ role: 'guest' }], derived: true },
    edit: { audience: [{ role: 'user', owner: true }, { role: 'admin' }], derived: true },
  },
  technical: { create: { locked: 'technical' }, edit: { locked: 'technical' } },
  never: { create: { locked: 'never' }, edit: { locked: 'never' } },
};

/**
 * Owner rules of `ownedTaskEntity` (create user, update user, owner field `ownerId`, not the
 * audit-stamped createdById): who creates a row owned by themself, and one owned by another
 * user (below admin a created row's owner fields are empty or the caller).
 */
export const CONTRACT_OWNER = {
  createForSelf: ['user', 'admin', 'super'] as readonly ContractRole[],
  createForOther: ['admin', 'super'] as readonly ContractRole[],
  /** Update of a row the caller owns that sets its owner field to another user (a hand-off) */
  handOff: ['admin', 'super'] as readonly ContractRole[],
};

/**
 * Status rules (an entity that declares `fields.status.editable`), by update of a row the
 * caller owns, and on create:
 * - `declaredAdmin`: contract_notes (`editable: 'admin'`): who sets a status other than the
 *   default (create, update);
 * - `removeOwnRow`: contract_notes: who sets the removed status (`deleted`): a delete, and
 *   access.delete is user (the status rule does not apply to a removal);
 * - `customStatus`: owned_tasks (`editable: 'user'`): who sets its custom status `approved`;
 * - `removeByUpdate`: owned_tasks: who sets `deleted` (access.delete admin, above update).
 */
export const CONTRACT_STATUS = {
  declaredAdmin: { create: ['admin', 'super'], update: ['admin', 'super'] } as Readonly<Record<ContractOp, readonly ContractRole[]>>,
  removeOwnRow: ['user', 'admin', 'super'] as readonly ContractRole[],
  customStatus: ['user', 'admin', 'super'] as readonly ContractRole[],
  removeByUpdate: ['admin', 'super'] as readonly ContractRole[],
};

/** Row operations: who deletes / updates a row they do not own, and one they own. */
export const CONTRACT_ROWS = {
  ownRow: ['user', 'admin', 'super'] as readonly ContractRole[],
  otherRow: ['admin', 'super'] as readonly ContractRole[],
};

// =============================================================================
// Read contract: callers x row states of the read rule (hidden statuses, read conditions
// `access.readWhen`, mirror fields, owners). Checked against `readAccessRefusal` and
// `readFilterOf` (crud/__tests__/access.contract.test.ts) and against the generated select
// policies on the database harness (contractSql.ts). Written by hand from the rules.
// =============================================================================

export {
  readBrandEntity,
  readNoticeEntity,
  readOrderEntity,
  readOrderLineEntity,
  readProductEntity,
} from './testEntities';

/** Callers of a read: `owner` is a signed-in user who owns the row, `user` one who does not. */
export const CONTRACT_READ_CALLERS = ['guest', 'user', 'owner', 'admin', 'super'] as const;
export type ContractReadCaller = (typeof CONTRACT_READ_CALLERS)[number];

/**
 * Row states, each read by the listed callers:
 * - `readNoticeEntity` (read guest, owner createdById; starts on or before today in Paris, ends
 *   on or after it, published at or before now): `inside` the window and published; `before`
 *   (starts tomorrow); `after` (ended yesterday); `unpublished` (published in an hour); `draft`
 *   (inside, status draft); `endEmpty` (no end date: the condition fails, the row is hidden).
 * - `readProductEntity` (read guest, no owner; brandStatus mirrors the brand's status, read when
 *   'available'): `brandAvailable`; `brandHidden` (brand in draft); `noBrand` (no brand: the
 *   mirror is empty); `productDraft` (available brand, product in draft).
 * - `readOrderLineEntity` (read admin, owner orderUserId = mirror of the order's userId):
 *   `ownOrder` (the caller's order), `otherOrder` (another customer's).
 */
export const CONTRACT_READS = {
  notice: {
    inside: ['guest', 'user', 'owner', 'admin', 'super'],
    before: ['owner', 'admin', 'super'],
    after: ['owner', 'admin', 'super'],
    unpublished: ['owner', 'admin', 'super'],
    draft: ['owner', 'admin', 'super'],
    endEmpty: ['owner', 'admin', 'super'],
  },
  product: {
    brandAvailable: ['guest', 'user', 'owner', 'admin', 'super'],
    brandHidden: ['admin', 'super'],
    noBrand: ['admin', 'super'],
    productDraft: ['admin', 'super'],
  },
  orderLine: {
    ownOrder: ['owner', 'admin', 'super'],
    otherOrder: ['admin', 'super'],
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, readonly ContractReadCaller[]>>>>;
