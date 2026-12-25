import { workingDayOnOrBefore } from '../shared/holidays.ts'
import { addDays, addMonths, daysBetween, periodOf, periodRange, shiftPeriod } from '../shared/dates.ts'
import type { Budget, DateStr, Ore, Overview, PeriodKey, Recurring, Stats, Transaction, Upcoming } from '../shared/types.ts'
import type { Store } from './store.ts'

const sum = <T>(items: T[], amount: (item: T) => Ore) => items.reduce((total, item) => total + amount(item), 0)
const ofType = <T extends { type: string }>(items: T[], type: T['type']) => items.filter((i) => i.type === type)

/** The day the money moves, which can be a little before the day it is due. */
const payDate = (item: Recurring) => (item.earlyWhenClosed ? workingDayOnOrBefore(item.nextDate) : item.nextDate)
/** The date that decides which budget month something belongs to. */
const budgetDate = (t: Transaction) => t.countsOn ?? t.date

/** Turns every recurring item that has come due into a real transaction. Safe to call on every request. */
export function postDue(store: Store, userId: string, today: DateStr) {
  store.atomic(() => {
    for (const item of store.listRecurring(userId)) {
      if (!item.active || payDate(item) > today) continue
      while (payDate(item) <= today) {
        const date = payDate(item)
        store.saveTransaction(userId, {
          id: crypto.randomUUID(),
          type: item.type,
          amount: item.amount,
          date,
          countsOn: date === item.nextDate ? null : item.nextDate,
          categoryId: item.categoryId,
          note: item.name,
          source: 'recurring',
          recurringId: item.id,
          externalId: null,
          createdAt: new Date().toISOString(),
        })
        item.nextDate = addMonths(item.nextDate, item.everyMonths, item.day)
      }
      store.saveRecurring(userId, item)
    }
  })
}

/** The first date after today, for resuming something that was paused. */
export function skipToFuture(item: Recurring, today: DateStr): Recurring {
  let { nextDate } = item
  while (nextDate <= today) nextDate = addMonths(nextDate, item.everyMonths, item.day)
  return { ...item, nextDate }
}

function project(items: Recurring[], start: DateStr, end: DateStr): Upcoming[] {
  const upcoming: Upcoming[] = []
  for (const item of items) {
    if (!item.active) continue
    for (let date = item.nextDate; date <= end; date = addMonths(date, item.everyMonths, item.day)) {
      if (date < start) continue
      const { id, type, name, amount, categoryId } = item
      upcoming.push({ recurringId: id, type, name, amount, categoryId, date: payDate({ ...item, nextDate: date }) })
    }
  }
  return upcoming.sort((a, b) => a.date.localeCompare(b.date))
}

const savingIds = (store: Store, userId: string) =>
  new Set<string | null>(store.listCategories(userId).filter((c) => c.saving).map((c) => c.id))

function limitFor(budgets: Budget[], categoryId: string, period: PeriodKey): Ore {
  let latest: Budget | null = null
  for (const b of budgets) {
    if (b.categoryId === categoryId && b.from <= period && (!latest || b.from > latest.from)) latest = b
  }
  return latest?.amount ?? 0
}

export function getOverview(store: Store, userId: string, period: PeriodKey, today: DateStr): Overview {
  const { start, end } = periodRange(period, store.getSettings(userId).monthStartDay)
  const transactions = store.listTransactions(userId, { from: start, to: end })
  const upcoming = project(store.listRecurring(userId), start, end)
  const budgets = store.listBudgets(userId)

  const saving = savingIds(store, userId)
  const outgoing = ofType(transactions, 'expense')
  const bills = ofType(upcoming, 'expense')
  const incomeReceived = sum(ofType(transactions, 'income'), (t) => t.amount)
  const incomeExpected = sum(ofType(upcoming, 'income'), (u) => u.amount)
  const saved = sum(outgoing.filter((t) => saving.has(t.categoryId)), (t) => t.amount)
  const spent = sum(outgoing, (t) => t.amount) - saved
  const upcomingBills = sum(bills, (u) => u.amount)

  const categories = store.listCategories(userId)
    .map((c) => ({
      categoryId: c.id,
      budget: c.archived ? 0 : limitFor(budgets, c.id, period),
      spent: sum(outgoing.filter((t) => t.categoryId === c.id), (t) => t.amount),
      upcoming: sum(bills.filter((u) => u.categoryId === c.id), (u) => u.amount),
      archived: c.archived,
    }))
    // Removed categories still show in the months where they were used.
    .filter((c) => !c.archived || c.spent > 0 || c.upcoming > 0)
    .map(({ archived: _, ...c }) => c)

  const left = incomeReceived + incomeExpected - spent - saved - upcomingBills
  const daysLeft = today > end ? 0 : daysBetween(today < start ? start : today, end) + 1
  return {
    period, start, end, today,
    incomeReceived, incomeExpected, spent, saved, upcomingBills, left, daysLeft,
    perDay: daysLeft > 0 && left > 0 ? Math.floor(left / daysLeft) : 0,
    budgetTotal: sum(categories, (c) => c.budget),
    categories, upcoming, transactions,
  }
}

function runningTotal(expenses: Transaction[], start: DateStr, days: number): Ore[] {
  const perDay = new Array<Ore>(days).fill(0)
  for (const t of expenses) {
    const index = Math.max(0, daysBetween(start, budgetDate(t)))
    if (index < days) perDay[index] += t.amount
  }
  let total = 0
  return perDay.map((amount) => (total += amount))
}

export function getStats(store: Store, userId: string, period: PeriodKey, today: DateStr): Stats {
  const { monthStartDay } = store.getSettings(userId)
  const range = periodRange(period, monthStartDay)
  const previous = periodRange(shiftPeriod(period, -1), monthStartDay)
  const firstMonth = shiftPeriod(period, -5)
  const all = store.listTransactions(userId, { from: periodRange(firstMonth, monthStartDay).start, to: range.end })
  const inPeriod = (key: PeriodKey) => all.filter((t) => periodOf(budgetDate(t), monthStartDay) === key)

  const length = daysBetween(range.start, range.end) + 1
  const previousLength = daysBetween(previous.start, previous.end) + 1
  const elapsed = Math.max(0, Math.min(length, daysBetween(range.start, today) + 1))
  const finished = elapsed === length

  const saving = savingIds(store, userId)
  const spending = (items: Transaction[]) => ofType(items, 'expense').filter((t) => !saving.has(t.categoryId))
  const expenses = spending(inPeriod(period))
  const previousExpenses = spending(inPeriod(shiftPeriod(period, -1)))
  const cutoff = finished ? previous.end : addDays(previous.start, elapsed - 1)
  const samePoint = previousExpenses.filter((t) => t.date <= cutoff)
  const spentIn = (items: Transaction[], id: string) => sum(items.filter((t) => t.categoryId === id), (t) => t.amount)

  return {
    period,
    days: Array.from({ length }, (_, i) => addDays(range.start, i)),
    cumulative: runningTotal(expenses, range.start, elapsed),
    previousCumulative: runningTotal(previousExpenses, previous.start, previousLength),
    spent: sum(expenses, (t) => t.amount),
    saved: sum(ofType(inPeriod(period), 'expense').filter((t) => saving.has(t.categoryId)), (t) => t.amount),
    previousSpentSamePoint: sum(samePoint, (t) => t.amount),
    hasPrevious: previousExpenses.length > 0,
    categories: store.listCategories(userId)
      .map((c) => ({ categoryId: c.id, spent: spentIn(expenses, c.id), previousSamePoint: spentIn(samePoint, c.id) }))
      .filter((c) => c.spent > 0 || c.previousSamePoint > 0)
      .sort((a, b) => b.spent - a.spent),
    months: Array.from({ length: 6 }, (_, i) => {
      const key = shiftPeriod(firstMonth, i)
      const items = inPeriod(key)
      return {
        period: key,
        spent: sum(spending(items), (t) => t.amount),
        income: sum(ofType(items, 'income'), (t) => t.amount),
      }
    }),
  }
}
