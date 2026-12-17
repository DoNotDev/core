// packages/core/types/src/crud/types.ts

/**
 * @fileoverview CRUD Types
 * @description Type definitions for CRUD domain. Defines entity types, field types, and CRUD-related interfaces.
 * Uses unified FeatureStatus enum for feature state management.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { ReactNode } from 'react';

import type { FieldValues } from 'react-hook-form';

import type { FeatureStatus } from '../common';
import type { ErrorCode } from '../errors/errorClasses';

import type { CrudOperator, OrderDirection, ListSchemaType } from './constants';
import type { dndevSchema, EntityField } from './schemas';

// =============================================================================
// Hook API Types
// =============================================================================

/**
 * Payload for create flows (`add`, bulk `inserts`) before the document has a
 * stable `id` (server- or client-generated). Matches runtime: optimistic add
 * mints a temp id; the create schema validates this shape.
 *
 * Plain `Omit` (not a conditional type): generic code over an entity
 * (`useCrud(entity)` with `E extends AnyEntity`) can pass its rows, which a
 * conditional type would defer and reject.
 *
 * @version 0.2.0
 * @since 0.2.0
 */
export type CrudCreateInput<T> = Omit<T, 'id'>;

/**
 * CRUD API type - complete interface for useCrud hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface CrudAPI<T = unknown> {
  /**
   * Unified feature status - single source of truth for CRUD state.
   * - `initializing`: CRUD is loading/initializing
   * - `ready`: CRUD fully operational
   * - `degraded`: CRUD unavailable (feature not installed/consent not given)
   * - `error`: CRUD encountered error
   */
  status: FeatureStatus;
  /** Loading state for async operations */
  loading: boolean;
  /** Last error encountered */
  error: Error | null;
  /** Fetch single document by ID */
  get: (id: string) => Promise<T | null>;
  /**
   * Set/replace document by ID.
   * @returns The stored values the backend returned (cached), `undefined` when the CRUD service is not ready
   * @since 0.3.0 returns the stored values (was `void`)
   */
  set: (
    id: string,
    data: T,
    options?: { showSuccessToast?: boolean }
  ) => Promise<Record<string, unknown> | undefined>;
  /**
   * Partial update document by ID.
   * @returns The stored values the backend returned (cached), `undefined` when the CRUD service is not ready
   * @since 0.3.0 returns the stored values (was `void`)
   */
  update: (
    id: string,
    data: Partial<T>,
    options?: { showSuccessToast?: boolean }
  ) => Promise<Record<string, unknown> | undefined>;
  /**
   * Logical delete (CRUD rule 3): the update `{ status: 'deleted' }`. Required fields left
   * empty never block it; the row leaves public reads. `delete` is the hard delete.
   * @since 0.3.0
   */
  remove: (id: string) => Promise<void>;
  /** Hard delete by ID (the row is gone); `remove` is the logical delete */
  delete: (
    id: string,
    options?: { showSuccessToast?: boolean }
  ) => Promise<void>;
  /** Add new document (auto-generated ID) */
  add: (
    data: CrudCreateInput<T>,
    options?: { showSuccessToast?: boolean }
  ) => Promise<string>;
  /** Query collection with filters */
  query: (options: QueryOptions) => Promise<T[]>;
  /** Subscribe to document changes */
  subscribe: (
    id: string,
    callback: (data: T | null, error?: Error) => void
  ) => () => void;
  /** Subscribe to collection changes */
  subscribeToCollection: (
    options: QueryOptions,
    callback: (data: T[], error?: Error) => void
  ) => () => void;
  /** Invalidate cache for this collection (TanStack Query) */
  invalidate: () => Promise<void>;
  /** Whether CRUD is available and operational */
  isAvailable: boolean;
}

// =============================================================================
// Template Types
// =============================================================================

/**
 * Base props for entity templates
 * @template T - The form values type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface EntityTemplateProps<T extends FieldValues> {
  /** The DoNotDev schema for the entity */
  schema: dndevSchema<T>;

  /** Optional overrides for field configuration */
  fieldOverrides?: Partial<Record<keyof T, Partial<EntityField>>>;
}

/**
 * Column definition for list views
 * @template T - The item type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface ColumnDef<T extends FieldValues> {
  /** Key in the data object */
  key: keyof T;

  /** Display label */
  label: string;

  /** Optional custom render function */
  render?: (value: T[keyof T], row: T) => ReactNode;
}

// =============================================================================
// Bulk CRUD Types
// =============================================================================

/**
 * Input shape for a bulk CRUD operation. All three fields are optional — callers
 * include only the buckets they need. Items are processed in input order per
 * bucket and returned in the same order in {@link BulkResult}.
 *
 * Semantics:
 * - Partial success: each row succeeds or fails on its own. Rows that worked
 *   stay written (no rollback); rows that failed are listed in
 *   {@link BulkResult.failed} with the reason.
 * - Collision rejection: an id appearing in both `updates` and `deletes`, or both
 *   `inserts` and `updates`, fails up-front with {@link BulkCollisionError}.
 * - Empty bulk (`{}`) is a no-op that returns a zeroed {@link BulkResult}
 *   without hitting the adapter.
 *
 * @template T - Entity type for the collection. Must be an object so PII
 *   encryption, cache merging and adapter mapping can treat each row as a
 *   `Record<string, unknown>`.
 *
 * @example
 * const ops: BulkOperations<Event> = {
 *   inserts: [{ title: 'A' }, { title: 'B' }],
 *   updates: [{ id: 'e1', patch: { title: 'renamed' } }],
 *   deletes: ['e2', 'e3'],
 * };
 *
 * @version 0.1.0
 * @since 0.2.0
 * @author AMBROISE PARK Consulting
 */
export interface BulkOperations<T extends Record<string, unknown>> {
  /** New rows to insert. IDs are server-assigned and returned in {@link BulkResult.insertedIds}. */
  inserts?: CrudCreateInput<T>[];
  /**
   * Partial updates keyed by id. `patch` is a shallow merge on top of the stored row.
   * `expectedUpdatedAt` (optimistic locking, as HTTP `If-Match`): the stored row's
   * `updatedAt` the patch was made from, exactly as read (Supabase keeps microseconds:
   * never round it through `Date`). When the stored row's version differs, the row is not
   * written: it fails with `code: 'conflict'` (`i18nKey: 'crud:form.conflict'`).
   * Supabase, Firestore (transaction) and demo check it; REST, GraphQL and the functions
   * adapter ignore it. Without it, the update is written as before.
   */
  updates?: Array<{ id: string; patch: Partial<T>; expectedUpdatedAt?: string }>;
  /** IDs to delete. */
  deletes?: string[];
}

/**
 * One row of a bulk operation that was not written.
 *
 * @version 0.1.1
 * @since 0.2.3
 * @author AMBROISE PARK Consulting
 */
export interface BulkFailure {
  /** Bucket the row came from. */
  op: 'insert' | 'update' | 'delete';
  /** Record id (updates and deletes). */
  id?: string;
  /** Position in `inserts` (inserted rows have no id yet). */
  index?: number;
  /** Why the row was not written (backend message, or access denied / not found). */
  error: string;
  /** Entity field that failed, when the backend names one (e.g. a Postgres CHECK violation). */
  field?: string;
  /** i18n key of the client message for that failure (`{{field}}` = field label). */
  i18nKey?: string;
  /**
   * Code of an app rule the database refused the row with: an exception whose message is
   * `<code>` or `<code>:<detail>` (snake_case code, e.g. `publish_blocked:image` →
   * `publish_blocked`). Clients translate it from the app's errors namespace
   * (`AppConfig.crud.errorsNamespace`), else show the generic failure; never the raw text.
   * @since 0.3.10
   */
  reason?: string;
  /**
   * Framework error code, when the adapter maps the backend's one (Supabase:
   * `permission-denied` for a write the database refused, `rate-limit-exceeded` for the
   * entity's create rate limit, `already-exists` for a duplicate unique key; every
   * version-checking adapter: `conflict` for an update whose `expectedUpdatedAt` no longer
   * matches the stored row, nothing written). Detect failures by code, never by `error` text.
   */
  code?: ErrorCode;
}

/**
 * Result of a bulk CRUD operation: partial success. Rows that were written are
 * listed per bucket in input order; rows that were not are in `failed`. Nothing
 * that succeeded is rolled back.
 *
 * @example
 * const r: BulkResult = await adapter.bulk('products', {
 *   updates: [{ id: 'p1', patch: { size: '50 ml' } }, { id: 'p2', patch: { size: '50 ml' } }],
 * });
 * r.updatedIds; // ['p1']
 * r.failed;     // [{ op: 'update', id: 'p2', error: 'Update affected 0 rows: …' }]
 *
 * @version 0.2.0
 * @since 0.2.0
 * @author AMBROISE PARK Consulting
 */
export interface BulkResult {
  /** Server-assigned IDs of the inserted rows, in input order of the inserts that succeeded. */
  insertedIds: string[];
  /** IDs that were updated, in input order. */
  updatedIds: string[];
  /** IDs that were deleted, in input order. */
  deletedIds: string[];
  /** Rows that were not written, with the reason. Empty when everything succeeded. */
  failed: BulkFailure[];
  /**
   * Stored rows of the inserts, aligned index by index with `insertedIds` (each row's `id`
   * is the id at the same index), as `get()` returns them: backend defaults, `updatedAt` and
   * generated columns included. Present only when the backend returns the rows in the same
   * request; absent means the caller uses the values it wrote.
   */
  insertedRows?: Record<string, unknown>[];
  /**
   * Stored rows of the updates, aligned index by index with `updatedIds`. Same contract as
   * `insertedRows`: present only when the backend returns the rows in the same request.
   */
  updatedRows?: Record<string, unknown>[];
}

// =============================================================================
// Query Types
// =============================================================================

export type { CrudOperator, OrderDirection, ListSchemaType } from './constants';

/** Single where clause for a query. operator accepts CrudOperator or string so consumer code can use variables or literals ('in', '==', etc.) without importing CRUD_OPERATORS. */
export interface QueryWhereClause {
  field: string;
  operator: CrudOperator;
  value: unknown;
}

/** Order-by clause for a query. direction accepts 'asc' | 'desc' or string so consumer code can use variables. */
export interface QueryOrderBy {
  field: string;
  direction?: OrderDirection;
}

/**
 * Query options for collection queries.
 * Provider-agnostic — each adapter maps these to its native query API.
 *
 * Default `limit` is **1000** (server max: 1000). For collections > 1000 items,
 * use server-side pagination with `startAfter` cursor.
 *
 * @example
 * // Fetch all (up to 1000)
 * { where: [{ field: 'status', operator: '==', value: 'available' }] }
 *
 * @example
 * // Paginate server-side
 * { limit: 50, startAfter: lastCursorId }
 */
export interface QueryOptions {
  where?: QueryWhereClause[];
  orderBy?: QueryOrderBy[];
  /** Max items to fetch. Default: 1000, max: 1000. Use server pagination for larger collections. */
  limit?: number;
  /** Opaque keyset cursor: the previous page's `lastVisible` (`encodeKeysetCursor`) */
  startAfter?: string | null;
  /**
   * Also count every matching row (`PaginatedQueryResult.total`). An exact count reads every
   * matching row: ask only when the page shows the total. Default false (no `total`).
   */
  count?: boolean;
}

/**
 * Paginated query result returned by adapter.query().
 * @template T - The entity type
 */
export interface PaginatedQueryResult<T> {
  items: T[];
  total?: number;
  hasMore?: boolean;
  /** Opaque cursor for the next page */
  lastVisible?: string | null;
}

/**
 * Return shape of the CRUD list-query option builder
 * (`CrudService.getListQueryOptions` / `getListQueryOptionsImpl`).
 *
 * This is the TanStack-compatible descriptor handed to `useQuery()`. Lifted
 * into `@donotdev/core` so the CRUD facade and its impl can both annotate
 * their return types against a single source — the inferred-only shape
 * caused circular type inference (TS7023) after the 1949-LOC CrudService
 * split.
 *
 * **Invariant:** `queryKey[3]` is `JSON.stringify(queryOptions)` — list and
 * listCard views share the same key, yielding one network read.
 *
 * @template T - The entity type in list items
 */
export interface CrudListQuery<T> {
  readonly queryKey: readonly ['crud', string, 'query', string];
  /**
   * Receives TanStack's query context; `client` (the request's QueryClient on the
   * server) selects a request-scoped adapter when one is bound.
   */
  readonly queryFn: (context: {
    client: object;
  }) => Promise<PaginatedQueryResult<T>>;
  readonly staleTime: number;
}

/**
 * Return shape of the CRUD single-document query option builder
 * (`CrudService.getDocQueryOptions` / `getDocQueryOptionsImpl`).
 *
 * TanStack-compatible descriptor for `useQuery()`. See `CrudListQuery` for
 * the rationale behind promoting this shape into core types.
 *
 * @template T - The document entity type
 */
export interface CrudDocQuery<T> {
  readonly queryKey: readonly ['crud', string, 'get', string];
  /**
   * Receives TanStack's query context; `client` (the request's QueryClient on the
   * server) selects a request-scoped adapter when one is bound.
   */
  readonly queryFn: (context: { client: object }) => Promise<T | null>;
  readonly staleTime: number;
}

// =============================================================================
// Subscription Types
// =============================================================================

/** Callback for single-document subscriptions */
export type DocumentSubscriptionCallback<T> = (
  data: T | null,
  error?: Error
) => void;

/** Callback for collection subscriptions */
export type CollectionSubscriptionCallback<T> = (
  data: T[],
  error?: Error
) => void;

// =============================================================================
// CRUD Operation Options
// =============================================================================

/** Options for CRUD operations */
export interface CrudOperationOptions {
  /** AbortSignal to cancel the operation */
  signal?: AbortSignal;
  /**
   * Writes (`add`, `set`, `update`, `bulk`): the collection's read schema (the one `get`
   * takes). The returned stored rows are filtered with it for the requester (`Caller`:
   * role, tier, owner fields), so the cache never holds a field the requester cannot read.
   * @since 0.3.0
   */
  readSchema?: dndevSchema<unknown>;
  /**
   * `update`: the stored row as the caller last read it (entity field names; the CRUD
   * service passes the row it holds). The adapter's write check (`assertCanWrite`) then
   * counts only the values that differ from it, so a locked field sent unchanged passes as
   * it does in the database and the CRUD functions, and checks the owner fields it carries.
   * Without it every sent locked field counts as a change.
   * @since 0.3.16
   */
  stored?: Readonly<Record<string, unknown>> | null;
}

/**
 * Options of `ICrudAdapter.query`: the {@link CrudOperationOptions} plus the kind of read.
 *
 * @version 0.1.0
 * @since 0.3.14
 */
export interface QueryOperationOptions extends CrudOperationOptions {
  /**
   * A report read (`useReport`): a read-only view, not a collection of records. The rows
   * are returned as the view gives them: the adapter adds no key (`id`) nor framework
   * column (`status`) to the select or the rows, and no default order (the backend's
   * order unless `orderBy` is given); a cursor (`startAfter`) needs an `orderBy`.
   * Columns are still the schema's fields visible to the requester.
   * Supabase reads views this way; adapters without views (Firestore, functions, demo,
   * REST, GraphQL) read the collection as an ordinary query.
   * @since 0.3.14
   */
  report?: boolean;
}
