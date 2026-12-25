import Database from 'better-sqlite3'
import { DEFAULT_SETTINGS, type Store, type TransactionFilter } from '../api/store.ts'
import type { BankConnection, BankRow, Budget, Category, Recurring, Settings, Transaction } from '../shared/types.ts'

/** Each entry upgrades the database by one version. Add new ones at the end; never edit old ones. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    month_start_day INTEGER NOT NULL DEFAULT 1,
    onboarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    sort INTEGER NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX categories_user ON categories(user_id, sort);
  CREATE TABLE budgets (
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    from_period TEXT NOT NULL,
    amount INTEGER NOT NULL,
    PRIMARY KEY (category_id, from_period)
  );
  CREATE TABLE recurring (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    name TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    category_id TEXT REFERENCES categories(id),
    every_months INTEGER NOT NULL,
    day INTEGER NOT NULL,
    next_date TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX recurring_user ON recurring(user_id);
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    date TEXT NOT NULL,
    category_id TEXT REFERENCES categories(id),
    note TEXT NOT NULL,
    source TEXT NOT NULL,
    recurring_id TEXT REFERENCES recurring(id) ON DELETE SET NULL,
    external_id TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (user_id, external_id)
  );
  CREATE INDEX transactions_user_date ON transactions(user_id, date);
  `,
  `
  ALTER TABLE recurring ADD COLUMN subscription INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE recurring ADD COLUMN payee TEXT NOT NULL DEFAULT '';
  ALTER TABLE recurring ADD COLUMN might_cancel INTEGER NOT NULL DEFAULT 0;
  UPDATE recurring SET subscription = 1
    WHERE type = 'expense' AND category_id IN (SELECT id FROM categories WHERE icon = 'tv');
  `,
  `
  ALTER TABLE categories ADD COLUMN color TEXT NOT NULL DEFAULT 'brown';
  UPDATE categories SET color = CASE icon
    WHEN 'home' THEN 'blue' WHEN 'zap' THEN 'sky' WHEN 'basket' THEN 'green' WHEN 'food' THEN 'pink'
    WHEN 'bus' THEN 'violet' WHEN 'tv' THEN 'indigo' WHEN 'heart' THEN 'coral' WHEN 'bag' THEN 'orange'
    WHEN 'ticket' THEN 'teal' WHEN 'piggy' THEN 'mint' WHEN 'dots' THEN 'grey' ELSE 'brown' END;
  `,
  `
  ALTER TABLE users ADD COLUMN recovery TEXT;
  ALTER TABLE categories ADD COLUMN saving INTEGER NOT NULL DEFAULT 0;
  UPDATE categories SET saving = 1 WHERE icon = 'piggy';
  UPDATE categories SET name = 'Apps & streaming' WHERE name = 'Subscriptions' AND icon = 'tv';
  ALTER TABLE recurring ADD COLUMN early_when_closed INTEGER NOT NULL DEFAULT 0;
  UPDATE recurring SET early_when_closed = 1 WHERE type = 'income';
  ALTER TABLE transactions ADD COLUMN counts_on TEXT;
  DROP INDEX transactions_user_date;
  CREATE INDEX transactions_user_date ON transactions(user_id, coalesce(counts_on, date));
  `,
  `
  CREATE TABLE bank_connections (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL
  );
  CREATE TABLE bank_rows (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    ref TEXT,
    date TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    text TEXT NOT NULL,
    status TEXT NOT NULL,
    transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL
  );
  CREATE INDEX bank_rows_user ON bank_rows(user_id, date);
  CREATE INDEX bank_rows_transaction ON bank_rows(transaction_id);
  `,
]

export function openDatabase(path: string): Database.Database {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  const version = db.pragma('user_version', { simple: true }) as number
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[i])
      db.pragma(`user_version = ${i + 1}`)
    })()
  }
  return db
}

type Row = Record<string, any>

const toCategory = (r: Row): Category => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, saving: !!r.saving, sort: r.sort, archived: !!r.archived })
const toRecurring = (r: Row): Recurring => ({
  id: r.id, type: r.type, name: r.name, amount: r.amount, categoryId: r.category_id,
  everyMonths: r.every_months, day: r.day, nextDate: r.next_date, active: !!r.active,
  subscription: !!r.subscription, payee: r.payee, mightCancel: !!r.might_cancel, earlyWhenClosed: !!r.early_when_closed,
})
const toTransaction = (r: Row): Transaction => ({
  id: r.id, type: r.type, amount: r.amount, date: r.date, countsOn: r.counts_on, categoryId: r.category_id, note: r.note,
  source: r.source, recurringId: r.recurring_id, externalId: r.external_id, createdAt: r.created_at,
})
const toBankRow = (r: Row): BankRow => ({
  id: r.id, accountId: r.account_id, ref: r.ref, date: r.date, type: r.type, amount: r.amount,
  text: r.text, status: r.status, transactionId: r.transaction_id,
})

export class SqliteStore implements Store {
  private db: Database.Database

  constructor(db: Database.Database) {
    this.db = db
  }

  getSettings(userId: string): Settings {
    const row = this.db.prepare('SELECT month_start_day, onboarded FROM users WHERE id = ?').get(userId) as Row | undefined
    return row ? { monthStartDay: row.month_start_day, onboarded: !!row.onboarded } : { ...DEFAULT_SETTINGS }
  }
  saveSettings(userId: string, s: Settings) {
    this.db.prepare('UPDATE users SET month_start_day = ?, onboarded = ? WHERE id = ?').run(s.monthStartDay, Number(s.onboarded), userId)
  }

  listCategories(userId: string) {
    return (this.db.prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY sort').all(userId) as Row[]).map(toCategory)
  }
  saveCategory(userId: string, c: Category) {
    this.db.prepare(`
      INSERT INTO categories (id, user_id, name, icon, color, saving, sort, archived) VALUES (@id, @userId, @name, @icon, @color, @saving, @sort, @archived)
      ON CONFLICT(id) DO UPDATE SET name = @name, icon = @icon, color = @color, saving = @saving, sort = @sort, archived = @archived WHERE user_id = @userId
    `).run({ ...c, userId, saving: Number(c.saving), archived: Number(c.archived) })
  }

  listBudgets(userId: string): Budget[] {
    return this.db.prepare(`
      SELECT b.category_id AS categoryId, b.from_period AS "from", b.amount
      FROM budgets b JOIN categories c ON c.id = b.category_id WHERE c.user_id = ?
    `).all(userId) as Budget[]
  }
  saveBudget(userId: string, b: Budget) {
    this.db.prepare(`
      INSERT INTO budgets (category_id, from_period, amount)
      SELECT id, @from, @amount FROM categories WHERE id = @categoryId AND user_id = @userId
      ON CONFLICT(category_id, from_period) DO UPDATE SET amount = excluded.amount
    `).run({ ...b, userId })
  }

  listTransactions(userId: string, { from, to, search, limit }: TransactionFilter) {
    const like = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null
    return (this.db.prepare(`
      SELECT t.* FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = @userId AND coalesce(t.counts_on, t.date) >= @from AND coalesce(t.counts_on, t.date) <= @to
        AND (@like IS NULL OR t.note LIKE @like ESCAPE '\\' OR c.name LIKE @like ESCAPE '\\')
      ORDER BY t.date DESC, t.created_at DESC, t.id DESC LIMIT @limit
    `).all({ userId, from: from ?? '', to: to ?? '9999', like, limit: limit ?? -1 }) as Row[]).map(toTransaction)
  }
  getTransaction(userId: string, id: string) {
    const row = this.db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(id, userId) as Row | undefined
    return row ? toTransaction(row) : null
  }
  saveTransaction(userId: string, t: Transaction) {
    this.db.prepare(`
      INSERT INTO transactions (id, user_id, type, amount, date, counts_on, category_id, note, source, recurring_id, external_id, created_at)
      VALUES (@id, @userId, @type, @amount, @date, @countsOn, @categoryId, @note, @source, @recurringId, @externalId, @createdAt)
      ON CONFLICT(id) DO UPDATE SET type = @type, amount = @amount, date = @date, counts_on = @countsOn, category_id = @categoryId, note = @note
      WHERE user_id = @userId
    `).run({ ...t, userId })
  }
  deleteTransaction(userId: string, id: string) {
    this.db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, userId)
  }

  listRecurring(userId: string) {
    return (this.db.prepare('SELECT * FROM recurring WHERE user_id = ? ORDER BY next_date, name').all(userId) as Row[]).map(toRecurring)
  }
  saveRecurring(userId: string, r: Recurring) {
    this.db.prepare(`
      INSERT INTO recurring (id, user_id, type, name, amount, category_id, every_months, day, next_date, active, subscription, payee, might_cancel, early_when_closed)
      VALUES (@id, @userId, @type, @name, @amount, @categoryId, @everyMonths, @day, @nextDate, @active, @subscription, @payee, @mightCancel, @earlyWhenClosed)
      ON CONFLICT(id) DO UPDATE SET type = @type, name = @name, amount = @amount, category_id = @categoryId,
        every_months = @everyMonths, day = @day, next_date = @nextDate, active = @active,
        subscription = @subscription, payee = @payee, might_cancel = @mightCancel,
        early_when_closed = @earlyWhenClosed
      WHERE user_id = @userId
    `).run({
      ...r, userId, active: Number(r.active), subscription: Number(r.subscription), mightCancel: Number(r.mightCancel),
      earlyWhenClosed: Number(r.earlyWhenClosed),
    })
  }
  deleteRecurring(userId: string, id: string) {
    this.db.prepare('DELETE FROM recurring WHERE id = ? AND user_id = ?').run(id, userId)
  }

  getBank(userId: string): BankConnection | null {
    const data = this.db.prepare('SELECT data FROM bank_connections WHERE user_id = ?').pluck().get(userId) as string | undefined
    return data ? JSON.parse(data) : null
  }
  saveBank(userId: string, connection: BankConnection | null) {
    if (!connection) this.db.prepare('DELETE FROM bank_connections WHERE user_id = ?').run(userId)
    else this.db.prepare('INSERT INTO bank_connections (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data').run(userId, JSON.stringify(connection))
  }
  listBankRows(userId: string) {
    return (this.db.prepare('SELECT * FROM bank_rows WHERE user_id = ? ORDER BY date DESC, id DESC').all(userId) as Row[]).map(toBankRow)
  }
  saveBankRow(userId: string, row: BankRow) {
    this.db.prepare(`
      INSERT INTO bank_rows (id, user_id, account_id, ref, date, type, amount, text, status, transaction_id)
      VALUES (@id, @userId, @accountId, @ref, @date, @type, @amount, @text, @status, @transactionId)
      ON CONFLICT(id) DO UPDATE SET ref = @ref, status = @status, transaction_id = @transactionId WHERE user_id = @userId
    `).run({ ...row, userId })
  }

  clear(userId: string) {
    this.db.prepare('DELETE FROM bank_rows WHERE user_id = ?').run(userId)
    this.db.prepare('DELETE FROM transactions WHERE user_id = ?').run(userId)
    this.db.prepare('DELETE FROM recurring WHERE user_id = ?').run(userId)
    this.db.prepare('DELETE FROM categories WHERE user_id = ?').run(userId)
    this.saveSettings(userId, DEFAULT_SETTINGS)
  }

  atomic<T>(work: () => T): T {
    return this.db.transaction(work)()
  }
}
