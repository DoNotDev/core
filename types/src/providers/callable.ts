// packages/core/types/src/providers/callable.ts

/**
 * @fileoverview Callable Provider Interface
 * @description Provider-agnostic interface for invoking server-side functions.
 * Firebase uses `httpsCallable`; Supabase uses `functions.invoke()`.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

// =============================================================================
// Callable Provider
// =============================================================================

/**
 * Header carrying a write's idempotency key (IETF `Idempotency-Key`). The server reads it first,
 * else the body field {@link IDEMPOTENCY_KEY_FIELD}.
 *
 * @since 0.5.0
 */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/**
 * Body field carrying a write's idempotency key, for transports that send no request headers
 * (Firebase `httpsCallable`, GraphQL). The header wins when both are sent.
 *
 * @since 0.5.0
 */
export const IDEMPOTENCY_KEY_FIELD = 'idempotencyKey';

/**
 * Merges a write's idempotency key into a call's data as the body field
 * {@link IDEMPOTENCY_KEY_FIELD}, for providers whose transport sends no request headers.
 *
 * @param data - The call's data, which must be a plain object
 * @param key - The idempotency key
 * @returns A copy of `data` carrying the key
 * @throws {Error} When `data` is not a plain object: a dropped key would turn a retried write into a second write
 *
 * @since 0.5.0
 */
export function withIdempotencyKey(data: unknown, key: string): Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(
      `An idempotency key needs object call data (sent as the body field "${IDEMPOTENCY_KEY_FIELD}")`
    );
  }
  return { ...data, [IDEMPOTENCY_KEY_FIELD]: key };
}

/**
 * Options of one {@link ICallableProvider.call}.
 *
 * @version 0.2.0
 * @since 0.5.0
 */
export interface CallableOptions {
  /**
   * The write's idempotency key (one per user action, reused by a retry of that action). Each
   * provider sends it the way its transport can: the {@link IDEMPOTENCY_KEY_HEADER} header
   * (Supabase), else the body field {@link IDEMPOTENCY_KEY_FIELD} (Firebase, GraphQL: the call's
   * data must then be an object).
   */
  idempotencyKey?: string;
}

/**
 * Provider-agnostic interface for calling server-side functions.
 *
 * @example
 * ```typescript
 * const callable: ICallableProvider = new SupabaseCallableProvider(client);
 * const result = await callable.call<{ userId: string }, { success: boolean }>(
 *   'delete-account',
 *   { userId: '123' }
 * );
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 */
export interface ICallableProvider {
  call<TReq, TRes>(
    functionName: string,
    data: TReq,
    options?: CallableOptions
  ): Promise<TRes>;
}
