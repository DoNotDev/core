// packages/core/hooks/src/core/navigationReads.ts

/**
 * @fileoverview Navigation reads - the first reads of the page an in-app navigation opens
 * @description The next page renders in a transition, off screen, where its `useQuery`
 * observers are not mounted, so none of its reads start and the page would appear empty, on
 * its own loading state. `useQuery` starts them here instead, and the layout
 * (`NavigationHold`, @donotdev/ui) keeps the current page until they settle.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import { QueryObserver } from '@tanstack/react-query';
import type { QueryClient, UseQueryOptions } from '@tanstack/react-query';

import { useNavigationStore } from '@donotdev/stores';

/** Reads started while a navigation is in progress, not settled yet. */
const reads = new Set<Promise<void>>();

/** Releases of the results kept for the next page, until the navigation ends. */
const kept = new Set<() => void>();

/**
 * Keeps a query in the cache until the navigation ends, whatever its `gcTime`: nothing observes
 * it while the next page is off screen, so a `gcTime: 0` query (`useReport`) would be dropped as
 * it settles, and each render of the page would read it again without end.
 */
function keepUntilShown<TData, TError>(client: QueryClient, options: UseQueryOptions<TData, TError>): void {
  if (kept.size === 0) {
    const stop = useNavigationStore.subscribe((state) => {
      if (state.navigating) return;
      stop();
      for (const release of kept) release();
      kept.clear();
    });
  }
  const { queryKey, queryFn, gcTime } = options;
  // Holds the query only (`enabled: false`): `fetchQuery` below reads it
  const observer = new QueryObserver(client, { queryKey, queryFn, gcTime, enabled: false });
  kept.add(observer.subscribe(() => {}));
}

/**
 * While an in-app navigation is in progress, starts a query that has no data yet. Reads of one
 * render start together (no waterfall); TanStack shares the read already in flight. One
 * attempt: a read that fails settles too, and the page, once shown, reads it again with its
 * own retries and error state. The result, data or error, stays until the page is shown.
 *
 * @param client - The query client
 * @param options - The query's options, after `useQuery` ran on them (its `initialData` is in the cache)
 * @internal
 */
export function readForNavigation<TData, TError>(
  client: QueryClient,
  options: UseQueryOptions<TData, TError>
): void {
  const { queryKey, queryFn, gcTime } = options;
  if (!useNavigationStore.getState().navigating || typeof queryFn !== 'function') return;
  const state = client.getQueryState(queryKey);
  if (state && (state.data !== undefined || state.error)) return;

  keepUntilShown(client, options);
  const settled = () => {
    reads.delete(read);
  };
  const read: Promise<void> = client
    .fetchQuery({ queryKey, queryFn, gcTime, retry: false })
    .then(settled, settled);
  reads.add(read);
}

/**
 * The navigation reads still in flight.
 *
 * @returns A promise settled with all of them, or null when none is in flight
 * @internal
 */
export function pendingNavigationReads(): Promise<unknown> | null {
  return reads.size > 0 ? Promise.all(reads) : null;
}
