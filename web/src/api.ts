import { QueryClient, useMutation, useQuery } from '@tanstack/react-query'
import type { BankStatus, Me, Overview, PeriodKey, Recurring, Stats, Transaction } from '../../shared/types.ts'

type Transport = (path: string, init: RequestInit) => Promise<Response>
let transport: Transport = (path, init) => fetch(path, init)

/** The preview swaps the network for an API running inside the page. */
export function setTransport(next: Transport) {
  transport = next
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await transport(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong. Try again.', response.status)
  return data
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2 },
  },
})

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => request<Me>('GET', '/me') })
export const useOverview = (period: PeriodKey) =>
  useQuery({ queryKey: ['overview', period], queryFn: () => request<Overview>('GET', `/overview/${period}`), placeholderData: (old) => old })
export const useStats = (period: PeriodKey) =>
  useQuery({ queryKey: ['stats', period], queryFn: () => request<Stats>('GET', `/stats/${period}`), placeholderData: (old) => old })
export const useRecurring = () => useQuery({ queryKey: ['recurring'], queryFn: () => request<Recurring[]>('GET', '/recurring') })
export const useBank = () => useQuery({ queryKey: ['bank'], queryFn: () => request<BankStatus>('GET', '/bank') })
export const useSearch = (search: string) =>
  useQuery({
    queryKey: ['search', search],
    queryFn: () => request<Transaction[]>('GET', `/transactions?search=${encodeURIComponent(search)}`),
    enabled: search.length > 0,
    placeholderData: (old) => old,
  })

/** Any change can affect totals on every screen, so everything is refreshed after a save. */
export function useSave() {
  return useMutation({
    mutationFn: ({ method, path, body }: { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown }) =>
      request<unknown>(method, path, body),
    onSuccess: () => queryClient.invalidateQueries(),
  })
}
