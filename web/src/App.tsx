import { ChartNoAxesColumn, House, Landmark, List, Repeat, Plus, Settings as Gear, WalletCards } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { todayIn } from '../../shared/dates.ts'
import type { Me } from '../../shared/types.ts'
import { Activity } from './Activity.tsx'
import { ApiError, useMe } from './api.ts'
import { BankKeeper, BankReview } from './Bank.tsx'
import { Budget } from './Budget.tsx'
import { CategorySheet, EntrySheet, RecurringSheet } from './Forms.tsx'
import { longDate } from './format.ts'
import { Home } from './Home.tsx'
import { Preferences } from './Preferences.tsx'
import { Stats } from './Stats.tsx'
import { Subscriptions } from './Subscriptions.tsx'
import { AppProvider, LoadProblem, type AppState, type SheetState } from './ui.tsx'
import { Onboarding, RecoveryCode, SignIn } from './Welcome.tsx'

const PAGES = {
  home: { label: 'Home', icon: House, page: Home },
  subscriptions: { label: 'Subscriptions', short: 'Subs', icon: Repeat, page: Subscriptions },
  activity: { label: 'Activity', icon: List, page: Activity },
  budget: { label: 'Budget', icon: WalletCards, page: Budget },
  stats: { label: 'Statistics', icon: ChartNoAxesColumn, page: Stats },
  bank: { label: 'From your bank', icon: Landmark, page: BankReview },
  preferences: { label: 'Preferences', icon: Gear, page: Preferences },
}
type PageKey = keyof typeof PAGES
/** Phones have room for four tabs. Activity is one tap away on Home, and in the side menu on computers. */
const TABS: PageKey[] = ['home', 'subscriptions', 'budget', 'stats']

function usePage(): PageKey {
  const read = () => (location.hash.slice(1) in PAGES ? (location.hash.slice(1) as PageKey) : 'home')
  const [page, setPage] = useState(read)
  useEffect(() => {
    const change = () => { setPage(read()); window.scrollTo(0, 0) }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  return page
}

function Shell({ me }: { me: Me }) {
  const page = usePage()
  const [period, setPeriod] = useState(me.currentPeriod)
  // When a new budget month starts while the app is open, follow along unless another month is being viewed.
  const [current, setCurrent] = useState(me.currentPeriod)
  if (current !== me.currentPeriod) {
    setCurrent(me.currentPeriod)
    if (period === current) setPeriod(me.currentPeriod)
  }
  const [sheet, setSheet] = useState<SheetState | null>(null)
  const [message, setMessage] = useState<{ text: string; undo?: () => void } | null>(null)
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), message.undo ? 7000 : 3000)
    return () => clearTimeout(timer)
  }, [message])

  const app = useMemo<AppState>(() => ({
    settings: me.settings, categories: me.categories, currentPeriod: me.currentPeriod, period, setPeriod,
    open: setSheet, toast: (text, undo) => setMessage({ text, undo }),
  }), [me, period])
  const { page: Page } = PAGES[page]
  const close = () => setSheet(null)
  const link = (key: PageKey) => {
    const { label, icon: Icon } = PAGES[key]
    const short = key === 'subscriptions' ? PAGES[key].short : undefined
    return <a key={key} href={`#${key}`} aria-current={page === key ? 'page' : undefined}><Icon aria-hidden /><span className={short && 'long'}>{label}</span>{short && <span className="short" aria-hidden>{short}</span>}</a>
  }
  return (
    <AppProvider value={app}>
      <div className="shell">
        <header className="top"><span>{longDate(todayIn())}</span>{import.meta.env.MODE === 'preview' && <span className="tag">Sample data</span>}
          <a className="icon-button" href="#preferences" aria-label="Preferences"><Gear aria-hidden /></a>
        </header>
        <nav aria-label="Main">
          <b className="logo">My budget</b>
          <div className="tabs">{TABS.map(link)}</div>
          <button className="add" onClick={() => setSheet({ kind: 'entry' })}><Plus aria-hidden /><span>Add</span></button>
          <div className="wide-only">{link('activity')}</div>
          <div className="wide-only last">{link('preferences')}</div>
        </nav>
        <main><Page /></main>
      </div>
      <BankKeeper />
      {sheet?.kind === 'entry' && <EntrySheet entry={sheet.entry} onClose={close} />}
      {sheet?.kind === 'recurring' && <RecurringSheet item={sheet.item} subscription={sheet.subscription} onClose={close} />}
      {sheet?.kind === 'category' && <CategorySheet category={sheet.category} limit={sheet.limit} onClose={close} />}
      <div className="toast" role="status">
        {message && <div>{message.text}{message.undo && <button onClick={() => { message.undo!(); setMessage(null) }}>Undo</button>}</div>}
      </div>
    </AppProvider>
  )
}

export function App() {
  // Kept here so the code stays on screen even when the account loads behind it.
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)
  const { data: me, error, refetch } = useMe()
  if (recoveryCode) return <RecoveryCode code={recoveryCode} onDone={() => { setRecoveryCode(null); refetch() }} />
  if (error instanceof ApiError && error.status === 401) return <SignIn onCode={setRecoveryCode} />
  if (error && !me) return <LoadProblem error={error} retry={refetch} />
  if (!me) return null
  return me.settings.onboarded ? <Shell me={me} /> : <Onboarding />
}
