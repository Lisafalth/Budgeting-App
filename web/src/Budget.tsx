import { Plus } from 'lucide-react'
import { formatKr, formatRound } from '../../shared/money.ts'
import type { Recurring } from '../../shared/types.ts'
import { useOverview, useRecurring } from './api.ts'
import { shortDate } from './format.ts'
import { CategoryMeter } from './Home.tsx'
import { CategoryIcon, Empty, LoadProblem, PeriodPicker, useApp } from './ui.tsx'

const EVERY = { 1: 'Monthly', 3: 'Quarterly', 12: 'Yearly' }

function RecurringList({ items }: { items: Recurring[] }) {
  const { categories, open } = useApp()
  return (
    <ul className="rows">{items.map((r) => (
      <li key={r.id}><button className={`row${r.active ? '' : ' paused'}`} onClick={() => open({ kind: 'recurring', item: r })}>
        <CategoryIcon icon={categories.find((c) => c.id === r.categoryId)?.icon ?? null} />
        <span><b>{r.name}</b><small>{EVERY[r.everyMonths]}, {r.active ? `next ${shortDate(r.nextDate)}` : 'paused'}</small></span>
        <strong className={r.type}>{r.type === 'income' ? '+' : ''}{formatKr(r.amount)}</strong>
      </button></li>
    ))}</ul>
  )
}

export function Budget() {
  const { period, categories, open } = useApp()
  const overview = useOverview(period)
  const recurring = useRecurring()
  if (overview.error) return <LoadProblem error={overview.error} retry={overview.refetch} />
  if (!overview.data) return null
  const { data } = overview
  const income = data.incomeReceived + data.incomeExpected
  const unassigned = income - data.budgetTotal
  const perMonth = (recurring.data ?? []).filter((r) => r.active && r.type === 'expense').reduce((sum, r) => sum + r.amount / r.everyMonths, 0)
  return (
    <div className="budget">
      <h1>Budget</h1>
      <PeriodPicker />
      <section className="plan">
        <p>{income === 0 ? 'Add your income to plan this month' : unassigned === 0 ? 'Every krona has a job' : unassigned > 0 ? 'Not assigned yet' : 'Limits are higher than your income by'}</p>
        <strong className="figure">{formatRound(Math.abs(unassigned))}</strong>
        <p className="hero-note">{formatRound(income)} income, {formatRound(data.budgetTotal)} in limits.</p>
      </section>
      <section className="areas">
        <h2>Monthly limits <button className="text-button" onClick={() => open({ kind: 'category' })}><Plus size={18} aria-hidden />Category</button></h2>
        <div className="meters">{data.categories.map((m) => {
          const category = categories.find((c) => c.id === m.categoryId)
          return category && !category.archived && <CategoryMeter key={m.categoryId} {...m} category={category} onClick={() => open({ kind: 'category', category, limit: m.budget })} />
        })}</div>
      </section>
      <section className="aside">
        <h2>Recurring <button className="text-button" onClick={() => open({ kind: 'recurring' })}><Plus size={18} aria-hidden />Recurring</button></h2>
        {recurring.error ? <LoadProblem error={recurring.error} retry={recurring.refetch} />
          : recurring.data?.length === 0 ? <Empty title="No recurring items yet">Add salary, rent and subscriptions once. They post themselves on the right day.</Empty>
          : <><p className="hint">Your recurring costs come to {formatRound(perMonth)} a month. <a href="#subscriptions">See subscriptions</a></p><RecurringList items={recurring.data ?? []} /></>}
      </section>
    </div>
  )
}
