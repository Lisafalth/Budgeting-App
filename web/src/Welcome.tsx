import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { addMonths, todayIn } from '../../shared/dates.ts'
import { parseAmount } from '../../shared/money.ts'
import { queryClient, request } from './api.ts'
import { AmountField } from './Forms.tsx'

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
  return <main className="welcome"><header><b className="logo">My budget</b><h1>{title}</h1><p>{lead}</p></header>{children}</main>
}

const MODES = {
  signin: { title: 'Welcome back', path: '/auth/login', button: 'Sign in' },
  join: { title: 'Create your account', path: '/auth/signup', button: 'Create account' },
  forgot: { title: 'Choose a new password', path: '/auth/reset', button: 'Save new password' },
}

export function SignIn({ onCode }: { onCode: (recoveryCode: string) => void }) {
  const [status, setStatus] = useState<{ firstUser: boolean; inviteNeeded: boolean } | null>(null)
  const [mode, setMode] = useState<keyof typeof MODES>('signin')
  const [form, setForm] = useState({ name: '', email: '', password: '', invite: '', code: '' })
  useEffect(() => {
    request<{ firstUser: boolean; inviteNeeded: boolean }>('GET', '/auth/status')
      .then((s) => { setStatus(s); if (s.firstUser) setMode('join') })
      .catch(() => setStatus({ firstUser: false, inviteNeeded: true }))
  }, [])
  const { title, path, button } = MODES[mode]
  const { submit, problem, busy } = useSubmit(async () => {
    const { recoveryCode } = await request<{ recoveryCode?: string }>('POST', path, form)
    if (recoveryCode) onCode(recoveryCode)
  })
  if (!status) return null
  const field = (key: keyof typeof form, label: string, props: object) => (
    <label className="field"><span>{label}</span><input required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} /></label>
  )
  const link = (to: keyof typeof MODES, label: string) => <button type="button" className="text-button" onClick={() => setMode(to)}>{label}</button>
  return (
    <Frame title={title} lead={mode === 'forgot' ? 'Use the recovery code you saved when you created your account.' : 'Know what you can spend, every day of the month.'}>
      <form onSubmit={submit} key={mode}>
        {mode === 'join' && field('name', 'Name', { autoComplete: 'given-name', maxLength: 40 })}
        {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
        {mode === 'forgot' && field('code', 'Recovery code', { autoComplete: 'off', autoCapitalize: 'characters', placeholder: 'ABCDE-FGHJK-MNPQR-STVWX' })}
        {field('password', mode === 'forgot' ? 'New password' : 'Password', { type: 'password', autoComplete: mode === 'signin' ? 'current-password' : 'new-password', ...(mode !== 'signin' && { minLength: 10, placeholder: 'At least 10 characters' }) })}
        {mode === 'join' && status.inviteNeeded && field('invite', 'Invite code', { autoComplete: 'off' })}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="button primary" disabled={busy}>{button}</button>
        {mode === 'signin' ? <>{link('forgot', 'I forgot my password')}{link('join', 'I have an invite code')}</> : link('signin', 'Back to sign in')}
      </form>
    </Frame>
  )
}

export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Frame title="Save your recovery code" lead="It is the only way back in if you forget your password. You won't see it again.">
      <form onSubmit={(e) => { e.preventDefault(); onDone() }}>
        <p className="code">{code}</p>
        <button type="button" className="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the code'}</button>
        <p className="hint">Keep it in a password manager or on paper, not only on this phone.</p>
        <button className="button primary">I have saved it</button>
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
