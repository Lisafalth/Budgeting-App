import type { BankConnection, BankRow, Budget, Category, DateStr, Recurring, Settings, Transaction } from '../shared/types.ts'

export interface TransactionFilter {
  /** Limits on the budget date: countsOn where set, otherwise the date itself. */
  from?: DateStr
  to?: DateStr
  /** Matches the note or the category name. */
  search?: string
  limit?: number
}

/**
 * Where data lives. Every method takes the user's id, so one person's data can
 * never be read or changed through another person's request.
 */
export interface Store {
  getSettings(userId: string): Settings
  saveSettings(userId: string, settings: Settings): void

  listCategories(userId: string): Category[]
  saveCategory(userId: string, category: Category): void

  listBudgets(userId: string): Budget[]
  saveBudget(userId: string, budget: Budget): void

  /** Newest first. */
  listTransactions(userId: string, filter: TransactionFilter): Transaction[]
  getTransaction(userId: string, id: string): Transaction | null
  saveTransaction(userId: string, transaction: Transaction): void
  deleteTransaction(userId: string, id: string): void

  listRecurring(userId: string): Recurring[]
  saveRecurring(userId: string, recurring: Recurring): void
  deleteRecurring(userId: string, id: string): void

  getBank(userId: string): BankConnection | null
  /** Null forgets the connection. Payments that were fetched are kept. */
  saveBank(userId: string, connection: BankConnection | null): void
  /** Newest first. */
  listBankRows(userId: string): BankRow[]
  saveBankRow(userId: string, row: BankRow): void

  /** Removes everything this person has saved, before a backup is restored. The bank connection stays. */
  clear(userId: string): void

  /** Runs several writes so that either all of them happen or none do. */
  atomic<T>(work: () => T): T
}

export const DEFAULT_SETTINGS: Settings = { monthStartDay: 1, onboarded: false }
