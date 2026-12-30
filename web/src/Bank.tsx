import { Check, ChevronRight, Landmark } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { todayIn } from '../../shared/dates.ts'
import { formatKr } from '../../shared/money.ts'
import type { BankStatus, BankSuggestion, ReviewItem } from '../../shared/types.ts'
import { queryClient, request, useBank, useSave } from './api.ts'
import { Switch } from './Forms.tsx'
import { dayName, shortDate } from './format.ts'
import { CategoryIcon, Empty, LoadProblem, Sheet, useApp } from './ui.tsx'

const isoDay = (iso: string) => shortDate(iso.slice(0, 10))
const WEEK = 7 * 86_400_000

/**
 * What the bank sent back in the address. Read as the page loads, so the right
 * page opens at once, and kept while the person signs in if they have to.
 */
let answer = location.pathname === '/bank' ? new URLSearchParams(location.search) : null
if (answer) history.replaceState(null, '', '/#preferences')

/** Finishes the connection when the bank sends the person back, and fetches new payments when it is time. */
export function BankKeeper() {
  const { toast } = useApp()
  const { data } = useBank()
  const [choosing, setChoosing] = useState(false)

  useEffect(() => {
    if (!answer) return
    const code = answer.get('code')
    const state = answer.get('state') ?? ''
    answer = null
    if (!code) return toast('The bank was not connected')
    request('POST', '/bank/finish', { code, state })
      .then(() => { setChoosing(true); return queryClient.invalidateQueries() })
      .catch((error: Error) => toast(error.message))
  }, [])

  const due = data?.due ?? false
  useEffect(() => {
    // A failed fetch is not worth interrupting for. It is tried again later, and Preferences shows how old the data is.
    if (due) request('POST', '/bank/sync', { asked: false }).catch(() => {}).finally(() => queryClient.invalidateQueries())
  }, [due])

  return choosing && data?.connection ? <AccountsSheet connection={data.connection} onClose={() => setChoosing(false)} /> : null
}

type Connection = NonNullable<BankStatus['connection']>

function AccountsSheet({ connection, onClose }: { connection: Connection; onClose: () => void }) {
  const { toast } = useApp()
  const save = useSave()
  const [used, setUsed] = useState(() => new Set(connection.accounts.filter((a) => a.use).map((a) => a.id)))
  const [from, setFrom] = useState(connection.accounts.find((a) => a.use)?.from ?? connection.accounts[0]?.from ?? todayIn())
  const [problem, setProblem] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setProblem('')
    try {
      await save.mutateAsync({ method: 'PUT', path: '/bank/accounts', body: connection.accounts.map((a) => ({ id: a.id, use: used.has(a.id), from })) })
      if (used.size > 0) await save.mutateAsync({ method: 'POST', path: '/bank/sync', body: { asked: true } })
      onClose()
      location.hash = used.size > 0 ? 'bank' : 'preferences'
      toast(used.size > 0 ? 'Your payments are here' : 'Accounts saved')
    } catch (error) {
      setProblem((error as Error).message)
    }
  }

  return (
    <Sheet title="Choose accounts" onClose={onClose}>
      {connection.accounts.length === 0 ? (
        <Empty title="No accounts to show">Link the account at Enable Banking first, then connect the bank again.</Empty>
      ) : (
        <form onSubmit={submit}>
          <div>
            {connection.accounts.map((a) => a.currency === 'SEK'
              ? <Switch key={a.id} label={a.name} hint={a.ending && `Ends in ${a.ending}`} checked={used.has(a.id)}
                  onChange={(on) => setUsed((old) => { const next = new Set(old); if (on) next.add(a.id); else next.delete(a.id); return next })} />
              : <p key={a.id} className="hint">{a.name} is in {a.currency}, which the app can't use yet.</p>)}
          </div>
          <label className="field"><span>Fetch payments from</span><input type="date" required value={from} max={todayIn()} onChange={(e) => setFrom(e.target.value)} /></label>
          <p className="hint">Many banks only share the last 90 days.</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <footer><button className="button primary" disabled={save.isPending}>{save.isPending ? 'Fetching' : 'Save and fetch'}</button></footer>
        </form>
      )}
    </Sheet>
  )
}

function ConnectSheet({ onClose }: { onClose: () => void }) {
  const [banks, setBanks] = useState<string[] | null>(null)
  const [bank, setBank] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    request<string[]>('GET', '/bank/banks').then((all) => {
      setBanks(all)
      setBank(all.find((b) => b.startsWith('Länsförsäkringar')) ?? all[0] ?? '')
    }).catch((error: Error) => setProblem(error.message))
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      location.assign((await request<{ url: string }>('POST', '/bank/connect', { bank })).url)
    } catch (error) {
      setProblem((error as Error).message)
      setBusy(false)
    }
  }

  return (
    <Sheet title="Connect your bank" onClose={onClose}>
      <form onSubmit={submit}>
        <p>You approve with BankID through Enable Banking, the service that passes your payments on. The app can read them, but never move money.</p>
        <label className="field"><span>Bank</span>
          <select value={bank} disabled={!banks} onChange={(e) => setBank(e.target.value)}>
            {banks ? banks.map((b) => <option key={b}>{b}</option>) : <option>Loading</option>}
          </select>
        </label>
        <p className="hint">If you come back in your browser instead of the app on your home screen, finish there. The app shows the same afterwards.</p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <footer><button className="button primary" disabled={busy || !bank}>Continue</button></footer>
      </form>
    </Sheet>
  )
}

export function BankSettings() {
  const { toast } = useApp()
  const { data } = useBank()
  const save = useSave()
  const [open, setOpen] = useState<'connect' | 'accounts' | 'disconnect' | null>(null)
  const close = () => setOpen(null)
  if (!data) return null
  const { connection } = data
  const used = connection?.accounts.filter((a) => a.use) ?? []
  const fetchNow = () => save.mutate({ method: 'POST', path: '/bank/sync', body: { asked: true } }, {
    onSuccess: () => toast('Your payments are up to date'),
    onError: (error) => { toast(error.message); queryClient.invalidateQueries() },
  })
  return (
    <section>
      <h2>Your bank</h2>
      {!data.available ? <p className="hint">The bank connection is not switched on for this server yet. The README explains how.</p>
        : !connection ? <>
          <p className="hint">Get your payments from the bank, ready to check and sort. The app can read them, but never move money.</p>
          <div className="buttons"><button className="button primary" onClick={() => setOpen('connect')}>Connect bank</button></div>
        </> : <>
          <p><b>{connection.bank}</b></p>
          {connection.status === 'expired'
            ? <p className="problem">Your approval has ended. Connect again to keep getting payments.</p>
            : <p className="hint">
                {used.length === 0 ? 'No accounts chosen yet.' : `${used.map((a) => a.name).join(', ')}.`}
                {connection.lastSynced && ` Last updated ${dayName(todayIn()) === dayName(localDay(connection.lastSynced)) ? 'today' : shortDate(localDay(connection.lastSynced))}.`}
                {connection.validUntil && ` Approved until ${isoDay(connection.validUntil)}.`}
              </p>}
          {connection.notice && <p className="problem">{connection.notice}</p>}
          <div className="buttons">
            {connection.status === 'active' && used.length > 0 && <button className="button" disabled={save.isPending} onClick={fetchNow}>{save.isPending ? 'Fetching' : 'Fetch now'}</button>}
            {connection.status === 'active' && <button className="button" onClick={() => setOpen('accounts')}>Choose accounts</button>}
            <button className="button" onClick={() => setOpen('connect')}>Connect again</button>
            <button className="button" onClick={() => setOpen('disconnect')}>Disconnect</button>
          </div>
        </>}
      {open === 'connect' && <ConnectSheet onClose={close} />}
      {open === 'accounts' && connection && <AccountsSheet connection={connection} onClose={close} />}
      {open === 'disconnect' && (
        <Sheet title="Disconnect the bank?" onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate({ method: 'DELETE', path: '/bank' }, { onSuccess: () => { close(); toast('Bank disconnected') }, onError: (error) => toast(error.message) }) }}>
            <p>No new payments are fetched. Everything already in the app stays.</p>
            <footer><button type="button" className="button" onClick={close}>Stay connected</button><button className="button primary" disabled={save.isPending}>Disconnect</button></footer>
          </form>
        </Sheet>
      )}
    </section>
  )
}

const localDay = (time: number) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(time)

/** Shown on the home page only when there is something to do. */
export function BankCard() {
  const { data } = useBank()
  if (!data?.available && !data?.toReview.length) return null
  const { connection, toReview } = data
  const ending = connection?.validUntil && Date.parse(connection.validUntil) - Date.now() < WEEK
  const count = toReview.length
  if (count === 0 && connection?.status !== 'expired' && !ending) return null
  return (
    <a className="bank-card" href={count > 0 ? '#bank' : '#preferences'}>
      <span className="cat-icon" data-color="blue"><Landmark size={20} aria-hidden /></span>
      <span><b>{count > 0 ? `${count} ${count === 1 ? 'payment' : 'payments'} to review` : connection?.status === 'expired' ? 'Connect your bank again' : 'Your bank approval ends soon'}</b>
        <small>{count > 0 ? 'From your bank' : 'Approve with BankID to keep getting payments'}</small></span>
      <ChevronRight aria-hidden />
    </a>
  )
}

/** The menu's value for a suggestion: what kind it is, and the category when there is one. */
const SAME = 'same'
const SKIP = 'skip'
const INCOME = 'income'
const startValue = ({ type, suggestion: s }: ReviewItem) =>
  s.kind === 'add' ? (type === 'income' ? INCOME : (s.categoryId ?? '')) : s.kind === 'skip' ? SKIP : SAME

function toChoice(item: ReviewItem, value: string) {
  const { id, suggestion: s, text } = item
  if (value === SKIP) return { kind: 'skip', id }
  if (value === SAME && s.kind === 'match') return { kind: 'match', id, transactionId: s.transactionId }
  if (value === SAME && s.kind === 'recurring') return { kind: 'recurring', id, recurringId: s.recurringId }
  return { kind: 'add', id, categoryId: value === INCOME ? null : value, note: text }
}

const sameLabel = (s: Extract<BankSuggestion, { kind: 'match' | 'recurring' }>, amount: number) =>
  `Same as ${s.name}, ${shortDate(s.date)}${s.amount === amount ? '' : `, ${formatKr(s.amount)}`}`

export function BankReview() {
  const { categories, toast } = useApp()
  const { data, error, refetch } = useBank()
  const save = useSave()
  const undo = useSave()
  const [picked, setPicked] = useState<Record<string, string>>({})
  if (error) return <LoadProblem error={error} retry={refetch} />
  if (!data) return null

  const items = data.toReview
  const valueOf = (item: ReviewItem) => picked[item.id] ?? startValue(item)
  const ready = items.filter((i) => valueOf(i))

  function accept(chosen: ReviewItem[]) {
    const reversible = chosen.filter((i) => valueOf(i) !== SAME).map((i) => i.id)
    const all = chosen.length === reversible.length
    // The server takes at most 500 at a time.
    save.mutate({ method: 'POST', path: '/bank/review', body: chosen.slice(0, 500).map((i) => toChoice(i, valueOf(i))) }, {
      onSuccess: () => toast(chosen.length === 1 ? (valueOf(chosen[0]) === SKIP ? 'Skipped' : valueOf(chosen[0]) === SAME ? 'Matched' : 'Added') : `${Math.min(chosen.length, 500)} payments done`,
        all ? () => undo.mutate({ method: 'POST', path: '/bank/reopen', body: reversible }) : undefined),
      onError: (problem) => { toast(problem.message); queryClient.invalidateQueries() },
    })
  }

  return (
    <div className="bank">
      <h1>From your bank</h1>
      {items.length === 0 ? (
        <section><Empty title="All done">New payments show up here when the bank has them.</Empty></section>
      ) : <>
        <section className="plan">
          <p>{items.length} {items.length === 1 ? 'payment' : 'payments'} to review</p>
          <p className="hero-note">Check where each one goes. They count in your budget once you accept them.</p>
          {ready.length > 1 && <div className="buttons"><button className="button primary" disabled={save.isPending} onClick={() => accept(ready)}>Accept {ready.length === items.length ? 'all' : `${ready.length} with a suggestion`}</button></div>}
        </section>
        <section>
          <ul>
            {items.map((item) => {
              const value = valueOf(item)
              const s = item.suggestion
              return (
                <li key={item.id} className="review">
                  <div className="row">
                    {value === SKIP || (item.type === 'expense' && !categories.some((c) => c.id === value))
                      ? <span className="cat-icon" data-color="grey"><Landmark size={20} aria-hidden /></span>
                      : <CategoryIcon category={categories.find((c) => c.id === value)} />}
                    <span><b>{item.text}</b><small>{[dayName(item.date), item.account].filter(Boolean).join(', ')}</small></span>
                    <strong className={item.type}>{item.type === 'income' ? '+' : ''}{formatKr(item.amount)}</strong>
                  </div>
                  <div className="review-choice">
                    <select aria-label={`What ${item.text} is`} value={value} onChange={(e) => setPicked((old) => ({ ...old, [item.id]: e.target.value }))}>
                      {!value && <option value="">Pick a category</option>}
                      {(s.kind === 'match' || s.kind === 'recurring') && <option value={SAME}>{sameLabel(s, item.amount)}</option>}
                      {item.type === 'income' ? <option value={INCOME}>Income</option>
                        : categories.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value={SKIP}>{s.kind === 'skip' ? 'Between your accounts, skip' : "Skip, don't count it"}</option>
                    </select>
                    <button className="accept" aria-label={`Accept ${item.text}`} disabled={!value || save.isPending} onClick={() => accept([item])}><Check aria-hidden /></button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      </>}
    </div>
  )
}
