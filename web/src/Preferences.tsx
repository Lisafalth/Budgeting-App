import { useRef, useState, type FormEvent } from 'react'
import { queryClient, request, useSave } from './api.ts'
import { BankSettings } from './Bank.tsx'
import { Sheet, useApp } from './ui.tsx'

function Backup() {
  const { toast } = useApp()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => { setFile(null); setProblem(''); if (input.current) input.current.value = '' }

  async function restore() {
    setBusy(true)
    setProblem('')
    try {
      const text = await file!.text()
      let data: unknown
      try { data = JSON.parse(text) } catch { throw new Error('That file is not a backup from this app') }
      await request('POST', '/restore', data)
      await queryClient.invalidateQueries()
      close()
      toast('Your backup is restored')
    } catch (error) {
      setProblem((error as Error).message)
    }
    setBusy(false)
  }

  return (
    <section>
      <h2>Your data</h2>
      <p className="hint">The app saves a copy by itself every day and keeps the last 14. Download one now and then too, so you have a copy somewhere else.</p>
      <div className="buttons">
        <a className="button" href="/api/backup" download>Download a backup</a>
        <button className="button" onClick={() => input.current!.click()}>Restore a backup</button>
        <a className="button" href="/api/export.csv" download>Download for a spreadsheet</a>
      </div>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      {file && (
        <Sheet title="Replace everything?" onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); restore() }}>
            <p>Everything in the app now is replaced by what is in {file.name}. Download a backup of today first if you might want it back.</p>
            {problem && <p className="problem" role="alert">{problem}</p>}
            <footer><button type="button" className="button" onClick={close}>Keep what I have</button><button className="button primary" disabled={busy}>Replace</button></footer>
          </form>
        </Sheet>
      )}
    </section>
  )
}

function Security() {
  const { toast } = useApp()
  const [open, setOpen] = useState<'password' | 'code' | null>(null)
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => { setOpen(null); setCurrent(''); setPassword(''); setCode(''); setProblem('') }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      if (open === 'password') {
        await request('POST', '/auth/password', { current, password })
        close()
        toast('Password changed. Other devices are signed out.')
      } else {
        setCode((await request<{ recoveryCode: string }>('POST', '/auth/recovery-code', { current })).recoveryCode)
      }
    } catch (error) {
      setProblem((error as Error).message)
    }
    setBusy(false)
  }

  return (
    <section>
      <h2>Sign-in</h2>
      <div className="buttons">
        <button className="button" onClick={() => setOpen('password')}>Change password</button>
        <button className="button" onClick={() => setOpen('code')}>New recovery code</button>
        <button className="button" onClick={async () => { await request('POST', '/auth/logout', {}); queryClient.clear(); location.assign('/') }}>Sign out</button>
      </div>
      {open && (
        <Sheet title={open === 'password' ? 'Change password' : 'New recovery code'} onClose={close}>
          {code ? (
            <form onSubmit={(e) => { e.preventDefault(); close() }}>
              <p className="code">{code}</p>
              <p className="hint">Save this somewhere safe. The old code no longer works, and you won't see this one again.</p>
              <footer><button className="button primary">I have saved it</button></footer>
            </form>
          ) : (
            <form onSubmit={submit}>
              <label className="field"><span>Current password</span><input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
              {open === 'password' && <label className="field"><span>New password</span><input type="password" required minLength={10} autoComplete="new-password" placeholder="At least 10 characters" value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
              {problem && <p className="problem" role="alert">{problem}</p>}
              <footer><button className="button primary" disabled={busy}>{open === 'password' ? 'Change password' : 'Make a new code'}</button></footer>
            </form>
          )}
        </Sheet>
      )}
    </section>
  )
}

export function Preferences() {
  const { settings, toast, setPeriod } = useApp()
  const save = useSave()
  const afterReset = async (to: 'sample' | 'empty') => {
    // Loaded only here, so the real app never carries the preview's code.
    if (import.meta.env.MODE === 'preview') (await import('./preview.ts')).resetPreview(to)
    location.hash = 'home'
    await queryClient.resetQueries()
  }
  return (
    <div className="preferences">
      <h1>Preferences</h1>
      <section>
        <h2>Budget month</h2>
        <label className="field"><span>Starts on day</span>
          <select value={settings.monthStartDay} disabled={save.isPending} onChange={(e) => {
            const monthStartDay = Number(e.target.value)
            save.mutate({ method: 'PATCH', path: '/settings', body: { monthStartDay } }, {
              onSuccess: async () => {
                setPeriod((await request<{ currentPeriod: string }>('GET', '/me')).currentPeriod)
                toast('Budget month updated')
              },
              onError: (error) => toast(error.message),
            })
          }}>
            {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>
        <p className="hint">Use your payday to budget from salary to salary. With 25, January runs from 25 December to 24 January.</p>
      </section>
      <BankSettings />
      {import.meta.env.MODE === 'preview' ? (
        <section>
          <h2>Preview data</h2>
          <p className="hint">This preview uses made-up numbers. What you change stays in this browser only, so don't keep your real budget here.</p>
          <div className="buttons">
            <button className="button" onClick={() => afterReset('empty')}>Try it as a new user</button>
            <button className="button" onClick={() => afterReset('sample')}>Reset the sample month</button>
          </div>
        </section>
      ) : <><Backup /><Security /></>}
    </div>
  )
}
