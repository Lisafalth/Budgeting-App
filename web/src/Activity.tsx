import { Search } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { formatRound } from '../../shared/money.ts'
import { useOverview, useSearch } from './api.ts'
import { dayName } from './format.ts'
import { EntryRow } from './Home.tsx'
import { Empty, LoadProblem, PeriodPicker, useApp } from './ui.tsx'

export function Activity() {
  const { period, categories } = useApp()
  const [text, setText] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const search = useDeferredValue(text.trim())
  const overview = useOverview(period)
  const found = useSearch(search)
  const { data, error, refetch } = search ? { ...found, data: found.data } : { ...overview, data: overview.data?.transactions }
  if (error) return <LoadProblem error={error} retry={refetch} />

  const entries = (data ?? []).filter((t) => !categoryId || t.categoryId === categoryId)
  const days = Object.entries(Object.groupBy(entries, (t) => t.date)).map(([date, items]) => ({ date, items: items! }))
  return (
    <div className="activity">
      <h1>Activity</h1>
      <div className="filters">
        <label className="search"><Search size={20} aria-hidden /><input type="search" aria-label="Search all entries" placeholder="Search" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.archived ? ' (removed)' : ''}</option>)}
        </select>
      </div>
      {!search && <PeriodPicker />}
      {data && days.length === 0 && (
        <Empty title={search || categoryId ? 'No matches' : 'Nothing this month'}>
          {search || categoryId ? 'Try another word or category.' : 'Tap the plus to add a purchase or income.'}
        </Empty>
      )}
      {days.map(({ date, items }) => {
        const spent = items.filter((t) => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0)
        return (
          <section key={date}>
            <h2>{dayName(date)}{search && ` ${date.slice(0, 4)}`}{spent > 0 && <span>{formatRound(spent)}</span>}</h2>
            <ul className="rows">{items.map((t) => <EntryRow key={t.id} entry={t} />)}</ul>
          </section>
        )
      })}
    </div>
  )
}
