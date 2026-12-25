import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { shiftPeriod } from '../../shared/dates.ts'
import { formatRound } from '../../shared/money.ts'
import type { Stats as StatsData } from '../../shared/types.ts'
import { useOverview, useStats } from './api.ts'
import { Donut } from './Donut.tsx'
import { periodMonth, periodName, periodShort, shortDate } from './format.ts'
import { CategoryIcon, Empty, LoadProblem, PeriodPicker, useApp } from './ui.tsx'

/** A round number at or above the largest value, so gridlines land on readable figures. */
function niceMax(value: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(value, 100)))
  return [1, 2, 3, 4, 5, 8, 10].map((n) => n * step).find((n) => n >= value)!
}
const compact = (ore: number) => (ore >= 100_000 ? `${(ore / 100_000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} tkr` : `${ore / 100} kr`)

function SpendingLines({ data }: { data: StatsData }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  const { cumulative: now, previousCumulative: before } = data
  const count = Math.max(data.days.length, before.length)
  const height = 220
  const [top, right, bottom, left] = [16, 12, 26, 52]
  const max = niceMax(Math.max(...now, ...before, 1))
  const x = (i: number) => left + (i / (count - 1)) * (width - left - right)
  const y = (value: number) => top + (1 - value / max) * (height - top - bottom)
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const month = periodMonth(data.period)
  const previousMonth = periodMonth(shiftPeriod(data.period, -1))
  const move = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect()
    const i = Math.round(((clientX - rect.left - left) / (width - left - right)) * (count - 1))
    setHover(Math.max(0, Math.min(data.days.length - 1, i)))
  }
  return (
    <figure>
      <figcaption className="legend">
        <span><i className="now" />{month}</span>
        {data.hasPrevious && <span><i className="before" />{previousMonth}</span>}
      </figcaption>
      <div
        ref={box} className="chart" tabIndex={0} role="img" aria-label={`Total spent day by day in ${month}, reaching ${formatRound(data.spent)}`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
          if (step) { e.preventDefault(); setHover(Math.max(0, Math.min(data.days.length - 1, (hover ?? now.length - 1) + step))) }
        }}
      >
        {width > 0 && (
          <svg width={width} height={height} aria-hidden>
            {[0, 0.5, 1].map((f) => <g key={f}><line className="grid" x1={left} x2={width - right} y1={y(max * f)} y2={y(max * f)} /><text x={left - 8} y={y(max * f) + 4} textAnchor="end">{f ? compact(max * f) : '0'}</text></g>)}
            <text x={left} y={height - 6}>{shortDate(data.days[0])}</text>
            <text x={width - right} y={height - 6} textAnchor="end">{shortDate(data.days.at(-1)!)}</text>
            {data.hasPrevious && <path className="before" d={line(before)} />}
            {now.length > 0 && <><path className="now" d={line(now)} /><circle cx={x(now.length - 1)} cy={y(now.at(-1)!)} r={5} /></>}
            {hover !== null && <line className="cross" x1={x(hover)} x2={x(hover)} y1={top} y2={height - bottom} />}
          </svg>
        )}
        {hover !== null && (
          <div className="tip" style={hover > count / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}>
            <b>{shortDate(data.days[hover])}</b>
            {hover < now.length && <span><i className="now" />{formatRound(now[hover])}</span>}
            {data.hasPrevious && hover < before.length && <span><i className="before" />{formatRound(before[hover])}</span>}
          </div>
        )}
      </div>
    </figure>
  )
}

function Months({ data }: { data: StatsData }) {
  const { setPeriod, period } = useApp()
  const max = Math.max(...data.months.map((m) => m.spent), 1)
  return (
    <div className="months">
      {data.months.map((m) => (
        <button key={m.period} aria-current={m.period === period} aria-label={`${periodName(m.period)}: ${formatRound(m.spent)} spent, ${formatRound(m.income)} income`} onClick={() => setPeriod(m.period)}>
          <span className="column" data-value={m.spent ? compact(Math.round(m.spent / 10_000) * 10_000) : '0'} style={{ height: `${(m.spent / max) * 100}%` }} />
          <b>{periodShort(m.period)}</b>
        </button>
      ))}
    </div>
  )
}

function Change({ now, before }: { now: number; before: number }) {
  const diff = now - before
  if (Math.abs(diff) < 100) return <small>No change</small>
  const Icon = diff > 0 ? ArrowUp : ArrowDown
  return <small><Icon size={14} aria-hidden />{formatRound(Math.abs(diff))} {diff > 0 ? 'more' : 'less'}</small>
}

export function Stats() {
  const { period, currentPeriod, categories } = useApp()
  const { data, error, refetch } = useStats(period)
  const overview = useOverview(period)
  const [selected, setSelected] = useState<string | null>(null)
  if (error) return <LoadProblem error={error} retry={refetch} />
  if (!data) return null
  const diff = data.spent - data.previousSpentSamePoint
  const slices = data.categories
    .filter((c) => c.spent > 0)
    .map((c) => ({ category: categories.find((x) => x.id === c.categoryId)!, amount: c.spent }))
  const largest = Math.max(...data.categories.map((c) => c.spent), 1)
  const before = periodMonth(shiftPeriod(data.period, -1))
  const point = period === currentPeriod ? `at this point in ${before}` : `in ${before}`
  const kept = overview.data ? overview.data.incomeReceived - overview.data.spent - overview.data.saved : 0
  return (
    <div className="stats">
      <h1>Statistics</h1>
      <PeriodPicker />
      {data.spent === 0 && !data.hasPrevious ? <Empty title="No spending to show">Once you add purchases, this page shows where your money went.</Empty> : <>
        <section className="summary">
          <Donut icons thickness={12} slices={slices} label={`Spent in ${periodMonth(data.period)}`} selected={selected} onSelect={setSelected} />
          <p className="hero-note">
            {data.hasPrevious && (Math.abs(diff) < 100 ? `The same as ${point}.` : `${formatRound(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${point}.`)}
            {data.saved > 0 && ` You also put ${formatRound(data.saved)} into savings.`}
            {kept > 0 && period < currentPeriod && ` ${formatRound(kept)} of your income was left over.`}
          </p>
        </section>
        <section className="areas">
          <h2>Where it went</h2>
          <ul className="ranking">{data.categories.map((c) => {
            const category = categories.find((x) => x.id === c.categoryId)!
            return (
              <li key={c.categoryId} data-color={category.color}>
                <CategoryIcon category={category} />
                <span className="ranking-text"><b>{category.name}</b><strong>{formatRound(c.spent)}</strong></span>
                <span className="bar" aria-hidden><i style={{ width: `${(c.spent / largest) * 100}%` }} /></span>
                <span className="ranking-foot"><small>{data.spent ? Math.round((c.spent / data.spent) * 100) : 0}% of spending</small>{data.hasPrevious && <Change now={c.spent} before={c.previousSamePoint} />}</span>
              </li>
            )
          })}</ul>
        </section>
        <div className="aside">
          <section><h2>Day by day</h2><SpendingLines data={data} /></section>
          <section><h2>Last six months</h2><Months data={data} /></section>
        </div>
      </>}
    </div>
  )
}
