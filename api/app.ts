import { Hono } from 'hono'
import { z } from 'zod'
import { addMonths, isDate, periodOf } from '../shared/dates.ts'
import { DEFAULT_CATEGORIES } from '../shared/defaults.ts'
import { MAX_AMOUNT } from '../shared/money.ts'
import { CATEGORY_COLORS, type BackupData, type Category, type DateStr, type Me, type Recurring, type Transaction } from '../shared/types.ts'
import { backupInput, restoreBackup } from './backup.ts'
import { getOverview, getStats, postDue, skipToFuture } from './budget.ts'
import type { Store } from './store.ts'

export interface ApiOptions {
  store: Store
  today: () => DateStr
  /** Who is asking. Null means not signed in. */
  currentUser: (request: Request) => { id: string; name: string } | null
}

/** An error whose message is meant to be shown to the person using the app. */
class UserError extends Error {
  status: 400 | 404
  constructor(message: string, status: 400 | 404 = 400) {
    super(message)
    this.status = status
  }
}

const amount = z.number().int().min(1, 'Enter an amount above zero').max(MAX_AMOUNT)
const date = z.string().refine((d) => isDate(d) && d >= '2000-01-01' && d < '2100-01-01', 'Enter a valid date')
const type = z.enum(['expense', 'income'])
const id = z.string().min(1).max(64)
const periodKey = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Unknown month')

const transactionInput = z.object({ type, amount, date, categoryId: id.nullable(), note: z.string().trim().max(120) })
const recurringInput = z.object({
  type, amount, categoryId: id.nullable(),
  name: z.string().trim().min(1, 'Give it a name').max(60),
  everyMonths: z.union([z.literal(1), z.literal(3), z.literal(12)]),
  nextDate: date,
  active: z.boolean().default(true),
  subscription: z.boolean().default(false),
  payee: z.string().trim().max(60).default(''),
  mightCancel: z.boolean().default(false),
  earlyWhenClosed: z.boolean().default(false),
})
const categoryInput = z.object({
  name: z.string().trim().min(1, 'Give the category a name').max(30),
  icon: z.string().max(20),
  color: z.enum(CATEGORY_COLORS),
  saving: z.boolean().default(false),
})
const startDay = z.number().int().min(1).max(28)
const firstPayment = z.object({ amount, date }).nullable()
const onboardingInput = z.object({ monthStartDay: startDay, salary: firstPayment, rent: firstPayment })

/** Creates the starting categories the first time someone uses the app. */
export function setUpUser(store: Store, userId: string) {
  store.atomic(() => {
    if (store.listCategories(userId).length > 0) return
    DEFAULT_CATEGORIES.forEach((c, sort) =>
      store.saveCategory(userId, { id: crypto.randomUUID(), ...c, sort, archived: false }))
  })
}

export function createApi({ store, today, currentUser }: ApiOptions) {
  const app = new Hono<{ Variables: { userId: string; userName: string } }>().basePath('/api')

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status)
    if (error instanceof z.ZodError) return c.json({ error: error.issues[0].message }, 400)
    if (error instanceof SyntaxError) return c.json({ error: 'That request could not be read' }, 400)
    console.error(error)
    return c.json({ error: 'Something went wrong. Try again.' }, 500)
  })

  app.use(async (c, next) => {
    const user = currentUser(c.req.raw)
    if (!user) return c.json({ error: 'Please sign in' }, 401)
    c.set('userId', user.id)
    c.set('userName', user.name)
    setUpUser(store, user.id)
    postDue(store, user.id, today())
    await next()
  })

  /** Checks that the category is this user's own and still in use (or unchanged on an edit). */
  function checkCategory(userId: string, entry: { type: string; categoryId: string | null }, unchanged?: string | null) {
    if (entry.type === 'income') return null
    const category = store.listCategories(userId).find((c) => c.id === entry.categoryId)
    if (!category || (category.archived && category.id !== unchanged)) throw new UserError('Pick a category')
    return category.id
  }

  function checkFirstDate(first: DateStr) {
    if (first < addMonths(today(), -12, 1)) throw new UserError('The first payment can be at most a year ago')
  }

  function findRecurring(userId: string, recurringId: string): Recurring {
    const item = store.listRecurring(userId).find((r) => r.id === recurringId)
    if (!item) throw new UserError('That recurring item no longer exists', 404)
    return item
  }

  function findCategory(userId: string, categoryId: string): Category {
    const category = store.listCategories(userId).find((c) => c.id === categoryId && !c.archived)
    if (!category) throw new UserError('That category no longer exists', 404)
    return category
  }

  app.get('/me', (c) => {
    const settings = store.getSettings(c.var.userId)
    return c.json<Me>({
      name: c.var.userName,
      settings,
      categories: store.listCategories(c.var.userId),
      currentPeriod: periodOf(today(), settings.monthStartDay),
    })
  })

  app.patch('/settings', async (c) => {
    const input = z.object({ monthStartDay: startDay }).parse(await c.req.json())
    store.saveSettings(c.var.userId, { ...store.getSettings(c.var.userId), ...input })
    return c.json({ ok: true })
  })

  app.post('/onboarding', async (c) => {
    const { userId } = c.var
    const input = onboardingInput.parse(await c.req.json())
    store.atomic(() => {
      if (store.getSettings(userId).onboarded) throw new UserError('You have already set up your budget')
      const add = (type: 'income' | 'expense', name: string, first: { amount: number; date: string }, categoryId: string | null) => {
        checkFirstDate(first.date)
        store.saveRecurring(userId, {
          id: crypto.randomUUID(), type, name, amount: first.amount, categoryId,
          everyMonths: 1, day: Number(first.date.slice(8)), nextDate: first.date, active: true,
          subscription: false, payee: '', mightCancel: false, earlyWhenClosed: type === 'income',
        })
      }
      if (input.salary) add('income', 'Salary', input.salary, null)
      if (input.rent) {
        const home = store.listCategories(userId)[0]
        add('expense', 'Rent', input.rent, home.id)
        store.saveBudget(userId, { categoryId: home.id, from: periodOf(today(), input.monthStartDay), amount: input.rent.amount })
      }
      store.saveSettings(userId, { monthStartDay: input.monthStartDay, onboarded: true })
    })
    return c.json({ ok: true })
  })

  app.get('/overview/:period', (c) =>
    c.json(getOverview(store, c.var.userId, periodKey.parse(c.req.param('period')), today())))

  app.get('/stats/:period', (c) =>
    c.json(getStats(store, c.var.userId, periodKey.parse(c.req.param('period')), today())))

  app.get('/transactions', (c) => {
    const search = z.string().trim().min(1).max(60).parse(c.req.query('search'))
    return c.json(store.listTransactions(c.var.userId, { search, limit: 100 }))
  })

  app.post('/transactions', async (c) => {
    // An undone delete sends back what the entry had, so it stays tied to its recurring item.
    const { recurringId, countsOn, ...input } = transactionInput.extend({
      recurringId: id.nullable().default(null),
      countsOn: date.nullable().default(null),
    }).parse(await c.req.json())
    const recurring = store.listRecurring(c.var.userId).find((r) => r.id === recurringId)
    const transaction: Transaction = {
      ...input,
      countsOn,
      id: crypto.randomUUID(),
      categoryId: checkCategory(c.var.userId, input),
      source: recurring ? 'recurring' : 'manual', recurringId: recurring?.id ?? null, externalId: null,
      createdAt: new Date().toISOString(),
    }
    store.saveTransaction(c.var.userId, transaction)
    return c.json(transaction, 201)
  })

  app.put('/transactions/:id', async (c) => {
    const existing = store.getTransaction(c.var.userId, c.req.param('id'))
    if (!existing) throw new UserError('That entry no longer exists', 404)
    const input = transactionInput.parse(await c.req.json())
    const updated = {
      ...existing, ...input,
      categoryId: checkCategory(c.var.userId, input, existing.categoryId),
      countsOn: input.date === existing.date ? existing.countsOn : null,
    }
    store.saveTransaction(c.var.userId, updated)
    return c.json(updated)
  })

  app.delete('/transactions/:id', (c) => {
    store.deleteTransaction(c.var.userId, c.req.param('id'))
    return c.json({ ok: true })
  })

  app.get('/recurring', (c) => c.json(store.listRecurring(c.var.userId)))

  app.post('/recurring', async (c) => {
    const input = recurringInput.parse(await c.req.json())
    checkFirstDate(input.nextDate)
    const item: Recurring = {
      ...input,
      id: crypto.randomUUID(),
      categoryId: checkCategory(c.var.userId, input),
      day: Number(input.nextDate.slice(8)),
    }
    store.saveRecurring(c.var.userId, item)
    postDue(store, c.var.userId, today())
    return c.json(item, 201)
  })

  /** Changes apply to future payments; ones already in the list stay as they were. */
  app.put('/recurring/:id', async (c) => {
    const existing = findRecurring(c.var.userId, c.req.param('id'))
    const input = recurringInput.parse(await c.req.json())
    const moved = input.nextDate !== existing.nextDate
    if (moved && input.nextDate <= today()) throw new UserError('The next payment must be after today')
    let updated: Recurring = {
      ...existing, ...input,
      categoryId: checkCategory(c.var.userId, input, existing.categoryId),
      day: moved ? Number(input.nextDate.slice(8)) : existing.day,
    }
    // Resuming must not back-fill the months it was paused.
    if (!existing.active && input.active) updated = skipToFuture(updated, today())
    store.saveRecurring(c.var.userId, updated)
    return c.json(updated)
  })

  app.delete('/recurring/:id', (c) => {
    store.deleteRecurring(c.var.userId, c.req.param('id'))
    return c.json({ ok: true })
  })

  app.post('/categories', async (c) => {
    const input = categoryInput.parse(await c.req.json())
    const all = store.listCategories(c.var.userId)
    if (all.length >= 100) throw new UserError('You have reached the most categories the app allows')
    const category: Category = { ...input, id: crypto.randomUUID(), sort: Math.max(-1, ...all.map((x) => x.sort)) + 1, archived: false }
    store.saveCategory(c.var.userId, category)
    return c.json(category, 201)
  })

  app.put('/categories/:id', async (c) => {
    const existing = findCategory(c.var.userId, c.req.param('id'))
    store.saveCategory(c.var.userId, { ...existing, ...categoryInput.parse(await c.req.json()) })
    return c.json({ ok: true })
  })

  /** Hides the category from now on. Past spending keeps its name. */
  app.delete('/categories/:id', (c) => {
    const category = findCategory(c.var.userId, c.req.param('id'))
    if (store.listRecurring(c.var.userId).some((r) => r.categoryId === category.id)) {
      throw new UserError('A recurring cost uses this category. Move or delete that first.')
    }
    store.saveCategory(c.var.userId, { ...category, archived: true })
    return c.json({ ok: true })
  })

  app.put('/budgets/:categoryId', async (c) => {
    const category = findCategory(c.var.userId, c.req.param('categoryId'))
    const input = z.object({ from: periodKey, amount: z.number().int().min(0).max(MAX_AMOUNT) }).parse(await c.req.json())
    store.saveBudget(c.var.userId, { ...input, categoryId: category.id })
    return c.json({ ok: true })
  })

  app.get('/export.csv', (c) => {
    const names = new Map(store.listCategories(c.var.userId).map((x) => [x.id, x.name]))
    // A leading quote stops spreadsheets from running text as a formula.
    const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`
    const rows = store.listTransactions(c.var.userId, {}).map((t) =>
      [t.date, t.type, (t.amount / 100).toFixed(2), cell(names.get(t.categoryId ?? '') ?? ''), cell(t.note)].join(','))
    return c.body(`\uFEFFDate,Type,Amount (SEK),Category,Note\n${rows.join('\n')}\n`, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="budget.csv"',
    })
  })

  app.get('/backup', (c) => {
    const { userId } = c.var
    return c.json<BackupData>({
      app: 'my-budget', version: 1,
      settings: store.getSettings(userId),
      categories: store.listCategories(userId),
      budgets: store.listBudgets(userId),
      transactions: store.listTransactions(userId, {}),
      recurring: store.listRecurring(userId),
    }, 200, { 'Content-Disposition': `attachment; filename="my-budget-${today()}.json"` })
  })

  /** Replaces everything this person has with the contents of a downloaded backup. */
  app.post('/restore', async (c) => {
    const parsed = backupInput.safeParse(await c.req.json())
    if (!parsed.success) throw new UserError('That file is not a backup from this app')
    restoreBackup(store, c.var.userId, parsed.data)
    return c.json({ ok: true })
  })

  return app
}
