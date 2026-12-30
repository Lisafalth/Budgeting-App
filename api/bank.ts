import { addDays, daysBetween, periodOf, periodRange } from '../shared/dates.ts'
import { MAX_AMOUNT } from '../shared/money.ts'
import type {
  BankAccount, BankConnection, BankRow, BankStatus, BankSuggestion, Category, DateStr, Recurring, Transaction,
} from '../shared/types.ts'
import type { Store } from './store.ts'

/** A finished payment as the bank service reports it. */
export interface BankPayment {
  ref: string | null
  date: DateStr
  type: 'expense' | 'income'
  amount: number
  currency: string
  text: string
}

export interface BankSession {
  sessionId: string
  validUntil: string
  accounts: Pick<BankAccount, 'id' | 'uid' | 'name' | 'ending' | 'currency'>[]
}

/** The service that talks to the bank. The server uses Enable Banking; tests and the preview use a pretend one. */
export interface BankClient {
  listBanks(): Promise<string[]>
  /** Returns the address where the person approves the connection. */
  start(bank: string, state: string): Promise<string>
  finish(code: string): Promise<BankSession>
  /** Only payments the bank has completed. `first` asks for as much history as the bank gives. */
  payments(uid: string, from: DateStr, first: boolean): Promise<BankPayment[]>
  close(sessionId: string): Promise<void>
}

/** A problem with the bank whose message is meant to be shown to the person. */
export class BankError extends Error {
  expired: boolean
  constructor(message: string, expired = false) {
    super(message)
    this.expired = expired
  }
}

const HOUR = 3_600_000
/** Banks allow about four fetches a day when the person is not there to approve them. */
const FETCH_EVERY = 6 * HOUR
/** Payments can turn up in the bank's list some days after their date. */
const LOOK_BACK_DAYS = 10

export function newConnection(old: BankConnection | null, bank: string): BankConnection {
  const pending = { state: crypto.randomUUID(), bank, until: Date.now() + HOUR }
  return old
    ? { ...old, pending }
    : { bank, pending, sessionId: null, validUntil: null, status: 'pending', accounts: [], lastTried: null, lastSynced: null, notice: '' }
}

/** Accounts that were chosen before keep their settings when the bank is connected again. */
export function connected(old: BankConnection, session: BankSession, from: DateStr): BankConnection {
  return {
    bank: old.pending!.bank, pending: null, status: 'active',
    sessionId: session.sessionId, validUntil: session.validUntil,
    accounts: session.accounts.map((account) => {
      const known = old.accounts.find((a) => a.id === account.id)
      return { ...account, use: known?.use ?? false, from: known?.from ?? from, syncedOn: known?.syncedOn ?? null }
    }),
    lastTried: null, lastSynced: old.lastSynced, notice: '',
  }
}

const sameContent = (a: { date: string; type: string; amount: number; text: string }, b: typeof a) =>
  a.date === b.date && a.type === b.type && a.amount === b.amount && a.text === b.text

/**
 * Picks out the payments that are not stored yet. References decide first. What
 * is left is compared by content, one stored row for each payment, because some
 * banks change references between fetches, and two equal coffees on one day are
 * still two payments.
 */
export function newPayments(stored: BankRow[], fetched: BankPayment[]): BankPayment[] {
  const byRef = new Map(stored.filter((r) => r.ref).map((r) => [r.ref, r]))
  const used = new Set<BankRow>()
  const seen = new Set<string>()
  const unknown = fetched.filter((p) => {
    if (!p.ref) return true
    if (seen.has(p.ref)) return false
    seen.add(p.ref)
    const row = byRef.get(p.ref)
    if (row) used.add(row)
    return !row
  })
  return unknown.filter((p) => {
    const row = stored.find((r) => !used.has(r) && sameContent(r, p))
    if (row) used.add(row)
    return !row
  })
}

const running = new Map<string, Promise<void>>()

/** Fetches new payments. Asking again while a fetch is running waits for that one. */
export function syncBank(store: Store, client: BankClient, userId: string, today: DateStr): Promise<void> {
  const current = running.get(userId)
  if (current) return current
  const work = sync(store, client, userId, today).finally(() => running.delete(userId))
  running.set(userId, work)
  return work
}

async function sync(store: Store, client: BankClient, userId: string, today: DateStr) {
  const connection = store.getBank(userId)
  if (!connection?.sessionId) throw new BankError('Connect your bank first')
  const update = (change: (now: BankConnection) => Partial<BankConnection>) => {
    const now = store.getBank(userId)
    // The person may have disconnected or connected again while the bank was answering.
    if (now?.sessionId === connection.sessionId) store.saveBank(userId, { ...now, ...change(now) })
    return now?.sessionId === connection.sessionId
  }
  if (connection.validUntil && Date.parse(connection.validUntil) <= Date.now()) {
    update(() => ({ status: 'expired' }))
    throw new BankError('Your approval has ended. Connect the bank again.', true)
  }
  update(() => ({ lastTried: Date.now() }))

  let foreign = 0
  try {
    for (const account of connection.accounts.filter((a) => a.use)) {
      const back = account.syncedOn && addDays(account.syncedOn, -LOOK_BACK_DAYS)
      const from = back && back > account.from ? back : account.from
      const fetched = (await client.payments(account.uid, from, !account.syncedOn))
        .filter((p) => p.date >= account.from && p.amount > 0 && p.amount <= MAX_AMOUNT)
      const usable = fetched.filter((p) => p.currency === 'SEK')
      foreign += fetched.length - usable.length
      const kept = store.atomic(() => {
        if (!update((now) => ({ accounts: now.accounts.map((a) => (a.id === account.id ? { ...a, syncedOn: today } : a)) }))) return false
        const stored = store.listBankRows(userId).filter((r) => r.accountId === account.id)
        for (const { currency: _, ...payment } of newPayments(stored, usable)) {
          store.saveBankRow(userId, { ...payment, id: crypto.randomUUID(), accountId: account.id, status: 'new', transactionId: null })
        }
        return true
      })
      if (!kept) return
    }
  } catch (error) {
    if (error instanceof BankError && error.expired) update(() => ({ status: 'expired' }))
    throw error
  }
  update(() => ({
    status: 'active', lastSynced: Date.now(),
    notice: foreign > 0 ? `${foreign} recent ${foreign === 1 ? 'payment' : 'payments'} in another currency could not be added. Add ${foreign === 1 ? 'it' : 'them'} yourself.` : '',
  }))
}

/** What stays the same each time you pay at one place: the words, without numbers such as dates and card digits. */
function shopKey(text: string): string {
  const words = text.toLowerCase().split(/[\s,.*/:;-]+/).filter((w) => w && !/\d/.test(w))
  return words.join(' ') || text.toLowerCase()
}

/** Common Swedish shops, by the icon of the category they usually belong to. */
const SHOPS: [icon: string, pattern: RegExp][] = [
  ['basket', /\b(ica|willys|coop|hemköp|hemkop|lidl|city gross|tempo|mathem)\b/i],
  ['bus', /\b(sl|västtrafik|vasttrafik|skånetrafiken|skanetrafiken|sj|ul|bolt|voi|taxi|okq8|circle k|preem|st1)\b/i],
  ['heart', /apotek|kronans|tandläk|tandlak|folktandvård|folktandvard|vårdcentral|vardcentral|\bgym\b|nordic wellness|friskis/i],
  ['tv', /spotify|netflix|hbo|disney|viaplay|snapchat|\bsnap\b|youtube|apple\.com|icloud|google/i],
  ['zap', /vattenfall|ellevio|fortum|e\.on|\beon\b|telia|tele2|telenor|\btre\b|comviq|hallon|bahnhof|bredband/i],
  ['food', /mcdonald|\bmax\b|burger|pizz|sushi|restaurang|espresso house|wayne|foodora|uber ?eats|café|cafe|pressbyr|7-eleven/i],
  ['bag', /h&m|h & m|zara|ikea|amazon|zalando|clas ohlson|jula|elgiganten|\bnk\b|åhléns|ahlens|lindex/i],
  ['ticket', /filmstaden|ticketmaster|tickster|\bbio\b|steam/i],
  ['home', /hyra|bostad|stena fast|hemförsäkring/i],
]

function mentions(text: string, ...names: string[]): boolean {
  const words = names.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3)
  return words.some((w) => text.toLowerCase().includes(w))
}

/** Suggests what to do with each payment that has not been reviewed. Nothing is changed until the person agrees. */
export function suggest(store: Store, userId: string): Map<string, BankSuggestion> {
  const rows = store.listBankRows(userId)
  const fresh = rows.filter((r) => r.status === 'new')
  const result = new Map<string, BankSuggestion>()
  if (fresh.length === 0) return result
  const all = store.listTransactions(userId, {})
  const recurring = store.listRecurring(userId)
  const categories = store.listCategories(userId).filter((c) => !c.archived)
  const linked = new Set(rows.map((r) => r.transactionId))

  // Every plausible pair of a payment and something already in the app, best first, each used once.
  const pairs: { row: BankRow; key: string; score: number; suggestion: BankSuggestion }[] = []
  const compare = (row: BankRow, item: Transaction | null, plan: Recurring | undefined) => {
    const { type, amount, date } = item ?? { type: plan!.type, amount: plan!.amount, date: plan!.nextDate }
    if (type !== row.type) return
    const late = daysBetween(date, row.date)
    if (late > 7 || late < (plan ? -7 : -2)) return
    const named = mentions(row.text, item?.note ?? '', plan?.name ?? '', plan?.payee ?? '')
    const exact = amount === row.amount
    // A bill can differ a little from what was planned, but then its name has to match.
    if (!exact && !(plan && named && Math.abs(amount - row.amount) <= amount * 0.3)) return
    const name = plan?.name ?? (item!.note || categories.find((c) => c.id === item!.categoryId)?.name || 'Income')
    pairs.push({
      row, key: item?.id ?? plan!.id, score: Math.abs(late) + (exact ? 0 : 20) + (named ? 0 : 10),
      suggestion: item ? { kind: 'match', transactionId: item.id, name, date, amount } : { kind: 'recurring', recurringId: plan!.id, name, date, amount },
    })
  }
  const oldest = addDays(fresh.at(-1)!.date, -8)
  const open = all.filter((t) => t.date >= oldest && !linked.has(t.id))
  for (const row of fresh) {
    for (const t of open) compare(row, t, recurring.find((r) => r.id === t.recurringId))
    for (const r of recurring) if (r.active) compare(row, null, r)
  }
  const taken = new Set<string>()
  for (const { row, key, suggestion } of pairs.sort((a, b) => a.score - b.score)) {
    if (result.has(row.id) || taken.has(key)) continue
    taken.add(key)
    result.set(row.id, suggestion)
  }

  // The latest choice for the same shop wins, then what was typed in by hand.
  const learned = new Map<string, string>()
  const byId = new Map(all.map((t) => [t.id, t]))
  const learn = (text: string, t?: Transaction) => {
    if (text && t?.categoryId && !learned.has(shopKey(text)) && categories.some((c) => c.id === t.categoryId)) learned.set(shopKey(text), t.categoryId)
  }
  for (const r of rows) if (r.transactionId) learn(r.text, byId.get(r.transactionId))
  for (const t of all) learn(t.note, t)

  for (const row of fresh) {
    if (result.has(row.id)) continue
    const transfer = rows.some((r) => r.accountId !== row.accountId && r.type !== row.type && r.amount === row.amount && Math.abs(daysBetween(r.date, row.date)) <= 3)
    if (row.type === 'income') result.set(row.id, transfer ? { kind: 'skip' } : { kind: 'add', categoryId: null })
    else {
      const known: Category | undefined = transfer
        ? categories.find((c) => c.saving)
        : categories.find((c) => c.icon === SHOPS.find(([, pattern]) => pattern.test(row.text))?.[0])
      result.set(row.id, { kind: 'add', categoryId: learned.get(shopKey(row.text)) ?? known?.id ?? null })
    }
  }
  return result
}

export function getBankStatus(store: Store, client: BankClient | undefined, userId: string): BankStatus {
  const connection = store.getBank(userId)
  const suggestions = suggest(store, userId)
  const names = new Map(connection?.accounts.map((a) => [a.id, a.name]))
  return {
    available: Boolean(client),
    connection: connection && connection.status !== 'pending' ? {
      bank: connection.bank, status: connection.status, validUntil: connection.validUntil,
      lastSynced: connection.lastSynced, notice: connection.notice,
      accounts: connection.accounts.map(({ uid: _uid, syncedOn: _syncedOn, ...account }) => account),
    } : null,
    due: Boolean(client) && connection?.status === 'active' && connection.accounts.some((a) => a.use) &&
      Date.now() - (connection.lastTried ?? 0) > FETCH_EVERY,
    toReview: store.listBankRows(userId).filter((r) => r.status === 'new').map(({ id, accountId, date, type, amount, text }) =>
      ({ id, date, type, amount, text, account: names.get(accountId) ?? '', suggestion: suggestions.get(id)! })),
  }
}

/** Where a newly connected account starts, unless the person picks another date. */
export const defaultFrom = (store: Store, userId: string, today: DateStr) => {
  const { monthStartDay } = store.getSettings(userId)
  return periodRange(periodOf(today, monthStartDay), monthStartDay).start
}
