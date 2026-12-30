import type { BankConnection, BankRow, Budget, Category, Recurring, Settings, Transaction } from '../shared/types.ts'
import { DEFAULT_SETTINGS, type Store, type TransactionFilter } from './store.ts'

export interface UserData {
  settings: Settings
  categories: Category[]
  budgets: Budget[]
  transactions: Transaction[]
  recurring: Recurring[]
  bank: BankConnection | null
  bankRows: BankRow[]
}

const emptyUser = (): UserData => ({
  settings: { ...DEFAULT_SETTINGS }, categories: [], budgets: [], transactions: [], recurring: [], bank: null, bankRows: [],
})

/** Keeps everything in memory. Used by the tests and by the browser-only preview. */
export class MemoryStore implements Store {
  private users: Record<string, UserData>

  constructor(users: Record<string, UserData> = {}) {
    this.users = users
  }

  snapshot() {
    return structuredClone(this.users)
  }

  private user(id: string): UserData {
    return (this.users[id] ??= emptyUser())
  }

  private upsert<T extends { id: string }>(list: T[], item: T) {
    const index = list.findIndex((x) => x.id === item.id)
    if (index >= 0) list[index] = { ...item }
    else list.push({ ...item })
  }

  getSettings(userId: string) {
    return { ...this.user(userId).settings }
  }
  saveSettings(userId: string, settings: Settings) {
    this.user(userId).settings = { ...settings }
  }

  listCategories(userId: string) {
    return structuredClone(this.user(userId).categories).sort((a, b) => a.sort - b.sort)
  }
  saveCategory(userId: string, category: Category) {
    this.upsert(this.user(userId).categories, category)
  }

  listBudgets(userId: string) {
    return structuredClone(this.user(userId).budgets)
  }
  saveBudget(userId: string, budget: Budget) {
    const user = this.user(userId)
    user.budgets = user.budgets.filter((b) => b.categoryId !== budget.categoryId || b.from !== budget.from)
    user.budgets.push({ ...budget })
  }

  listTransactions(userId: string, { from, to, search, limit }: TransactionFilter) {
    const { transactions, categories } = this.user(userId)
    const needle = search?.toLowerCase()
    const matching = categories.filter((c) => needle && c.name.toLowerCase().includes(needle)).map((c) => c.id)
    return structuredClone(
      transactions
        .filter((t) => (!from || (t.countsOn ?? t.date) >= from) && (!to || (t.countsOn ?? t.date) <= to))
        .filter((t) => !needle || t.note.toLowerCase().includes(needle) || (t.categoryId !== null && matching.includes(t.categoryId)))
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, limit),
    )
  }
  getTransaction(userId: string, id: string) {
    return structuredClone(this.user(userId).transactions.find((t) => t.id === id) ?? null)
  }
  saveTransaction(userId: string, transaction: Transaction) {
    this.upsert(this.user(userId).transactions, transaction)
  }
  deleteTransaction(userId: string, id: string) {
    const user = this.user(userId)
    user.transactions = user.transactions.filter((t) => t.id !== id)
    for (const row of user.bankRows) if (row.transactionId === id) row.transactionId = null
  }

  listRecurring(userId: string) {
    return structuredClone(this.user(userId).recurring).sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.name.localeCompare(b.name))
  }
  saveRecurring(userId: string, recurring: Recurring) {
    this.upsert(this.user(userId).recurring, recurring)
  }
  deleteRecurring(userId: string, id: string) {
    const user = this.user(userId)
    user.recurring = user.recurring.filter((r) => r.id !== id)
    for (const t of user.transactions) if (t.recurringId === id) t.recurringId = null
  }

  getBank(userId: string) {
    return structuredClone(this.user(userId).bank)
  }
  saveBank(userId: string, connection: BankConnection | null) {
    this.user(userId).bank = structuredClone(connection)
  }
  listBankRows(userId: string) {
    return structuredClone(this.user(userId).bankRows).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  }
  saveBankRow(userId: string, row: BankRow) {
    this.upsert(this.user(userId).bankRows, row)
  }

  clear(userId: string) {
    this.users[userId] = { ...emptyUser(), bank: this.user(userId).bank }
  }

  atomic<T>(work: () => T): T {
    const before = structuredClone(this.users)
    try {
      return work()
    } catch (error) {
      this.users = before
      throw error
    }
  }
}
