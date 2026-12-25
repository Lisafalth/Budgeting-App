import { describe, expect, test } from 'vitest'
import { createApi } from '../api/app.ts'
import { BankError, newPayments, type BankClient, type BankPayment } from '../api/bank.ts'
import { MemoryStore } from '../api/memory-store.ts'
import type { Store } from '../api/store.ts'
import { openDatabase, SqliteStore } from '../server/sqlite-store.ts'
import type { BankRow, BankStatus, Me, Overview, Recurring, Transaction } from '../shared/types.ts'

const pay = (date: string, kr: number, text: string, extra: Partial<BankPayment> = {}): BankPayment =>
  ({ ref: null, date, type: 'expense', amount: kr * 100, currency: 'SEK', text, ...extra })

function pretendBank() {
  const bank = {
    main: [] as BankPayment[], savings: [] as BankPayment[], closed: [] as string[], asked: [] as string[],
    problem: null as Error | null, sessions: 0, wait: Promise.resolve(), validUntil: '2099-01-01T00:00:00Z',
  }
  const client: BankClient = {
    listBanks: async () => ['Länsförsäkringar Bank'],
    start: async (_bank, state) => `https://bank.example/?state=${state}`,
    finish: async () => {
      const n = ++bank.sessions
      return {
        sessionId: `session-${n}`, validUntil: bank.validUntil,
        accounts: ['main', 'savings', 'euro'].map((id) => ({ id, uid: `${id}-${n}`, name: id, ending: '1234', currency: id === 'euro' ? 'EUR' : 'SEK' })),
      }
    },
    payments: async (uid, from, first) => {
      bank.asked.push(`${uid} ${from}${first ? ' first' : ''}`)
      await bank.wait
      if (bank.problem) throw bank.problem
      return bank[uid.split('-')[0] as 'main'].filter((p) => p.date >= from)
    },
    close: async (id) => { bank.closed.push(id) },
  }
  return { bank, client }
}

function sqliteStore() {
  const db = openDatabase(':memory:')
  for (const id of ['ian', 'friend']) {
    db.prepare("INSERT INTO users (id, email, name, password, created_at) VALUES (?, ?, ?, 'x', 'now')").run(id, id, id)
  }
  return new SqliteStore(db)
}

describe.each([['sqlite', sqliteStore], ['memory', () => new MemoryStore()]])('bank, %s store', (_name, makeStore) => {
  async function start({ connect = true } = {}) {
    const store: Store = makeStore()
    const { bank, client } = pretendBank()
    const app = createApi({ store, today: () => '2027-01-20', currentUser: (r) => ({ id: r.headers.get('x-user')!, name: 'x' }), bank: client })
    const as = (user: string) => async <T = any>(method: string, path: string, body?: unknown) => {
      const response = await app.request(`/api${path}`, { method, headers: { 'x-user': user }, body: body === undefined ? undefined : JSON.stringify(body) })
      return { status: response.status, body: (await response.json()) as T }
    }
    const ian = as('ian')
    const me = (await ian<Me>('GET', '/me')).body
    const category = (name: string) => me.categories.find((c) => c.name === name)!.id
    const approve = async () => {
      const { url } = (await ian('POST', '/bank/connect', { bank: 'Länsförsäkringar Bank' })).body
      return ian('POST', '/bank/finish', { code: 'c', state: new URL(url).searchParams.get('state') })
    }
    const use = (...ids: string[]) => ian('PUT', '/bank/accounts', ['main', 'savings'].map((id) => ({ id, use: ids.includes(id), from: '2027-01-01' })))
    const sync = () => ian('POST', '/bank/sync', { asked: true })
    const review = async () => (await ian<BankStatus>('GET', '/bank')).body.toReview
    const entries = async () => (await ian<Overview>('GET', '/overview/2027-01')).body.transactions
    if (connect) {
      await approve()
      await use('main')
    }
    return { store, bank, ian, friend: as('friend'), category, approve, use, sync, review, entries }
  }

  test('connecting needs the state this person was given, and works once', async () => {
    const { ian, friend, bank } = await start({ connect: false })
    const { url } = (await ian('POST', '/bank/connect', { bank: 'Länsförsäkringar Bank' })).body
    const state = new URL(url).searchParams.get('state')
    expect((await ian('POST', '/bank/finish', { code: 'c', state: 'guess' })).status).toBe(400)
    expect((await friend('POST', '/bank/finish', { code: 'c', state })).status).toBe(400)
    expect(bank.sessions).toBe(0)
    expect((await ian('POST', '/bank/finish', { code: 'c', state })).status).toBe(200)
    expect((await ian('POST', '/bank/finish', { code: 'c', state })).status).toBe(400)
  })

  test('nothing is fetched before accounts are chosen, and nothing counts before it is reviewed', async () => {
    const { ian, bank, use, sync, review, entries } = await start({ connect: false }).then(async (s) => { await s.approve(); return s })
    bank.main = [pay('2027-01-10', 100, 'ICA'), pay('2026-12-30', 50, 'Too early')]
    await sync()
    expect(bank.asked).toEqual([])
    expect((await ian('PUT', '/bank/accounts', [{ id: 'euro', use: true, from: '2027-01-01' }])).status).toBe(400)
    await use('main')
    await sync()
    expect((await review()).map((r) => r.text)).toEqual(['ICA'])
    expect(await entries()).toEqual([])
  })

  test('the session and account keys never leave the server', async () => {
    const { ian } = await start()
    expect(JSON.stringify((await ian('GET', '/bank')).body)).not.toMatch(/session-1|main-1/)
    expect(JSON.stringify((await ian('GET', '/backup')).body)).not.toMatch(/session-1|main-1/)
  })

  test('fetching again adds only what is new', async () => {
    const { bank, sync, review } = await start()
    bank.main = [pay('2027-01-10', 35, 'Coffee'), pay('2027-01-10', 35, 'Coffee'), pay('2027-01-11', 100, 'ICA', { ref: 'a' })]
    await sync()
    await sync()
    expect(await review()).toHaveLength(3)
    bank.main.push(pay('2027-01-10', 35, 'Coffee'))
    await sync()
    expect(await review()).toHaveLength(4)
    expect(bank.asked).toEqual(['main-1 2027-01-01 first', 'main-1 2027-01-10', 'main-1 2027-01-10'])
  })

  test('two fetches at the same time do not double anything', async () => {
    const { bank, sync, review } = await start()
    bank.main = [pay('2027-01-10', 35, 'Coffee')]
    let release = () => {}
    bank.wait = new Promise((resolve) => { release = resolve })
    const both = [sync(), sync()]
    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    await Promise.all(both)
    expect(bank.asked).toHaveLength(1)
    expect(await review()).toHaveLength(1)
  })

  test('disconnecting while the bank answers keeps nothing from it', async () => {
    const { bank, ian, sync, review } = await start()
    bank.main = [pay('2027-01-10', 35, 'Coffee')]
    let release = () => {}
    bank.wait = new Promise((resolve) => { release = resolve })
    const fetching = sync()
    await new Promise((resolve) => setTimeout(resolve, 20))
    await ian('DELETE', '/bank')
    release()
    await fetching
    expect(await review()).toEqual([])
    expect((await ian('GET', '/bank')).body.connection).toBeNull()
    expect(bank.closed).toEqual(['session-1'])
  })

  test('adding, learning the category, and undo', async () => {
    const { bank, ian, sync, review, entries, category } = await start()
    bank.main = [pay('2027-01-10', 100, 'Blomrum 0110'), pay('2027-01-12', 80, 'Blomrum 0112'), pay('2027-01-09', 60, 'WILLYS SOLNA')]
    await sync()
    const [second, first, willys] = await review()
    expect(first.suggestion).toEqual({ kind: 'add', categoryId: null })
    expect(willys.suggestion).toEqual({ kind: 'add', categoryId: category('Groceries') })
    const choice = { kind: 'add', id: first.id, categoryId: category('Fun'), note: 'Flowers' }
    expect((await ian('POST', '/bank/review', [choice])).status).toBe(200)
    expect((await ian('POST', '/bank/review', [choice])).status).toBe(400)
    expect((await entries())[0]).toMatchObject({ note: 'Flowers', amount: 10000, source: 'import', categoryId: category('Fun') })
    expect((await review()).find((r) => r.id === second.id)!.suggestion).toEqual({ kind: 'add', categoryId: category('Fun') })
    await ian('POST', '/bank/reopen', [first.id])
    expect(await entries()).toEqual([])
    expect(await review()).toHaveLength(3)
  })

  test('an entry typed in by hand is matched, not doubled', async () => {
    const { bank, ian, sync, review, entries, category } = await start()
    await ian('POST', '/transactions', { type: 'expense', amount: 10000, date: '2027-01-10', categoryId: category('Fun'), note: 'Lunch' })
    bank.main = [pay('2027-01-12', 100, 'REST NR 5'), pay('2027-01-12', 100, 'Another')]
    await sync()
    const items = await review()
    const matched = items.filter((i) => i.suggestion.kind === 'match')
    expect(matched).toHaveLength(1)
    const { transactionId } = matched[0].suggestion as { transactionId: string }
    await ian('POST', '/bank/review', [{ kind: 'match', id: matched[0].id, transactionId }])
    expect(await entries()).toHaveLength(1)
    const other = items.find((i) => i !== matched[0])!
    expect((await ian('POST', '/bank/review', [{ kind: 'match', id: other.id, transactionId }])).status).toBe(400)
    // A deleted entry must not come back with the next fetch.
    await ian('DELETE', `/transactions/${transactionId}`)
    await sync()
    expect(await review()).toHaveLength(1)
  })

  test('recurring items are matched after and before they are due, with the real amount', async () => {
    const { bank, ian, sync, review, entries, category } = await start()
    const recurring = (name: string, kr: number, nextDate: string) => ian('POST', '/recurring', { type: 'expense', name, amount: kr * 100, categoryId: category('Power & internet'), everyMonths: 1, nextDate })
    await recurring('Vattenfall', 400, '2027-01-15')
    await recurring('Phone', 249, '2027-01-22')
    bank.main = [pay('2027-01-16', 437, 'VATTENFALL AB'), pay('2027-01-20', 249, 'TELIA')]
    await sync()
    const choices = (await review()).map((r) => ({ ...r.suggestion, id: r.id }))
    expect(choices.map((c) => c.kind).sort()).toEqual(['match', 'recurring'])
    await ian('POST', '/bank/review', choices)
    const list = await entries()
    expect(list.map((t) => [t.note, t.amount, t.date, t.source]).sort()).toEqual([['Phone', 24900, '2027-01-20', 'recurring'], ['Vattenfall', 43700, '2027-01-15', 'recurring']])
    expect((await ian<Recurring[]>('GET', '/recurring')).body.map((r) => r.nextDate)).toEqual(['2027-02-15', '2027-02-22'])
  })

  test('money moved between own accounts is saved once and is not income', async () => {
    const { bank, use, sync, review, category } = await start()
    await use('main', 'savings')
    bank.main = [pay('2027-01-10', 3000, 'Transfer')]
    bank.savings = [pay('2027-01-10', 3000, 'Transfer', { type: 'income' })]
    await sync()
    const items = await review()
    expect(items.find((i) => i.type === 'income')!.suggestion).toEqual({ kind: 'skip' })
    expect(items.find((i) => i.type === 'expense')!.suggestion).toEqual({ kind: 'add', categoryId: category('Savings') })
  })

  test('one bad choice cancels the whole batch, and a friend sees nothing', async () => {
    const { bank, ian, friend, sync, review, entries, category } = await start()
    bank.main = [pay('2027-01-10', 100, 'A'), pay('2027-01-11', 100, 'B')]
    await sync()
    const [b, a] = await review()
    const add = (id: string, categoryId: string) => ({ kind: 'add', id, categoryId, note: '' })
    expect((await ian('POST', '/bank/review', [add(a.id, category('Fun')), add(b.id, 'nope')])).status).toBe(400)
    expect(await entries()).toEqual([])
    expect(await review()).toHaveLength(2)
    expect((await friend<BankStatus>('GET', '/bank')).body).toMatchObject({ connection: null, toReview: [] })
    expect((await friend('POST', '/bank/review', [{ kind: 'skip', id: a.id }])).status).toBe(400)
  })

  test('other currencies are left out, and the person is told', async () => {
    const { bank, ian, sync, review } = await start()
    bank.main = [pay('2027-01-10', 10, 'Paris', { currency: 'EUR' })]
    await sync()
    expect(await review()).toEqual([])
    expect((await ian<BankStatus>('GET', '/bank')).body.connection!.notice).toMatch(/^1 recent payment in another currency/)
  })

  test('an ended approval asks for a new one, which keeps the settings', async () => {
    const { bank, ian, sync, approve, review } = await start()
    bank.main = [pay('2027-01-10', 100, 'ICA')]
    await sync()
    bank.problem = new BankError('Ended', true)
    expect((await sync()).body.error).toBe('Ended')
    expect((await ian<BankStatus>('GET', '/bank')).body).toMatchObject({ due: false, connection: { status: 'expired' } })
    bank.problem = null
    await approve()
    const status = (await ian<BankStatus>('GET', '/bank')).body
    expect(status).toMatchObject({ due: true, connection: { status: 'active' } })
    expect(status.connection!.accounts.find((a) => a.id === 'main')!.use).toBe(true)
    expect((await ian('POST', '/bank/sync', { asked: false })).status).toBe(200)
    expect(bank.asked.at(-1)).toBe('main-2 2027-01-10')
    expect(await review()).toHaveLength(1)
    // Not again until some hours have passed, unless asked.
    await ian('POST', '/bank/sync', { asked: false })
    expect(bank.asked).toHaveLength(3)
  })

  test('a restored backup remembers what was reviewed', async () => {
    const { bank, ian, sync, review, entries, category } = await start()
    bank.main = [pay('2027-01-10', 100, 'ICA'), pay('2027-01-11', 70, 'Mystery')]
    await sync()
    const [mystery, ica] = await review()
    await ian('POST', '/bank/review', [{ kind: 'add', id: ica.id, categoryId: category('Groceries'), note: 'ICA' }, { kind: 'skip', id: mystery.id }])
    const backup = (await ian('GET', '/backup')).body
    expect((await ian('POST', '/restore', backup)).status).toBe(200)
    await sync()
    expect(await review()).toEqual([])
    expect((await entries()).map((t: Transaction) => t.note)).toEqual(['ICA'])
    const { bankRows: _, ...older } = backup
    expect((await ian('POST', '/restore', older)).status).toBe(200)
    await sync()
    expect((await review()).map((r) => r.suggestion.kind)).toEqual(['add', 'match'])
  })
})

test('references that change or arrive late do not make a payment new', () => {
  const stored = (extra: Partial<BankRow>): BankRow => ({ id: 'x', accountId: 'a', ref: null, date: '2027-01-10', type: 'expense', amount: 3500, text: 'Coffee', status: 'new', transactionId: null, ...extra })
  const coffee = (ref: string | null) => pay('2027-01-10', 35, 'Coffee', { ref })
  expect(newPayments([stored({})], [coffee('late')])).toEqual([])
  expect(newPayments([stored({ ref: 'old' })], [coffee('changed')])).toEqual([])
  expect(newPayments([stored({ ref: 'a' })], [coffee('a'), coffee('b')])).toEqual([coffee('b')])
  expect(newPayments([stored({ ref: 'a', text: 'Coffee, not final' })], [coffee('a')])).toEqual([])
  expect(newPayments([], [coffee('a'), coffee('a')])).toHaveLength(1)
})
