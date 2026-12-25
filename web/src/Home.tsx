import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { formatKr, formatRound } from '../../shared/money.ts'
import type { Category, Overview, Transaction } from '../../shared/types.ts'
import { useOverview } from './api.ts'
import { BankCard } from './Bank.tsx'
import { Donut } from './Donut.tsx'
import { dayName, periodMonth, shortDate } from './format.ts'
import { useSubscriptions } from './Subscriptions.tsx'
import { CategoryIcon, Empty, LoadProblem, PeriodPicker, useApp } from './ui.tsx'

function Hero({ data }: { data: Overview }) {
  const { open } = useApp()
  const income = data.incomeReceived + data.incomeExpected
  const over = data.left < 0
  // When more is committed than earned, the bar shows how the commitments split instead.
  const whole = Math.max(income, data.spent + data.saved + data.upcomingBills, 1)
  const past = data.daysLeft === 0
  const parts = [
    { key: 'spent', label: 'Spent', value: data.spent },
    ...(data.saved > 0 ? [{ key: 'saved', label: 'Saved', value: data.saved }] : []),
    { key: 'planned', label: 'Still to come', value: data.upcomingBills },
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
      <dl className={parts.length > 3 ? 'four' : ''}>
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
  const detail = [showDate && dayName(entry.date), entry.note && category?.name, entry.source === 'recurring' && 'Recurring', entry.source === 'import' && 'From your bank'].filter(Boolean).join(', ')
  return (
    <li><button className="row" onClick={() => open({ kind: 'entry', entry })}>
      <CategoryIcon category={category} />
      <span><b>{title}</b>{detail && <small>{detail}</small>}</span>
      <strong className={entry.type}>{entry.type === 'income' ? '+' : ''}{formatKr(entry.amount)}</strong>
    </button></li>
  )
}

const SHOWN = 5

function Spending({ data }: { data: Overview }) {
  const { categories, period } = useApp()
  const [selected, setSelected] = useState<string | null>(null)
  const slices = data.categories
    .filter((c) => c.spent > 0 && !categories.find((x) => x.id === c.categoryId)!.saving)
    .sort((a, b) => b.spent - a.spent)
    .map((c) => ({ category: categories.find((x) => x.id === c.categoryId)!, amount: c.spent }))
  const over = data.categories.filter((c) => c.budget > 0 && c.spent + c.upcoming > c.budget)
  // One leftover category takes the same room as "1 more", so show it by name.
  const listed = slices.length === SHOWN + 1 ? slices : slices.slice(0, SHOWN)
  const rest = slices.slice(listed.length)
  return (
    <section>
      <h2>Spending by category <a href="#stats">Details</a></h2>
      {slices.length === 0 ? <Empty title="Nothing spent yet">Your purchases show up here, sorted by category.</Empty> : (
        <div className="spending">
          <Donut slices={slices} label={`Spent in ${periodMonth(period)}`} selected={selected} onSelect={setSelected} />
          <ul className="key">
            {listed.map(({ category, amount }) => (
              <li key={category.id}>
                <button data-color={category.color} aria-pressed={selected === category.id} onClick={() => setSelected(selected === category.id ? null : category.id)}>
                  <i /><span>{category.name}</span><b>{formatRound(amount)}</b>
                </button>
              </li>
            ))}
            {rest.length > 0 && <li><a href="#stats"><i /><span>{rest.length} more</span><b>{formatRound(rest.reduce((sum, s) => sum + s.amount, 0))}</b></a></li>}
          </ul>
        </div>
      )}
      {over.length > 0 && (
        <a className="warning" href="#budget"><TriangleAlert size={18} aria-hidden />
          <span>Over the limit: {over.map((c) => `${categories.find((x) => x.id === c.categoryId)!.name} by ${formatRound(c.spent + c.upcoming - c.budget)}`).join(', ')}</span>
        </a>
      )}
    </section>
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
  const { period, categories } = useApp()
  const { data, error, refetch } = useOverview(period)
  if (error) return <LoadProblem error={error} retry={refetch} />
  if (!data) return null
  return (
    <div className="home">
      <PeriodPicker />
      <div className="areas">
        <BankCard />
        <Hero data={data} />
        <Spending data={data} />
      </div>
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
