// packages/core/types/src/crud/adapter.ts

/**
 * @fileoverview CRUD Adapter Interface
 * @description Provider-agnostic interface for CRUD data access.
 * Any backend (Firestore, Supabase, REST, Postgres) must implement this contract.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import type { ListSchemaType } from './constants';
import type { Caller, dndevSchema } from './schemas';
import type {
  BulkOperations,
  BulkResult,
  CollectionSubscriptionCallback,
  CrudOperationOptions,
  DocumentSubscriptionCallback,
  PaginatedQueryResult,
  QueryOperationOptions,
  QueryOptions,
} from './types';

// =============================================================================
// ICrudAdapter Interface
// =============================================================================

/**
 * Provider-agnostic CRUD adapter interface.
 *
 * Implementations:
 * - `FirestoreAdapter` (Firestore direct)
 * - `FunctionsAdapter` (Firebase callable functions)
 * - Future: Supabase, REST, Postgres adapters
 *
 * @template All methods accept `dndevSchema` for validation/transformation.
 * Adapters that don't need schema can ignore it.
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface ICrudAdapter {
  /**
   * When true, this adapter enforces field-level security server-side.
   * Only server-side adapters (or `dbLevelSecurity` ones) may access entities with
   * restricted field visibility: an app field with a visibility other than 'guest'.
   * The base fields `defineEntity` adds (`BASE_FIELD_VISIBILITY`: id, status, createdAt,
   * updatedAt, createdById, updatedById) do not count at their default visibility: on a
   * direct adapter they are readable by whoever can read the document.
   * Defaults to false (direct/client-side adapters).
   */
  readonly serverSideOnly?: boolean;

  /**
   * When true, the database decides what a read returns and the framework visibility gate
   * is bypassed. Supabase (generated SQL): RLS enforces rows; column privileges restrict
   * `anon` to the guest fields (plus `id`, `status`, `updated_at`) of guest-readable
   * entities; `authenticated` columns are NOT restricted (users and admins share the
   * role), so a non-`guest` field of a row a user may read is readable through the API.
   * Without it (and without `serverSideOnly`), the adapter is direct: entities whose own
   * fields are all 'guest' are served, and their base system fields (id, status,
   * createdAt, updatedAt, createdById, updatedById) are readable by whoever can read
   * the document, whatever their `technical` / `hidden` / `admin` visibility.
   *
   * **Supabase:** requires RLS enabled on every table; `anon` column privileges come from
   * the SQL generator.
   * **Firestore:** Rules are row-level only — field-level filtering needs FunctionsAdapter.
   */
  readonly dbLevelSecurity?: boolean;

  /**
   * When true, the adapter runs the `contains` where operator (a part of a text column,
   * any case: SQL `ILIKE '%value%'`) in the database. Supabase: true. Firestore, the
   * Firebase functions, GraphQL, REST and demo adapters: absent (no substring query).
   * Search UIs read it (`CrudService.supportsContains()`) and offer a server text search
   * only when true; without it they offer none (`EntityList` keeps its client search).
   * Defaults to false.
   */
  readonly supportsContains?: boolean;

  /**
   * A view of this adapter whose reads run as the holder of `accessToken` (the
   * visitor's session during the server render). Only for adapters whose backend
   * verifies the token itself (`dbLevelSecurity`), so a forged token reads nothing.
   * Absent: the server render does not prefetch signed-in visitors' data.
   */
  forAccessToken?(accessToken: string): ICrudAdapter;

  /**
   * The signed-in caller this adapter's own session gives (uid, role, tier; a guest signed
   * out), for adapters whose browser writes reach the store directly (Firestore: from the ID
   * token claims, the caller its write check reads). The CRUD service validates a write for it
   * (CRUD rule 9: a required field is demanded from a caller who supplies it). UX pre-check
   * only: never sent as authority. Absent on adapters that write through a server: the service
   * then demands what every caller (the guest) must send, and the server decides with the
   * verified caller.
   *
   * @since 0.6.0
   */
  caller?(): Promise<Caller>;

  /** Fetch a single document by ID. Returns null if not found. */
  get<T>(
    collection: string,
    id: string,
    schema?: dndevSchema<unknown>,
    options?: CrudOperationOptions
  ): Promise<T | null>;

  /** Create a new document with auto-generated ID. Returns the ID + parsed data. */
  add<T>(
    collection: string,
    data: T,
    schema?: dndevSchema<T>,
    options?: CrudOperationOptions
  ): Promise<{ id: string; data: Record<string, unknown> }>;

  /**
   * Execute a bulk operation: many rows in as few round-trips as the backend allows.
   * - Partial success: rows that are written stay written; rows that fail are
   *   returned in `BulkResult.failed` with the reason (no rollback).
   * - Backends that return the stored rows in the same request fill
   *   `BulkResult.insertedRows` / `updatedRows` (aligned with the id arrays); the
   *   others leave them absent and the caller uses the values it wrote.
   * - Empty ops returns a zeroed BulkResult without wire contact.
   * - Throws only when the batch cannot be attempted at all (invalid input,
   *   id collision, no session).
   *
   * @example
   * const r = await adapter.bulk('events', { inserts: [{ title: 'A' }], deletes: ['x'] });
   * r.insertedIds; r.deletedIds;
   */
  bulk<T extends Record<string, unknown>>(
    collection: string,
    ops: BulkOperations<T>,
    schema?: dndevSchema<T>,
    options?: CrudOperationOptions
  ): Promise<BulkResult>;

  /**
   * Set/replace a document by ID (upsert semantics).
   *
   * @returns The written row's stored values: the full row as stored (filtered with
   * `options.readSchema` like `get`) when the backend returns it, otherwise the payload as stored. The
   * cache keeps it, so values the backend sets (timestamps, revisions, triggers)
   * need no refetch.
   * @since 0.3.0 returns the stored values (was `void`)
   */
  set<T>(
    collection: string,
    id: string,
    data: T,
    schema?: dndevSchema<T>,
    options?: CrudOperationOptions
  ): Promise<Record<string, unknown>>;

  /**
   * Partial update a document by ID.
   *
   * @returns The written row's stored values: the full row as stored (filtered with
   * `options.readSchema` like `get`) when the backend returns it, otherwise the patch as stored. The
   * cache merges it onto the cached row, so values the backend sets (timestamps,
   * revisions, triggers) need no refetch.
   * @since 0.3.0 returns the stored values (was `void`)
   */
  update<T>(
    collection: string,
    id: string,
    data: Partial<T>,
    options?: CrudOperationOptions
  ): Promise<Record<string, unknown>>;

  /** Delete a document by ID. */
  delete(
    collection: string,
    id: string,
    options?: CrudOperationOptions
  ): Promise<void>;

  /**
   * Query a collection with filters, ordering, and pagination. schemaType accepts
   * 'list' | 'listCard' or string. `operationOptions.report`: a read-only view read as a
   * report (rows as the view gives them, no `id` / `status` added, no default order);
   * see {@link QueryOperationOptions}.
   */
  query<T>(
    collection: string,
    options: QueryOptions,
    schema?: dndevSchema<unknown>,
    schemaType?: ListSchemaType | string,
    operationOptions?: QueryOperationOptions
  ): Promise<PaginatedQueryResult<T>>;

  /**
   * Subscribe to real-time changes on a single document.
   * Optional — adapters that don't support real-time can throw or return a no-op unsubscribe.
   */
  subscribe?<T>(
    collection: string,
    id: string,
    callback: DocumentSubscriptionCallback<T>,
    schema?: dndevSchema<unknown>
  ): () => void;

  /**
   * Subscribe to real-time changes on a collection query.
   * Optional — adapters that don't support real-time can throw or return a no-op unsubscribe.
   */
  subscribeToCollection?<T>(
    collection: string,
    options: QueryOptions,
    callback: CollectionSubscriptionCallback<T>,
    schema?: dndevSchema<unknown>
  ): () => void;
}
