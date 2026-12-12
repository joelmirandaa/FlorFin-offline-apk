import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from './api'
import type {
  Account,
  CalendarData,
  Card,
  Category,
  Dashboard,
  Installment,
  InstallmentDetail,
  InvoiceDetail,
  Me,
  Report,
  Subscription,
  Transaction,
} from './types'

export const keys = {
  me: ['me'] as const,
  lock: ['lock'] as const,
  categories: ['categories'] as const,
  accounts: ['accounts'] as const,
  cards: ['cards'] as const,
  invoice: (cardId: string, month: string) => ['cards', cardId, 'invoice', month] as const,
  transactions: (params: string) => ['transactions', params] as const,
  installments: ['installments'] as const,
  subscriptions: ['subscriptions'] as const,
  installment: (id: string) => ['installments', id] as const,
  dashboard: (month: string) => ['dashboard', month] as const,
  calendar: (month: string) => ['calendar', month] as const,
  reports: (from: string, to: string) => ['reports', from, to] as const,
}

export interface LockState {
  enabled: boolean
  biometric: boolean
  retryAfterSeconds?: number
}

export function useLockState() {
  return useQuery({
    queryKey: keys.lock,
    queryFn: () => api.get<LockState>('/api/lock'),
    retry: false,
    staleTime: Infinity,
  })
}

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => api.get<Me>('/api/auth/me'),
    retry: false,
    staleTime: Infinity,
  })
}

export function useCategories() {
  return useQuery({ queryKey: keys.categories, queryFn: () => api.get<Category[]>('/api/categories') })
}

export function useAccounts() {
  return useQuery({ queryKey: keys.accounts, queryFn: () => api.get<Account[]>('/api/accounts') })
}

export function useCards() {
  return useQuery({ queryKey: keys.cards, queryFn: () => api.get<Card[]>('/api/cards') })
}

export function useInvoice(cardId: string, month: string) {
  return useQuery({
    queryKey: keys.invoice(cardId, month),
    queryFn: () => api.get<InvoiceDetail>(`/api/cards/${cardId}/invoices/${month}`),
    enabled: Boolean(cardId && month),
    placeholderData: (previous) => previous,
  })
}

export function useTransactions(params: URLSearchParams) {
  const query = params.toString()
  return useQuery({
    queryKey: keys.transactions(query),
    queryFn: () => api.get<Transaction[]>(`/api/transactions?${query}`),
    placeholderData: (previous) => previous,
  })
}

export function useInstallments() {
  return useQuery({ queryKey: keys.installments, queryFn: () => api.get<Installment[]>('/api/installments') })
}

export function useSubscriptions() {
  return useQuery({ queryKey: keys.subscriptions, queryFn: () => api.get<Subscription[]>('/api/subscriptions') })
}

export function useInstallment(id: string | null) {
  return useQuery({
    queryKey: keys.installment(id ?? ''),
    queryFn: () => api.get<InstallmentDetail>(`/api/installments/${id}`),
    enabled: id !== null,
  })
}

export function useDashboard(month: string) {
  return useQuery({
    queryKey: keys.dashboard(month),
    queryFn: () => api.get<Dashboard>(`/api/dashboard?month=${month}`),
    placeholderData: (previous) => previous,
  })
}

export function useCalendar(month: string) {
  return useQuery({
    queryKey: keys.calendar(month),
    queryFn: () => api.get<CalendarData>(`/api/calendar?month=${month}`),
    placeholderData: (previous) => previous,
  })
}

export function useReports(from: string, to: string) {
  return useQuery({
    queryKey: keys.reports(from, to),
    queryFn: () => api.get<Report>(`/api/reports?from=${from}&to=${to}`),
    placeholderData: (previous) => previous,
  })
}

/**
 * Qualquer alteração financeira mexe em saldos, faturas e projeções: invalida tudo o que é calculado.
 * Categorias e o usuário ficam de fora.
 */
export function useFinanceMutation<TVariables, TResult = unknown>(fn: (variables: TVariables) => Promise<TResult>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      client.invalidateQueries({
        predicate: (query) => !['me', 'categories', 'lock'].includes(String(query.queryKey[0])),
      }),
  })
}
