import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { addMonths, todayIn } from '../../shared/dates.ts'
import { parseAmount } from '../../shared/money.ts'
import { queryClient, request } from './api.ts'
import { AmountField } from './Forms.tsx'
import { Leaves } from './Leaves.tsx'

function useSubmit(send: () => Promise<unknown>) {
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await send()
      await queryClient.invalidateQueries()
    } catch (error) {
      setProblem((error as Error).message)
    }
    setBusy(false)
  }
  return { submit, problem, busy }
}

function Frame({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return <main className="welcome"><header><Leaves /><b className="logo">Lisa</b><h1>{title}</h1><p>{lead}</p></header>{children}</main>
}

export function SignIn() {
  const [status, setStatus] = useState<{ firstUser: boolean; inviteNeeded: boolean } | null>(null)
  const [joining, setJoining] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', invite: '' })
  useEffect(() => {
    request<{ firstUser: boolean; inviteNeeded: boolean }>('GET', '/auth/status')
      .then((s) => { setStatus(s); setJoining(s.firstUser) })
      .catch(() => setStatus({ firstUser: false, inviteNeeded: true }))
  }, [])
  const { submit, problem, busy } = useSubmit(() => request('POST', joining ? '/auth/signup' : '/auth/login', form))
  if (!status) return null
  const field = (key: keyof typeof form, label: string, props: object) => (
    <label className="field"><span>{label}</span><input required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} /></label>
  )
  return (
    <Frame title={joining ? 'Create your account' : 'Welcome back'} lead="Know what you can spend, every day of the month.">
      <form onSubmit={submit}>
        {joining && field('name', 'Name', { autoComplete: 'given-name', maxLength: 40 })}
        {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
        {field('password', 'Password', { type: 'password', autoComplete: joining ? 'new-password' : 'current-password', ...(joining && { minLength: 10, placeholder: 'At least 10 characters' }) })}
        {joining && status.inviteNeeded && field('invite', 'Invite code', { autoComplete: 'off' })}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="button primary" disabled={busy}>{joining ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="text-button" onClick={() => setJoining(!joining)}>{joining ? 'I already have an account' : 'I have an invite code'}</button>
      </form>
    </Frame>
  )
}

export function Onboarding() {
  const today = todayIn()
  const next = (day: number) => {
    const date = addMonths(today, 0, day)
    return date >= today ? date : addMonths(today, 1, day)
  }
  const [salary, setSalary] = useState('')
  const [payday, setPayday] = useState(next(25))
  const [rent, setRent] = useState('')
  const [rentDate, setRentDate] = useState(next(31))
  const read = (text: string, date: string) => {
    if (!text.trim()) return null
    const amount = parseAmount(text)
    if (!amount) throw new Error('Enter amounts such as 25000, or leave them empty')
    if (!date) throw new Error('Pick a date for each amount')
    return { amount, date }
  }
  const { submit, problem, busy } = useSubmit(async () => {
    const pay = read(salary, payday)
    return request('POST', '/onboarding', {
      monthStartDay: pay ? Math.min(28, Number(payday.slice(8))) : 1, salary: pay, rent: read(rent, rentDate),
    })
  })
  return (
    <Frame title="Start with the two big ones" lead="Your budget month will run from payday to payday. Leave anything you don't know yet empty.">
      <form onSubmit={submit}>
        <AmountField label="Salary after tax" value={salary} onChange={setSalary} autoFocus />
        <label className="field"><span>Next payday</span><input type="date" value={payday} onChange={(e) => setPayday(e.target.value)} /></label>
        <p className="hint">Already paid this month? Pick that date instead, so it counts.</p>
        <AmountField label="Rent" value={rent} onChange={setRent} />
        <label className="field"><span>Next rent payment</span><input type="date" value={rentDate} onChange={(e) => setRentDate(e.target.value)} /></label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="button primary" disabled={busy}>Create my budget</button>
      </form>
    </Frame>
  )
}
