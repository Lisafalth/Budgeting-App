import { Plus } from 'lucide-react'
import { formatKr, formatRound } from '../../shared/money.ts'
import type { Overview, Recurring } from '../../shared/types.ts'
import { useOverview, useRecurring, useSave } from './api.ts'
import { shortDate } from './format.ts'
import { CategoryIcon, Empty, LoadProblem, useApp } from './ui.tsx'

const monthly = (item: Recurring) => item.amount / item.everyMonths
const total = (items: Recurring[]) => items.reduce((sum, item) => sum + monthly(item), 0)
const EVERY = { 1: 'a month', 3: 'every 3 months', 12: 'a year' }

export function useSubscriptions() {
  const query = useRecurring()
  const all = (query.data ?? []).filter((r) => r.subscription)
  const active = all.filter((r) => r.active).sort((a, b) => monthly(b) - monthly(a))
  return { ...query, active, stopped: all.filter((r) => !r.active), perMonth: total(active) }
}

function SubscriptionRow({ item, month }: { item: Recurring; month?: Overview }) {
  const { categories, open, toast } = useApp()
  const save = useSave()
  const category = categories.find((c) => c.id === item.categoryId)
  const paid = month?.transactions.find((t) => t.recurringId === item.id)
  const when = !item.active ? 'Cancelled or paused'
    : paid ? `Paid ${shortDate(paid.date)}, next ${shortDate(item.nextDate)}`
    : `Next payment ${shortDate(item.nextDate)}`
  const mark = () => save.mutate(
    { method: 'PUT', path: `/recurring/${item.id}`, body: { ...item, mightCancel: !item.mightCancel } },
    { onError: (error) => toast(error.message) },
  )
  return (
    <li className={`sub${item.active ? '' : ' paused'}`}>
      <button className="sub-main" onClick={() => open({ kind: 'recurring', item })}>
        <CategoryIcon category={category} />
        <span><b>{item.name}</b><small>{[item.payee, category?.name].filter(Boolean).join(', ')}</small></span>
        <span className="price"><strong>{formatKr(item.amount)}</strong><small>{EVERY[item.everyMonths]}</small></span>
      </button>
      <div className="sub-foot"><small>{when}</small>
        {item.active && <button className="mark" aria-pressed={item.mightCancel} aria-label={`Might cancel ${item.name}`} disabled={save.isPending} onClick={mark}><span>Might cancel</span></button>}
      </div>
    </li>
  )
}

export function Subscriptions() {
  const { currentPeriod, categories, open } = useApp()
  const { active, stopped, perMonth, data, error, refetch } = useSubscriptions()
  const { data: month } = useOverview(currentPeriod)
  if (error) return <LoadProblem error={error} retry={refetch} />
  if (!data) return null

  const ids = new Set([...active, ...stopped].map((s) => s.id))
  const paid = (month?.transactions ?? []).filter((t) => t.recurringId && ids.has(t.recurringId)).reduce((sum, t) => sum + t.amount, 0)
  const toCome = (month?.upcoming ?? []).filter((u) => ids.has(u.recurringId)).reduce((sum, u) => sum + u.amount, 0)
  const maybe = active.filter((s) => s.mightCancel)
  const areas = categories
    .map((category) => ({ category, items: active.filter((s) => s.categoryId === category.id) }))
    .filter((a) => a.items.length > 0)
    .map((a) => ({ ...a, cost: total(a.items) }))
    .sort((a, b) => b.cost - a.cost)
  const add = <button className="text-button" onClick={() => open({ kind: 'recurring', subscription: true })}><Plus size={18} aria-hidden />Subscription</button>

  return (
    <div className="subscriptions">
      <h1>Subscriptions</h1>
      <section className="plan pink">
        <p>{active.length === 0 ? 'You pay for' : `${active.length} ${active.length === 1 ? 'subscription costs' : 'subscriptions cost'} you about`}</p>
        <strong className="figure">{formatRound(perMonth)}<small> a month</small></strong>
        <p className="hero-note">That is {formatRound(perMonth * 12)} a year. This month {formatRound(paid)} is paid and {formatRound(toCome)} is still to come.</p>
      </section>
      {active.length > 0 && (
        <section className="maybe" aria-live="polite">
          {maybe.length === 0
            ? <><b>Not using something?</b><p>Mark it with "Might cancel" to see what you would save.</p></>
            : <><b>You could save {formatRound(total(maybe) * 12)} a year</b><p>If you cancel {new Intl.ListFormat('en-GB').format(maybe.map((s) => s.name))}. Cancel with the company first, then open it here and turn off Active.</p></>}
        </section>
      )}
      <section className="areas">
        <h2>What you pay for {add}</h2>
        {active.length === 0
          ? <Empty title="No subscriptions yet">Add your phone plan, dental plan and apps. You then see what each one costs and when it is paid.</Empty>
          : <ul>{active.map((item) => <SubscriptionRow key={item.id} item={item} month={month} />)}</ul>}
      </section>
      <div className="aside">
        {areas.length > 0 && (
          <section>
            <h2>Where it goes each month</h2>
            <ul className="ranking">{areas.map(({ category, items, cost }) => (
              <li key={category.id} data-color={category.color}>
                <CategoryIcon category={category} />
                <span className="ranking-text"><b>{category.name}</b><strong>{formatRound(cost)}</strong></span>
                <span className="bar" aria-hidden><i style={{ width: `${(cost / areas[0].cost) * 100}%` }} /></span>
                <span className="ranking-foot"><small>{items.map((s) => s.name).join(', ')}</small></span>
              </li>
            ))}</ul>
          </section>
        )}
        {stopped.length > 0 && <section><h2>No longer paying</h2><ul>{stopped.map((item) => <SubscriptionRow key={item.id} item={item} />)}</ul></section>}
      </div>
    </div>
  )
}
