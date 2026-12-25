/** All money is stored as whole öre (1 kr = 100 öre) so sums are always exact. */
export type Ore = number
/** A calendar date, YYYY-MM-DD. */
export type DateStr = string
/** A budget month, YYYY-MM. See period.ts for how it maps to dates. */
export type PeriodKey = string

/** The colours a category can have. The app's own look decides the exact shades. */
export const CATEGORY_COLORS = ['blue', 'sky', 'green', 'coral', 'violet', 'indigo', 'pink', 'orange', 'teal', 'mint', 'brown', 'grey'] as const
export type CategoryColor = (typeof CATEGORY_COLORS)[number]

export type EntryType = 'expense' | 'income'

export interface Settings {
  /** Day of the month a new budget month starts (1-28), usually payday. */
  monthStartDay: number
  onboarded: boolean
}

export interface Category {
  id: string
  name: string
  icon: string
  color: CategoryColor
  /** Money put here is set aside, so it is counted as saved and never as spent. */
  saving: boolean
  sort: number
  archived: boolean
}

/** A monthly limit that applies from a given budget month until a newer one replaces it. */
export interface Budget {
  categoryId: string
  from: PeriodKey
  amount: Ore
}

export interface Transaction {
  id: string
  type: EntryType
  amount: Ore
  date: DateStr
  /** Always set for expenses, always null for income. */
  categoryId: string | null
  note: string
  /**
   * The date that decides the budget month, when it differs from the day the
   * money moved: a salary due on Saturday the 25th arrives on the 24th but
   * still belongs to the month that starts on the 25th.
   */
  countsOn: DateStr | null
  /** "import" came from the bank and was approved in the review list. */
  source: 'manual' | 'recurring' | 'import'
  recurringId: string | null
  /** Not used yet. Payments from the bank are kept apart by their BankRow instead. */
  externalId: string | null
  createdAt: string
}

export interface Recurring {
  id: string
  type: EntryType
  name: string
  amount: Ore
  categoryId: string | null
  everyMonths: 1 | 3 | 12
  /** Preferred day of the month (1-31); shorter months use their last day. */
  day: number
  /** The next date that has not been posted as a transaction yet. */
  nextDate: DateStr
  active: boolean
  /** Something you signed up for and could cancel, unlike rent or a savings transfer. */
  subscription: boolean
  /** Who gets the money, when the name alone does not say. */
  payee: string
  /** Move the payment to the last working day before, when it falls on a weekend or holiday. */
  earlyWhenClosed: boolean
  /** Marked by the user as something they might cancel. */
  mightCancel: boolean
}

export interface Upcoming {
  recurringId: string
  type: EntryType
  name: string
  amount: Ore
  categoryId: string | null
  date: DateStr
}

export interface CategorySummary {
  categoryId: string
  budget: Ore
  spent: Ore
  upcoming: Ore
}

export interface Overview {
  period: PeriodKey
  start: DateStr
  /** Last day of the budget month, inclusive. */
  end: DateStr
  today: DateStr
  incomeReceived: Ore
  incomeExpected: Ore
  /** Expenses, without what was put into savings. */
  spent: Ore
  saved: Ore
  /** Bills and savings transfers that have not happened yet. */
  upcomingBills: Ore
  left: Ore
  daysLeft: number
  perDay: Ore
  budgetTotal: Ore
  categories: CategorySummary[]
  upcoming: Upcoming[]
  transactions: Transaction[]
}

export interface Stats {
  period: PeriodKey
  days: DateStr[]
  /** Running total per day. Days after today are left out. */
  cumulative: Ore[]
  previousCumulative: Ore[]
  spent: Ore
  saved: Ore
  /** Previous month's spending up to the same day, so part-months compare fairly. */
  previousSpentSamePoint: Ore
  hasPrevious: boolean
  categories: { categoryId: string; spent: Ore; previousSamePoint: Ore }[]
  months: { period: PeriodKey; spent: Ore; income: Ore }[]
}

export interface Me {
  name: string
  settings: Settings
  categories: Category[]
  currentPeriod: PeriodKey
}

export interface BankAccount {
  /** Stays the same when the bank is connected again, unlike the uid. */
  id: string
  /** The bank service's name for the account, valid for the current approval only. */
  uid: string
  name: string
  /** The last digits of the account number, to tell accounts apart. */
  ending: string
  currency: string
  /** Whether the person wants payments from this account. */
  use: boolean
  /** Payments before this date are never fetched. */
  from: DateStr
  /** The last day payments were fetched. Null until the first time. */
  syncedOn: DateStr | null
}

export interface BankConnection {
  bank: string
  /** Set while the person is away approving with their bank. */
  pending: { state: string; bank: string; until: number } | null
  sessionId: string | null
  /** When the approval ends, as an ISO time. */
  validUntil: string | null
  status: 'pending' | 'active' | 'expired'
  accounts: BankAccount[]
  /** Times in milliseconds. */
  lastTried: number | null
  lastSynced: number | null
  /** Something the person should know about the latest fetch. */
  notice: string
}

/**
 * A payment as the bank reported it. Rows are kept after they are reviewed, so
 * the same payment is never offered twice.
 */
export interface BankRow {
  id: string
  accountId: string
  /** The bank's own reference. Not every bank gives one, and it can arrive late. */
  ref: string | null
  date: DateStr
  type: EntryType
  amount: Ore
  text: string
  status: 'new' | 'done' | 'skipped'
  /** The entry it was added as, or matched with. */
  transactionId: string | null
}

export type BankSuggestion =
  /** Already in the app, as an entry typed in by hand or posted by a recurring item. */
  | { kind: 'match'; transactionId: string; name: string; date: DateStr; amount: Ore }
  /** The payment of a recurring item that the app expects within days. */
  | { kind: 'recurring'; recurringId: string; name: string; date: DateStr; amount: Ore }
  /** Money moved between the person's own accounts. */
  | { kind: 'skip' }
  | { kind: 'add'; categoryId: string | null }

export interface ReviewItem {
  id: string
  account: string
  date: DateStr
  type: EntryType
  amount: Ore
  text: string
  suggestion: BankSuggestion
}

export interface BankStatus {
  /** False when the server has no key for the bank service. */
  available: boolean
  connection: (Pick<BankConnection, 'bank' | 'status' | 'validUntil' | 'lastSynced' | 'notice'> & {
    accounts: Omit<BankAccount, 'uid' | 'syncedOn'>[]
  }) | null
  /** True when enough time has passed to fetch again without being asked. */
  due: boolean
  toReview: ReviewItem[]
}

/** Everything one person has in the app. This is what a downloaded backup contains. */
export interface BackupData {
  app: 'my-budget'
  version: 1
  settings: Settings
  categories: Category[]
  budgets: Budget[]
  transactions: Transaction[]
  recurring: Recurring[]
  bankRows: BankRow[]
}
