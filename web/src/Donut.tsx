import { formatRound } from '../../shared/money.ts'
import type { Category } from '../../shared/types.ts'
import { CategoryIcon } from './ui.tsx'

export interface Slice {
  category: Category
  amount: number
}

/**
 * The spending circle. Slices keep their category's colour, and choosing one
 * shows its amount in the middle. The list beside it carries the same figures
 * as text, so the drawing itself is hidden from screen readers.
 */
export function Donut({ slices, label, selected, onSelect, thickness = 24, icons = false }: {
  slices: Slice[]
  label: string
  selected: string | null
  onSelect: (categoryId: string | null) => void
  thickness?: number
  /** Puts the category's icon on each slice that has room for it. */
  icons?: boolean
}) {
  const total = slices.reduce((sum, s) => sum + s.amount, 0)
  const radius = 100 - (icons ? 14 : thickness / 2)
  const around = 2 * Math.PI * radius
  const gap = slices.length > 1 ? 4 : 0
  let start = 0
  const arcs = slices.map((slice) => {
    const share = slice.amount / total
    const arc = { ...slice, share, start, middle: (start + share / 2) * 2 * Math.PI }
    start += share
    return arc
  })
  const chosen = arcs.find((a) => a.category.id === selected)
  return (
    <div className={`donut${icons ? ' with-icons' : ''}`} aria-hidden>
      <svg viewBox="0 0 200 200">
        <circle className="track" cx="100" cy="100" r={radius} strokeWidth={thickness} />
        {arcs.map((a) => (
          <circle
            key={a.category.id} data-color={a.category.color} className={chosen && chosen !== a ? 'dim' : ''}
            cx="100" cy="100" r={radius} strokeWidth={thickness} transform="rotate(-90 100 100)"
            strokeDasharray={`${Math.max(a.share * around - gap, 1.5)} ${around}`} strokeDashoffset={-(a.start * around + gap / 2)}
            onClick={() => onSelect(chosen === a ? null : a.category.id)}
          />
        ))}
      </svg>
      {icons && arcs.filter((a) => a.share >= 0.05).map((a) => (
        <span key={a.category.id} className="pin" style={{ left: `${50 + (radius / 2) * Math.sin(a.middle)}%`, top: `${50 - (radius / 2) * Math.cos(a.middle)}%` }}>
          <CategoryIcon category={a.category} />
        </span>
      ))}
      <div className="middle">
        <span>{chosen ? chosen.category.name : label}</span>
        <strong>{formatRound(chosen ? chosen.amount : total)}</strong>
        {chosen && <span>{Math.round(chosen.share * 100)}%</span>}
      </div>
    </div>
  )
}
