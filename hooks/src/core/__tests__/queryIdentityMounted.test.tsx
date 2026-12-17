import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { afterEach, expect, it, vi } from 'vitest';

import { getQueryClient, syncQueryCacheIdentity } from '../queryClient';

const client = getQueryClient();
const key = ['identity-boundary', 'mounted-react'];

function Wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  client.clear();
});

// Expected failure documents F02; this is not a passing isolation guarantee.
it.fails('OPEN F02: a mounted React consumer drops A initialData through logout → B', async () => {
  syncQueryCacheIdentity('synthetic-A', true);
  const { result } = renderHook(() => useQuery({
    queryKey: key,
    initialData: { owner: 'synthetic-A' },
    enabled: false,
  }), { wrapper: Wrapper });

  expect(result.current.data).toEqual({ owner: 'synthetic-A' });
  act(() => {
    syncQueryCacheIdentity(null);
    syncQueryCacheIdentity('synthetic-B');
  });
  await waitFor(() => expect(result.current.data).toBeUndefined());
});

// The order of the auth store: cache identity first, then the user components read.
it('sign-out never asks again for what only the signed-in user read, public queries reload', async () => {
  const useUser = create<{ id: string | null }>(() => ({ id: 'synthetic-A' }));
  const own = vi.fn(async (id: string | null) => `own:${id}`);
  const perUser = vi.fn(async (id: string | null) => `per:${id}`);
  const open = vi.fn(async (id: string | null) => `public:${id}`);
  syncQueryCacheIdentity('synthetic-A');
  const { result } = renderHook(() => {
    const { id } = useUser();
    useQuery({ queryKey: ['own'], queryFn: () => own(id), enabled: id !== null });
    useQuery({ queryKey: ['per', id], queryFn: () => perUser(id), enabled: id !== null });
    return useQuery({ queryKey: ['public'], queryFn: () => open(id), staleTime: Infinity });
  }, { wrapper: Wrapper });
  await waitFor(() => expect(result.current.data).toBe('public:synthetic-A'));
  // past the task that refetches after the sign-in: what A just loaded is not asked again
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect([open, own, perUser].map((read) => read.mock.calls.length)).toEqual([1, 1, 1]);

  // Outside act, as an auth event: React renders on its own schedule.
  syncQueryCacheIdentity(null);
  useUser.setState({ id: null });

  await waitFor(() => expect(result.current.data).toBe('public:null'));
  expect(open).toHaveBeenCalledTimes(2);
  expect(own).toHaveBeenCalledTimes(1);
  expect(perUser).toHaveBeenCalledTimes(1);
});
