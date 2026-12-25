import { createApi } from '../../api/app.ts'
import { MemoryStore, type UserData } from '../../api/memory-store.ts'
import { addMonths, shiftPeriod, todayIn } from '../../shared/dates.ts'
import { DEFAULT_CATEGORIES } from '../../shared/defaults.ts'
import type { Category, Recurring, Transaction } from '../../shared/types.ts'
import { setTransport } from './api.ts'

const KEY = 'lisa-preview-v2'
const USER = { id: 'preview', name: 'Preview' }

export const PREVIEW = import.meta.env.MODE === 'preview'

function sampleData(today: string): UserData {
  const categories: Category[] = DEFAULT_CATEGORIES.map((c, sort) => ({ id: c.icon, ...c, sort, archived: false }))
  const thisMonth = today.slice(0, 7)
  const firstMonth = shiftPeriod(thisMonth, -5)
  const transactions: Transaction[] = []
  let count = 0
  const add = (date: string, kr: number, categoryId: string, note: string) => {
    if (date > today) return
    transactions.push({
      id: `sample-${++count}`, type: 'expense', amount: Math.round(kr * 100), date, categoryId, note,
      source: 'manual', recurringId: null, externalId: null, createdAt: `${date}T12:00:00.000Z`,
    })
  }

  // Everyday spending: [day of month, kronor, category, note]. Shifted a little each month.
  const everyday: [number, number, string, string][] = [
    [2, 412.5, 'basket', 'ICA'], [3, 129, 'food', 'Lunch'], [5, 86, 'basket', 'Coop'], [6, 349, 'bag', 'Desk lamp'],
    [8, 534, 'basket', 'Willys'], [9, 185, 'ticket', 'Cinema'], [11, 145, 'food', 'Lunch'], [12, 168, 'heart', 'Pharmacy'],
    [14, 295, 'basket', 'ICA'], [16, 420, 'food', 'Dinner with friends'], [17, 118, 'basket', 'Coop'], [19, 599, 'bag', 'Winter shoes'],
    [20, 476, 'basket', 'Willys'], [22, 240, 'ticket', 'Concert'], [23, 135, 'food', 'Lunch'], [24, 389, 'basket', 'ICA'],
    [26, 160, 'dots', 'Haircut'], [27, 310, 'basket', 'Coop'], [28, 98, 'food', 'Coffee'],
  ]
  const scale = [0.9, 1.12, 0.85, 1.05, 1.2, 0.95]
  for (let m = 0; m < 6; m++) {
    const month = shiftPeriod(firstMonth, m)
    for (const [day, kr, category, note] of everyday) {
      add(`${month}-${String(day).padStart(2, '0')}`, Math.round(kr * scale[m]), category, note)
    }
  }

  // Six months of recurring items, posted by the app itself on first load.
  const base = { everyMonths: 1 as const, active: true, subscription: false, payee: '', mightCancel: false }
  const from = (day: number) => addMonths(`${firstMonth}-01`, 0, day)
  const recurring: Recurring[] = ([
    ['Salary', 26800, null, 25, { type: 'income' }],
    ['Rent', 8900, 'home', 1, {}],
    ['Savings transfer', 3000, 'piggy', 26, {}],
    ['Electricity', 420, 'zap', 27, {}],
    ['Broadband', 349, 'zap', 5, { subscription: true, payee: 'Internet provider' }],
    ['Phone plan', 249, 'zap', 28, { subscription: true, payee: 'Phone company' }],
    ['Travel card', 1020, 'bus', 2, { subscription: true, payee: 'Public transport' }],
    ['Gym', 399, 'heart', 29, { subscription: true, mightCancel: true }],
    ['Dental care plan', 105, 'heart', 15, { subscription: true, payee: 'Dentist' }],
    ['Music', 129, 'tv', 14, { subscription: true }],
    ['Film streaming', 139, 'tv', 18, { subscription: true, mightCancel: true }],
    ['Snapchat+', 49, 'tv', 27, { subscription: true, payee: 'Snap' }],
    ['Contact lenses', 540, 'heart', 10, { subscription: true, everyMonths: 3, payee: 'Optician' }],
  ] as [string, number, string | null, number, Partial<Recurring>][]).map(([name, kr, categoryId, day, extra]) => ({
    ...base, id: `recurring-${name}`, type: 'expense', name, amount: kr * 100, categoryId, day, nextDate: from(day), ...extra,
  }))

  const limits: Record<string, number> = { home: 8900, zap: 1050, basket: 2600, food: 900, bus: 1020, tv: 350, heart: 900, bag: 800, ticket: 500, piggy: 3000, dots: 300 }
  return {
    settings: { monthStartDay: 1, onboarded: true },
    categories,
    budgets: Object.entries(limits).map(([categoryId, kr]) => ({ categoryId, from: firstMonth, amount: kr * 100 })),
    transactions,
    recurring,
  }
}

function load(): Record<string, UserData> | null {
  try {
    const saved: Record<string, UserData> | null = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    // Data saved by an earlier preview has no colours yet.
    for (const category of saved?.[USER.id]?.categories ?? []) {
      category.color ??= DEFAULT_CATEGORIES.find((c) => c.icon === category.icon)?.color ?? 'denim'
    }
    return saved
  } catch {
    return null
  }
}

function keep(store: MemoryStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store.snapshot()))
  } catch {
    // Storage can be blocked; the preview still works until the page is closed.
  }
}

let store: MemoryStore

export function startPreview() {
  store = new MemoryStore(load() ?? { [USER.id]: sampleData(todayIn()) })
  setTransport(async (path, init) => {
    const api = createApi({ store, today: () => todayIn(), currentUser: () => USER })
    const response = await api.request(path, init)
    if (init.method !== 'GET') keep(store)
    return response
  })
}

/** Starts the preview again, with the sample month or as a brand new account. */
export function resetPreview(to: 'sample' | 'empty') {
  store = new MemoryStore(to === 'sample' ? { [USER.id]: sampleData(todayIn()) } : {})
  keep(store)
}
