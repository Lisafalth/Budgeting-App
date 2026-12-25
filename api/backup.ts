import { z } from 'zod'
import { isDate } from '../shared/dates.ts'
import { MAX_AMOUNT } from '../shared/money.ts'
import { CATEGORY_COLORS, type BackupData } from '../shared/types.ts'
import type { Store } from './store.ts'

const id = z.string().min(1).max(64)
const date = z.string().refine(isDate)
const amount = z.number().int().min(1).max(MAX_AMOUNT)
const type = z.enum(['expense', 'income'])

/** A backup file comes from the user's device, so every value is checked like any other input. */
export const backupInput = z.object({
  app: z.literal('my-budget'),
  version: z.literal(1),
  settings: z.object({ monthStartDay: z.number().int().min(1).max(28), onboarded: z.boolean() }),
  categories: z.array(z.object({
    id, name: z.string().min(1).max(30), icon: z.string().max(20), color: z.enum(CATEGORY_COLORS),
    saving: z.boolean(), sort: z.number().int(), archived: z.boolean(),
  })).min(1).max(200),
  budgets: z.array(z.object({
    categoryId: id, from: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/), amount: z.number().int().min(0).max(MAX_AMOUNT),
  })).max(20_000),
  transactions: z.array(z.object({
    id, type, amount, date, countsOn: date.nullable(), categoryId: id.nullable(), note: z.string().max(120),
    source: z.enum(['manual', 'recurring', 'import']), recurringId: id.nullable(),
    externalId: z.string().max(200).nullable(), createdAt: z.string().max(40),
  })).max(100_000),
  recurring: z.array(z.object({
    id, type, name: z.string().min(1).max(60), amount, categoryId: id.nullable(),
    everyMonths: z.union([z.literal(1), z.literal(3), z.literal(12)]), day: z.number().int().min(1).max(31),
    nextDate: date, active: z.boolean(), subscription: z.boolean(), payee: z.string().max(60),
    mightCancel: z.boolean(), earlyWhenClosed: z.boolean(),
  })).max(1000),
  bankRows: z.array(z.object({
    id, accountId: z.string().max(200), ref: z.string().max(200).nullable(), date, type, amount, text: z.string().max(200),
    status: z.enum(['new', 'done', 'skipped']), transactionId: id.nullable(),
  })).max(100_000).default([]),
}).refine((b) => {
  const known = new Set(b.categories.map((c) => c.id))
  return b.budgets.every((x) => known.has(x.categoryId)) &&
    [...b.transactions, ...b.recurring].every((x) => (x.type === 'income' ? x.categoryId === null : x.categoryId !== null && known.has(x.categoryId)))
})

/** Everything gets new ids, so a backup can never touch rows that belong to someone else. */
export function restoreBackup(store: Store, userId: string, backup: BackupData) {
  const fresh = new Map([...backup.categories, ...backup.recurring, ...backup.transactions].map((x) => [x.id, crypto.randomUUID() as string]))
  const mapped = (old: string | null) => (old === null ? null : (fresh.get(old) ?? null))
  store.atomic(() => {
    const bank = store.getBank(userId)
    store.clear(userId)
    for (const c of backup.categories) store.saveCategory(userId, { ...c, id: fresh.get(c.id)! })
    for (const b of backup.budgets) store.saveBudget(userId, { ...b, categoryId: fresh.get(b.categoryId)! })
    for (const r of backup.recurring) store.saveRecurring(userId, { ...r, id: fresh.get(r.id)!, categoryId: mapped(r.categoryId) })
    for (const t of backup.transactions) {
      store.saveTransaction(userId, { ...t, id: fresh.get(t.id)!, categoryId: mapped(t.categoryId), recurringId: mapped(t.recurringId) })
    }
    for (const row of backup.bankRows) {
      store.saveBankRow(userId, { ...row, id: crypto.randomUUID(), transactionId: mapped(row.transactionId) })
    }
    // The backup may be older than the latest fetch, so the next one starts over.
    if (bank) store.saveBank(userId, { ...bank, lastTried: null, accounts: bank.accounts.map((a) => ({ ...a, syncedOn: null })) })
    store.saveSettings(userId, backup.settings)
  })
}
