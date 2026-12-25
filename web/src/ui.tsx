import {
  Baby, Book, Bus, Car, ChevronLeft, ChevronRight, CircleEllipsis, Coffee, Dumbbell, Fuel, Gift, HeartPulse, House, PawPrint,
  PiggyBank, Plane, ShieldCheck, ShoppingBag, ShoppingBasket, Shirt, Sofa, Ticket, Tv, UtensilsCrossed, Wallet, X, Zap, type LucideIcon,
} from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import { shiftPeriod } from '../../shared/dates.ts'
import type { Category, CategoryColor, PeriodKey, Settings, Transaction, Recurring } from '../../shared/types.ts'
import { periodDates, periodName } from './format.ts'

export const ICONS: Record<string, LucideIcon> = {
  home: House, zap: Zap, basket: ShoppingBasket, food: UtensilsCrossed, bus: Bus, tv: Tv, heart: HeartPulse, bag: ShoppingBag,
  ticket: Ticket, piggy: PiggyBank, sofa: Sofa, car: Car, fuel: Fuel, coffee: Coffee, gym: Dumbbell, shirt: Shirt, gift: Gift,
  plane: Plane, shield: ShieldCheck, book: Book, paw: PawPrint, baby: Baby, dots: CircleEllipsis,
}

/** The category's icon on its own colour. Without a category it stands for income. */
export function CategoryIcon({ category }: { category?: { icon: string; color?: CategoryColor } }) {
  const Icon = category ? (ICONS[category.icon] ?? CircleEllipsis) : Wallet
  return <span className={`cat-icon${category ? '' : ' income'}`} data-color={category?.color}><Icon size={20} aria-hidden /></span>
}

export type SheetState =
  | { kind: 'entry'; entry?: Transaction }
  | { kind: 'recurring'; item?: Recurring; subscription?: boolean }
  | { kind: 'category'; category?: Category; limit?: number }

/** Everything the screens share: who is using the app, which month is open, and how to open a form. */
export interface AppState {
  settings: Settings
  categories: Category[]
  currentPeriod: PeriodKey
  period: PeriodKey
  setPeriod: (period: PeriodKey) => void
  open: (sheet: SheetState) => void
  toast: (text: string, undo?: () => void) => void
}
const AppContext = createContext<AppState | null>(null)
export const AppProvider = AppContext.Provider
export function useApp() {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp must be used inside AppProvider')
  return app
}

export function PeriodPicker() {
  const { period, setPeriod, currentPeriod, settings } = useApp()
  return (
    <div className="period">
      <button className="icon-button" aria-label="Previous month" onClick={() => setPeriod(shiftPeriod(period, -1))}><ChevronLeft /></button>
      <div aria-live="polite">
        <strong>{periodName(period)}</strong>
        {settings.monthStartDay !== 1 && <span>{periodDates(period, settings.monthStartDay)}</span>}
        {period === currentPeriod ? <span>This month</span> : <button className="text-button" onClick={() => setPeriod(currentPeriod)}>Back to this month</button>}
      </div>
      <button className="icon-button" aria-label="Next month" onClick={() => setPeriod(shiftPeriod(period, 1))}><ChevronRight /></button>
    </div>
  )
}

/** A panel that slides up on phones and sits centred on larger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref} aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="sheet">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><strong>{title}</strong><p>{children}</p></div>
}

export function LoadProblem({ error, retry }: { error: Error; retry: () => void }) {
  return <div className="empty" role="alert"><strong>{error.message}</strong><button className="button" onClick={retry}>Try again</button></div>
}
