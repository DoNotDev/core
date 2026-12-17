// packages/core/schemas/src/common/crud/serviceWrites.ts

/**
 * @fileoverview The client side of the CRUD service's writes
 * @description One way every client adapter writes (`FunctionsAdapter`,
 * `SupabaseCrudAdapter`): through the CRUD service's callables, never straight to the
 * database. Callable `<op>_<collection>`; requests:
 * - `create_<collection>` `{ payload, idempotencyKey }`
 * - `update_<collection>` `{ id, payload, idempotencyKey }` (a `set` is a whole-row update)
 * - `delete_<collection>` `{ id }`
 * - `bulk_<collection>` {@link BulkRequest}
 * A create or update replies with the stored row (an object with its string `id`); a bulk with
 * its outcome (`validateBulkOutcome`). A write to a read-only view entity (`view`) is refused
 * before any call ({@link assertNotView}). The service's refusal keeps its code and message;
 * any other failure is wrapped (`wrapCrudError`).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import * as v from 'valibot';

import {
  BulkCollisionError,
  DoNotDevError,
  ERROR_CODES,
  IDEMPOTENCY_KEY_FIELD,
  type BulkOperations,
  type BulkResult,
  type ICallableProvider,
} from '@donotdev/types';
import { generateUUID, wrapCrudError } from '@donotdev/utils/server';

import { getEntityByCollection } from '../entityRegistry';
import { assertNotView } from './access';
import { BulkRequestSchema, detectBulkCollisions, validateBulkOutcome } from './bulk';
import type { BulkRequest } from './bulk';

/**
 * A write of the CRUD service (`<op>_<collection>`).
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export type ServiceWriteOp = 'create' | 'update' | 'delete' | 'bulk';

/**
 * The request body of each service write.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface ServiceWriteRequests {
  create: { payload: Record<string, unknown>; [IDEMPOTENCY_KEY_FIELD]: string };
  update: { id: string; payload: Record<string, unknown>; [IDEMPOTENCY_KEY_FIELD]: string };
  delete: { id: string };
  bulk: BulkRequest;
}

/**
 * The callable of a service write.
 *
 * @param op - The write
 * @param collection - The entity's collection
 * @returns `<op>_<collection>`
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function serviceWriteName(op: ServiceWriteOp, collection: string): string {
  return `${op}_${collection}`;
}

/** The row a create or update replies with. */
const SERVICE_ROW_SCHEMA = v.looseObject({ id: v.string() });

/**
 * The service writes of a client adapter.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface ServiceWrites {
  /** Creates a row: the stored row */
  create(collection: string, payload: Record<string, unknown>): Promise<Record<string, unknown> & { id: string }>;
  /** Updates a row with `payload` (all of it for a `set`): the stored row */
  update(collection: string, id: string, payload: Record<string, unknown>): Promise<Record<string, unknown> & { id: string }>;
  /** Deletes a row */
  delete(collection: string, id: string): Promise<void>;
  /**
   * A bulk: an id in two buckets throws {@link BulkCollisionError} before any call; an empty
   * bulk is a zeroed result without a call; the reply is validated (`validateBulkOutcome`).
   */
  bulk<T extends Record<string, unknown>>(collection: string, ops: BulkOperations<T>): Promise<BulkResult>;
}

/**
 * The service writes through `callable`.
 *
 * @param callable - The app's callable provider (routes `<op>_<collection>` to the service)
 * @param context - The adapter's name, in wrapped errors (`FunctionsAdapter`)
 * @returns The writes
 * @throws {DoNotDevError} (from each write) `permission-denied` on a view entity, the service's
 *   refusal, `validation-failed` on a malformed request or reply, else the wrapped failure
 *
 * @example
 * ```typescript
 * const writes = serviceWrites(getProvider('callable'), 'FunctionsAdapter');
 * const row = await writes.create('products', { name: 'Serum' });
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export function serviceWrites(callable: ICallableProvider, context: string): ServiceWrites {
  /** Refuses a view entity, then calls; failures keep the service's error, else are wrapped. */
  async function call<Op extends ServiceWriteOp>(
    op: Op,
    collection: string,
    body: ServiceWriteRequests[Op],
    id?: string
  ): Promise<unknown> {
    const entity = getEntityByCollection(collection);
    if (entity) assertNotView(entity, op);
    try {
      return await callable.call<ServiceWriteRequests[Op], unknown>(serviceWriteName(op, collection), body);
    } catch (error) {
      throw wrapCrudError(error, context, op, collection, id);
    }
  }

  /** The stored row of a create or update reply. */
  function rowOf(reply: unknown, op: ServiceWriteOp, collection: string, id?: string) {
    const parsed = v.safeParse(SERVICE_ROW_SCHEMA, reply);
    if (!parsed.success) {
      throw wrapCrudError(new Error('The CRUD service returned no row'), context, op, collection, id);
    }
    return parsed.output;
  }

  return {
    async create(collection, payload) {
      const reply = await call('create', collection, { payload, [IDEMPOTENCY_KEY_FIELD]: generateUUID() });
      return rowOf(reply, 'create', collection);
    },

    async update(collection, id, payload) {
      const reply = await call('update', collection, { id, payload, [IDEMPOTENCY_KEY_FIELD]: generateUUID() }, id);
      return rowOf(reply, 'update', collection, id);
    },

    async delete(collection, id) {
      await call('delete', collection, { id }, id);
    },

    async bulk(collection, ops) {
      const collision = detectBulkCollisions({
        // why: CrudCreateInput<T> rows are records; the collision check reads their optional id
        inserts: ops.inserts as Array<{ id?: string; [k: string]: unknown }> | undefined,
        updates: ops.updates,
        deletes: ops.deletes,
      });
      if (collision.where !== null) throw new BulkCollisionError(collision.collisions, collision.where);
      const inserts = ops.inserts ?? [];
      const updates = ops.updates ?? [];
      const deletes = ops.deletes ?? [];
      if (inserts.length === 0 && updates.length === 0 && deletes.length === 0) {
        return { insertedIds: [], updatedIds: [], deletedIds: [], failed: [] };
      }
      const request = v.safeParse(BulkRequestSchema, { inserts, updates, deletes });
      if (!request.success) {
        throw new DoNotDevError(`${context}.bulk(${collection}): invalid bulk request payload`, ERROR_CODES.VALIDATION_FAILED, {
          source: 'validation',
          details: { issues: request.issues },
        });
      }
      const reply = await call('bulk', collection, request.output);
      try {
        return validateBulkOutcome(request.output, reply);
      } catch (error) {
        throw new DoNotDevError(`${context}.bulk(${collection}): malformed service response`, ERROR_CODES.VALIDATION_FAILED, {
          source: 'validation',
          details: { issues: error instanceof v.ValiError ? error.issues : undefined },
          originalError: error instanceof Error ? error : new Error(String(error)),
        });
      }
    },
  };
}
