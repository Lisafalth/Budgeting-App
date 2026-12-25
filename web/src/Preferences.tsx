import { queryClient, request, useSave } from './api.ts'
import { PREVIEW, resetPreview } from './preview.ts'
import { useApp } from './ui.tsx'

export function Preferences() {
  const { settings, toast, setPeriod } = useApp()
  const save = useSave()
  const afterReset = async (to: 'sample' | 'empty') => {
    resetPreview(to)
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
      {PREVIEW ? (
        <section>
          <h2>Preview data</h2>
          <p className="hint">This preview uses made-up numbers. What you change stays in this browser only, so don't keep your real budget here.</p>
          <div className="buttons">
            <button className="button" onClick={() => afterReset('empty')}>Try it as a new user</button>
            <button className="button" onClick={() => afterReset('sample')}>Reset the sample month</button>
          </div>
        </section>
      ) : (
        <section>
          <h2>Your data</h2>
          <div className="buttons">
            <a className="button" href="/api/export.csv" download>Download as a spreadsheet file</a>
            <button className="button" onClick={async () => { await request('POST', '/auth/logout', {}); queryClient.clear(); location.assign('/') }}>Sign out</button>
          </div>
        </section>
      )}
    </div>
  )
}
