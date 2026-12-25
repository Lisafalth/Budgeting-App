import { describe, expect, test } from 'vitest'
import { createApi } from '../api/app.ts'
import { MemoryStore } from '../api/memory-store.ts'
import type { Store } from '../api/store.ts'
import { openDatabase, SqliteStore } from '../server/sqlite-store.ts'
import type { Me, Overview, Recurring, Stats, Transaction } from '../shared/types.ts'

function sqliteStore() {
  const db = openDatabase(':memory:')
  for (const id of ['ian', 'friend']) {
    db.prepare("INSERT INTO users (id, email, name, password, created_at) VALUES (?, ?, ?, 'x', 'now')").run(id, id, id)
  }
  return new SqliteStore(db)
}

function setup(store: Store, today: string) {
  const clock = { today }
  const app = createApi({
    store,
    today: () => clock.today,
    currentUser: (r) => {
      const id = r.headers.get('x-user')
      return id ? { id, name: id } : null
    },
  })
  const as = (user: string) => async <T = any>(method: string, path: string, body?: unknown) => {
    const response = await app.request(`/api${path}`, {
      method, headers: { 'x-user': user }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: (await response.json()) as T }
  }
  return { clock, app, ian: as('ian'), friend: as('friend') }
}

// The same behaviour must hold for the real database and for the in-browser preview.
describe.each([['sqlite', sqliteStore], ['memory', () => new MemoryStore()]])('%s store', (_name, makeStore) => {
  const start = async (today = '2027-01-10') => {
    const ctx = setup(makeStore(), today)
    const me = (await ctx.ian<Me>('GET', '/me')).body
    const category = (name: string) => me.categories.find((c) => c.name === name)!.id
    return { ...ctx, me, category }
  }
  const expense = (categoryId: string, amount: number, date: string, note = '') => ({ type: 'expense', amount, date, categoryId, note })

  test('needs a signed-in user', async () => {
    const { app } = await start()
    expect((await app.request('/api/me')).status).toBe(401)
  })

  test('money left counts income, spending and bills still to come', async () => {
    const { ian, category } = await start()
    await ian('POST', '/recurring', { type: 'income', name: 'Salary', amount: 2500000, categoryId: null, everyMonths: 1, nextDate: '2027-01-25' })
    await ian('POST', '/recurring', { type: 'expense', name: 'Rent', amount: 900000, categoryId: category('Rent & home'), everyMonths: 1, nextDate: '2027-01-31' })
    await ian('POST', '/transactions', expense(category('Groceries'), 45050, '2027-01-09', 'ICA'))
    await ian('PUT', `/budgets/${category('Groceries')}`, { from: '2027-01', amount: 300000 })
    const { body } = await ian<Overview>('GET', '/overview/2027-01')
    expect(body).toMatchObject({ incomeReceived: 0, incomeExpected: 2500000, spent: 45050, upcomingBills: 900000, left: 1554950, daysLeft: 22, budgetTotal: 300000 })
    expect(body.perDay).toBe(Math.floor(1554950 / 22))
  })

  test('recurring costs post themselves once, on the right days', async () => {
    const { ian, clock, category } = await start()
    await ian('POST', '/recurring', { type: 'expense', name: 'Rent', amount: 900000, categoryId: category('Rent & home'), everyMonths: 1, nextDate: '2027-01-31' })
    clock.today = '2027-04-15'
    await ian('GET', '/me')
    const { body } = await ian<Transaction[]>('GET', '/transactions?search=rent')
    expect(body.map((t) => t.date)).toEqual(['2027-03-31', '2027-02-28', '2027-01-31'])
  })

  test('deleting a posted payment does not bring it back', async () => {
    const { ian, category } = await start()
    await ian('POST', '/recurring', { type: 'expense', name: 'Gym', amount: 39900, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-02' })
    const [posted] = (await ian<Transaction[]>('GET', '/transactions?search=gym')).body
    await ian('DELETE', `/transactions/${posted.id}`)
    expect((await ian('GET', '/transactions?search=gym')).body).toEqual([])
  })

  test('deleting a recurring cost keeps what was already paid', async () => {
    const { ian, category } = await start()
    const { body: gym } = await ian<Recurring>('POST', '/recurring', { type: 'expense', name: 'Gym', amount: 39900, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-02' })
    await ian('DELETE', `/recurring/${gym.id}`)
    const { body } = await ian<Transaction[]>('GET', '/transactions?search=gym')
    expect(body).toHaveLength(1)
    expect(body[0].recurringId).toBeNull()
  })

  test('a subscription remembers where it goes and whether it might be cancelled', async () => {
    const { ian, category } = await start()
    const input = { type: 'expense', name: 'Dental care', amount: 10500, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-20', subscription: true, payee: 'Dentist' }
    const { body: plan } = await ian<Recurring>('POST', '/recurring', input)
    await ian('PUT', `/recurring/${plan.id}`, { ...plan, mightCancel: true })
    expect((await ian<Recurring[]>('GET', '/recurring')).body).toEqual([{ ...plan, subscription: true, payee: 'Dentist', mightCancel: true }])
  })

  test('an undone delete stays tied to its subscription', async () => {
    const { ian, friend, category } = await start()
    const { body: gym } = await ian<Recurring>('POST', '/recurring', { type: 'expense', name: 'Gym', amount: 39900, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-02' })
    const [posted] = (await ian<Transaction[]>('GET', '/transactions?search=gym')).body
    await ian('DELETE', `/transactions/${posted.id}`)
    const { type, amount, date, categoryId, note, recurringId, countsOn } = posted
    const { body } = await ian<Transaction>('POST', '/transactions', { type, amount, date, categoryId, note, recurringId, countsOn })
    expect(body).toMatchObject({ recurringId: gym.id, source: 'recurring' })
    const theirs = await friend<Transaction>('POST', '/transactions', { type: 'income', amount: 1, date, categoryId: null, note: '', recurringId: gym.id })
    expect(theirs.body).toMatchObject({ recurringId: null, source: 'manual' })
  })

  test('savings are kept apart from spending', async () => {
    const { ian, category } = await start()
    await ian('POST', '/transactions', { type: 'income', amount: 1000000, date: '2027-01-02', categoryId: null, note: '' })
    await ian('POST', '/transactions', expense(category('Savings'), 300000, '2027-01-03'))
    await ian('POST', '/transactions', expense(category('Groceries'), 50000, '2027-01-04'))
    expect((await ian<Overview>('GET', '/overview/2027-01')).body).toMatchObject({ spent: 50000, saved: 300000, left: 650000 })
    const { body } = await ian<Stats>('GET', '/stats/2027-01')
    expect(body).toMatchObject({ spent: 50000, saved: 300000 })
    expect(body.categories.map((c) => c.categoryId)).toEqual([category('Groceries')])
    expect(body.cumulative.at(-1)).toBe(50000)
  })

  test('an early salary still belongs to the month it pays for', async () => {
    const { ian, clock } = await start('2027-04-01')
    await ian('PATCH', '/settings', { monthStartDay: 25 })
    await ian('POST', '/recurring', { type: 'income', name: 'Salary', amount: 2700000, categoryId: null, everyMonths: 1, nextDate: '2027-04-25', earlyWhenClosed: true })
    const month = async (key: string) => (await ian<Overview>('GET', `/overview/${key}`)).body
    expect((await month('2027-05')).upcoming).toMatchObject([{ date: '2027-04-23' }])
    clock.today = '2027-04-22'
    expect((await month('2027-05')).incomeReceived).toBe(0)
    clock.today = '2027-04-23'
    expect(await month('2027-05')).toMatchObject({ incomeReceived: 2700000, incomeExpected: 0 })
    expect((await month('2027-04')).incomeReceived).toBe(0)
    const [salary] = (await ian<Transaction[]>('GET', '/transactions?search=salary')).body
    expect(salary).toMatchObject({ date: '2027-04-23', countsOn: '2027-04-25' })
  })

  test('a backup restores everything, also into another account', async () => {
    const { ian, friend, app, category } = await start()
    await ian('POST', '/recurring', { type: 'expense', name: 'Gym', amount: 39900, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-02', subscription: true })
    await ian('PUT', `/budgets/${category('Health')}`, { from: '2027-01', amount: 50000 })
    const before = (await ian<Overview>('GET', '/overview/2027-01')).body
    const backup = await (await app.request('/api/backup', { headers: { 'x-user': 'ian' } })).json()
    await ian('POST', '/transactions', expense(category('Fun'), 5000, '2027-01-05'))
    expect((await ian('POST', '/restore', backup)).status).toBe(200)
    const same = { spent: before.spent, budgetTotal: before.budgetTotal, left: before.left }
    expect((await ian<Overview>('GET', '/overview/2027-01')).body).toMatchObject(same)
    expect((await friend('POST', '/restore', backup)).status).toBe(200)
    expect((await friend<Overview>('GET', '/overview/2027-01')).body).toMatchObject(same)
    const [gym] = (await friend<Recurring[]>('GET', '/recurring')).body
    expect((await friend<Overview>('GET', '/overview/2027-01')).body.transactions[0].recurringId).toBe(gym.id)
    // A damaged file changes nothing.
    const broken = { ...backup, transactions: [{ ...backup.transactions[0], categoryId: 'missing' }] }
    expect((await ian('POST', '/restore', broken)).status).toBe(400)
    expect((await ian<Overview>('GET', '/overview/2027-01')).body).toMatchObject(same)
  })

  test('resuming a paused cost skips the paused months', async () => {
    const { ian, clock, category } = await start()
    const input = { type: 'expense', name: 'Gym', amount: 39900, categoryId: category('Health'), everyMonths: 1, nextDate: '2027-01-20' }
    const { body: gym } = await ian<Recurring>('POST', '/recurring', input)
    await ian('PUT', `/recurring/${gym.id}`, { ...input, active: false })
    clock.today = '2027-04-05'
    const { body: resumed } = await ian<Recurring>('PUT', `/recurring/${gym.id}`, { ...input, active: true })
    expect(resumed.nextDate).toBe('2027-04-20')
    expect((await ian('GET', '/transactions?search=gym')).body).toEqual([])
  })

  test('a new limit leaves earlier months alone', async () => {
    const { ian, category } = await start()
    const limit = async (period: string) => (await ian<Overview>('GET', `/overview/${period}`)).body.budgetTotal
    await ian('PUT', `/budgets/${category('Groceries')}`, { from: '2027-01', amount: 300000 })
    await ian('PUT', `/budgets/${category('Groceries')}`, { from: '2027-03', amount: 350000 })
    expect([await limit('2026-12'), await limit('2027-02'), await limit('2027-04')]).toEqual([0, 300000, 350000])
  })

  test('statistics compare with the same point last month', async () => {
    const { ian, category } = await start('2027-02-10')
    const food = category('Groceries')
    for (const [amount, date] of [[10000, '2027-01-05'], [70000, '2027-01-20'], [15000, '2027-02-03']] as const) {
      await ian('POST', '/transactions', expense(food, amount, date))
    }
    const { body } = await ian<Stats>('GET', '/stats/2027-02')
    expect(body).toMatchObject({ spent: 15000, previousSpentSamePoint: 10000, hasPrevious: true })
    expect(body.categories).toEqual([{ categoryId: food, spent: 15000, previousSamePoint: 10000 }])
    expect(body.cumulative).toHaveLength(10)
    expect(body.previousCumulative.at(-1)).toBe(80000)
    expect(body.months.map((m) => m.spent)).toEqual([0, 0, 0, 0, 80000, 15000])
  })

  test('one person can never see or change another person\'s data', async () => {
    const { ian, friend, category } = await start()
    const food = category('Groceries')
    const { body: mine } = await ian<Transaction>('POST', '/transactions', expense(food, 5000, '2027-01-09', 'secret'))
    const { body: bill } = await ian<Recurring>('POST', '/recurring', { type: 'expense', name: 'Rent', amount: 900000, categoryId: food, everyMonths: 1, nextDate: '2027-01-31' })
    expect((await friend('GET', '/transactions?search=secret')).body).toEqual([])
    expect((await friend('PUT', `/transactions/${mine.id}`, expense(food, 1, '2027-01-09'))).status).toBe(404)
    expect((await friend('POST', '/transactions', expense(food, 1, '2027-01-09'))).status).toBe(400)
    expect((await friend('PUT', `/budgets/${food}`, { from: '2027-01', amount: 1 })).status).toBe(404)
    expect((await friend('PUT', `/recurring/${bill.id}`, bill)).status).toBe(404)
    await friend('DELETE', `/transactions/${mine.id}`)
    await friend('DELETE', `/recurring/${bill.id}`)
    expect((await ian<Overview>('GET', '/overview/2027-01')).body).toMatchObject({ spent: 5000, upcomingBills: 900000 })
  })

  test('removing a category keeps its past spending, and is refused while a bill uses it', async () => {
    const { ian, category } = await start()
    const fun = category('Fun')
    await ian('POST', '/transactions', expense(fun, 5000, '2027-01-09'))
    expect((await ian('DELETE', `/categories/${fun}`)).status).toBe(200)
    const { body } = await ian<Overview>('GET', '/overview/2027-01')
    expect(body.categories.find((c) => c.categoryId === fun)?.spent).toBe(5000)
    expect((await ian('POST', '/transactions', expense(fun, 5000, '2027-01-09'))).status).toBe(400)

    const health = category('Health')
    await ian('POST', '/recurring', { type: 'expense', name: 'Gym', amount: 39900, categoryId: health, everyMonths: 1, nextDate: '2027-01-20' })
    expect((await ian('DELETE', `/categories/${health}`)).status).toBe(400)
  })

  test('onboarding sets up salary, rent and the month start', async () => {
    const { ian } = await start('2027-01-10')
    const input = { monthStartDay: 25, salary: { amount: 2700000, date: '2027-01-25' }, rent: { amount: 890000, date: '2027-01-31' } }
    expect((await ian('POST', '/onboarding', input)).status).toBe(200)
    expect((await ian<Me>('GET', '/me')).body).toMatchObject({ currentPeriod: '2027-01', settings: { monthStartDay: 25, onboarded: true } })
    expect((await ian<Overview>('GET', '/overview/2027-02')).body.left).toBe(1810000)
    expect((await ian('POST', '/onboarding', input)).status).toBe(400)
  })

  test('categories have a colour that can be changed to another known one', async () => {
    const { ian, me } = await start()
    expect(new Set(me.categories.map((c) => c.color)).size).toBe(me.categories.length)
    const [home] = me.categories
    const input = { name: home.name, icon: home.icon, color: 'teal' }
    await ian('PUT', `/categories/${home.id}`, input)
    expect((await ian<Me>('GET', '/me')).body.categories[0].color).toBe('teal')
    expect((await ian('PUT', `/categories/${home.id}`, { ...input, color: 'url(x)' })).status).toBe(400)
  })

  test('bad input is refused with a readable message', async () => {
    const { ian, category } = await start()
    const food = category('Groceries')
    expect(await ian('POST', '/transactions', expense(food, 0, '2027-01-09'))).toMatchObject({ status: 400, body: { error: 'Enter an amount above zero' } })
    expect((await ian('POST', '/transactions', expense(food, 100, '2027-02-30'))).status).toBe(400)
    expect((await ian('GET', '/overview/2027-13')).status).toBe(400)
  })

  test('the export is safe to open in a spreadsheet', async () => {
    const { ian, app, category } = await start()
    await ian('POST', '/transactions', expense(category('Groceries'), 12950, '2027-01-09', '=HYPERLINK("x")'))
    const text = await (await app.request('/api/export.csv', { headers: { 'x-user': 'ian' } })).text()
    expect(text).toContain('2027-01-09,expense,129.50,"Groceries","\'=HYPERLINK(""x"")"')
  })
})
