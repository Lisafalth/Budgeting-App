import { ChevronRight, TriangleAlert } from 'lucide-react'
import { formatKr, formatRound } from '../../shared/money.ts'
import type { Category, Overview, Transaction } from '../../shared/types.ts'
import { useOverview } from './api.ts'
import { dayName, shortDate } from './format.ts'
import { useSubscriptions } from './Subscriptions.tsx'
import { CategoryIcon, Empty, LoadProblem, PeriodPicker, useApp } from './ui.tsx'

function Hero({ data }: { data: Overview }) {
  const { open } = useApp()
  const income = data.incomeReceived + data.incomeExpected
  const over = data.left < 0
  // When more is committed than earned, the bar shows how the commitments split instead.
  const whole = Math.max(income, data.spent + data.upcomingBills, 1)
  const past = data.daysLeft === 0
  const parts = [
    { key: 'spent', label: 'Spent', value: data.spent },
    { key: 'planned', label: 'Bills to come', value: data.upcomingBills },
    { key: 'left', label: 'Left', value: Math.max(0, data.left) },
  ]
  return (
    <section className="hero" aria-label="This month">
      <p>{income === 0 ? 'No income yet. Costs this month' : over ? 'Over your income by' : past ? 'Left over' : 'Left to spend'}</p>
      <strong className="figure">{formatRound(Math.abs(data.left))}</strong>
      <p className="hero-note">
        {income === 0 ? <button className="text-button" onClick={() => open({ kind: 'recurring' })}>Add income to see what you can spend</button>
          : over ? 'Lower a cost or a limit to get back on track.'
          : past ? `Of ${formatRound(income)} in income.`
          : `That is about ${formatRound(data.perDay)} a day for ${data.daysLeft} ${data.daysLeft === 1 ? 'day' : 'days'}, after all bills.`}
      </p>
      <div className="split" aria-hidden>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.key} className={p.key} style={{ width: `${(p.value / whole) * 100}%` }} />)}
      </div>
      <dl>
        {parts.map((p) => <div key={p.key}><dt><i className={p.key} />{p.label}</dt><dd>{formatRound(p.value)}</dd></div>)}
      </dl>
    </section>
  )
}

export function CategoryMeter({ category, spent, upcoming, budget, onClick }: {
  category: Category; spent: number; upcoming: number; budget: number; onClick: () => void
}) {
  const total = spent + upcoming
  const over = budget > 0 && total > budget
  const whole = Math.max(budget, total, 1)
  return (
    <button className="meter-row" data-color={category.color} onClick={onClick}>
      <CategoryIcon category={category} />
      <span className="meter-text"><b>{category.name}</b>
        <span className={over ? 'over' : ''}>
          {over && <TriangleAlert size={16} aria-hidden />}
          {budget === 0 ? 'No limit' : over ? `${formatRound(total - budget)} over` : `${formatRound(budget - total)} left`}
        </span>
      </span>
      <span className="meter" aria-hidden>
        {spent > 0 && <i className="spent" style={{ width: `${(spent / whole) * 100}%` }} />}
        {upcoming > 0 && <i className="planned" style={{ width: `${(upcoming / whole) * 100}%` }} />}
      </span>
      <small>{[(spent > 0 || upcoming === 0) && formatRound(spent), upcoming > 0 && `${formatRound(upcoming)} to come`].filter(Boolean).join(' + ')}{budget > 0 && ` of ${formatRound(budget)}`}</small>
    </button>
  )
}

export function EntryRow({ entry, showDate }: { entry: Transaction; showDate?: boolean }) {
  const { categories, open } = useApp()
  const category = categories.find((c) => c.id === entry.categoryId)
  const title = entry.note || category?.name || 'Income'
  const detail = [showDate && dayName(entry.date), entry.note && category?.name, entry.source === 'recurring' && 'Recurring'].filter(Boolean).join(', ')
  return (
    <li><button className="row" onClick={() => open({ kind: 'entry', entry })}>
      <CategoryIcon category={category} />
      <span><b>{title}</b>{detail && <small>{detail}</small>}</span>
      <strong className={entry.type}>{entry.type === 'income' ? '+' : ''}{formatKr(entry.amount)}</strong>
    </button></li>
  )
}

function SubscriptionsCard() {
  const { active, perMonth } = useSubscriptions()
  return (
    <a className="subs-card" href="#subscriptions">
      <span><b>{active.length === 0 ? 'Subscriptions' : `${active.length} ${active.length === 1 ? 'subscription' : 'subscriptions'}`}</b>
        <small>{active.length === 0 ? 'Add the ones you pay for' : 'See where they go'}</small></span>
      {active.length > 0 && <strong>{formatRound(perMonth)}<small> a month</small></strong>}
      <ChevronRight aria-hidden />
    </a>
  )
}

export function Home() {
  const { period, categories, open } = useApp()
  const { data, error, refetch } = useOverview(period)
  if (error) return <LoadProblem error={error} retry={refetch} />
  if (!data) return null
  const meters = data.categories
    .filter((c) => c.budget > 0 || c.spent > 0 || c.upcoming > 0)
    .sort((a, b) => b.spent + b.upcoming - (a.spent + a.upcoming))
  return (
    <div className="home">
      <PeriodPicker />
      <Hero data={data} />
      <section className="areas">
        <h2>Your categories</h2>
        {meters.length === 0
          ? <Empty title="No limits yet">Set limits under Budget and they show up here as you spend.</Empty>
          : <div className="meters">{meters.map((m) => {
              const category = categories.find((c) => c.id === m.categoryId)!
              return <CategoryMeter key={m.categoryId} {...m} category={category} onClick={() => !category.archived && open({ kind: 'category', category, limit: m.budget })} />
            })}</div>}
      </section>
      <div className="aside">
        <SubscriptionsCard />
        {data.upcoming.length > 0 && (
          <section>
            <h2>Coming up</h2>
            <ul className="rows">{data.upcoming.map((u) => (
              <li key={u.recurringId + u.date} className="row">
                <CategoryIcon category={categories.find((c) => c.id === u.categoryId)} />
                <span><b>{u.name}</b><small>{shortDate(u.date)}</small></span>
                <strong className={u.type}>{u.type === 'income' ? '+' : ''}{formatKr(u.amount)}</strong>
              </li>
            ))}</ul>
          </section>
        )}
        <section>
          <h2>Latest <a href="#activity">See all</a></h2>
          {data.transactions.length === 0
            ? <Empty title="Nothing here yet">Tap the plus to add your first purchase.</Empty>
            : <ul className="rows">{data.transactions.slice(0, 6).map((t) => <EntryRow key={t.id} entry={t} showDate />)}</ul>}
        </section>
      </div>
    </div>
  )
}
