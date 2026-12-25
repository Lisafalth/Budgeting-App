import { useState, type FormEvent } from 'react'
import { addDays, todayIn } from '../../shared/dates.ts'
import { amountInput, formatKr, parseAmount } from '../../shared/money.ts'
import { CATEGORY_COLORS, type Category, type EntryType, type Recurring, type Transaction } from '../../shared/types.ts'
import { useOverview, useSave } from './api.ts'
import { shortDate } from './format.ts'
import { CategoryIcon, ICONS, Segmented, Sheet, useApp } from './ui.tsx'

const TYPES = [{ value: 'expense' as const, label: 'Expense' }, { value: 'income' as const, label: 'Income' }]
const EVERY = [{ value: 1 as const, label: 'Monthly' }, { value: 3 as const, label: 'Quarterly' }, { value: 12 as const, label: 'Yearly' }]

export function AmountField({ value, onChange, autoFocus, label = 'Amount' }: {
  value: string; onChange: (value: string) => void; autoFocus?: boolean; label?: string
}) {
  return (
    <label className="amount">
      <span>{label}</span>
      <div><input inputMode="decimal" autoComplete="off" placeholder="0" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} /><b>kr</b></div>
    </label>
  )
}

function CategoryPicker({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { categories } = useApp()
  const shown = categories.filter((c) => !c.archived || c.id === value)
  return (
    <fieldset className="picker">
      <legend>Category</legend>
      {shown.map((c) => (
        <label key={c.id}>
          <input type="radio" name="category" checked={c.id === value} onChange={() => onChange(c.id)} />
          <CategoryIcon category={c} /><span>{c.name}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** Asks for a second tap before removing something. */
function DeleteButton({ label, onConfirm, disabled }: { label: string; onConfirm: () => void; disabled: boolean }) {
  const [asked, setAsked] = useState(false)
  return (
    <button type="button" className="button danger" disabled={disabled} onBlur={() => setAsked(false)} onClick={() => (asked ? onConfirm() : setAsked(true))}>
      {asked ? 'Tap again to delete' : label}
    </button>
  )
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch"><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}<small>{hint}</small></span>
    </label>
  )
}

function useForm(onClose: () => void) {
  const save = useSave()
  const [problem, setProblem] = useState('')
  const send = async (request: Parameters<typeof save.mutateAsync>[0], done: () => void) => {
    setProblem('')
    try {
      await save.mutateAsync(request)
      onClose()
      done()
    } catch (error) {
      setProblem((error as Error).message)
    }
  }
  return { send, problem, setProblem, busy: save.isPending }
}

const Problem = ({ text }: { text: string }) => (text ? <p className="problem" role="alert">{text}</p> : null)

export function EntrySheet({ entry, onClose }: { entry?: Transaction; onClose: () => void }) {
  const { toast, categories } = useApp()
  const undo = useSave()
  const { send, problem, setProblem, busy } = useForm(onClose)
  const today = todayIn()
  const [type, setType] = useState<EntryType>(entry?.type ?? 'expense')
  const [amount, setAmount] = useState(entry ? amountInput(entry.amount) : '')
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? null)
  const [date, setDate] = useState(entry?.date ?? today)
  const [note, setNote] = useState(entry?.note ?? '')
  const [every, setEvery] = useState<0 | 1 | 3 | 12>(0)
  const [subscription, setSubscription] = useState(true)

  function submit(event: FormEvent) {
    event.preventDefault()
    const ore = parseAmount(amount)
    if (!ore) return setProblem('Enter an amount, such as 129 or 129,50')
    if (type === 'expense' && !categoryId) return setProblem('Pick a category')
    if (!date) return setProblem('Pick a date')
    const body = { type, amount: ore, categoryId: type === 'income' ? null : categoryId }
    if (every) {
      const name = note.trim() || (type === 'income' ? 'Income' : categories.find((c) => c.id === categoryId)!.name)
      return send({ method: 'POST', path: '/recurring', body: { ...body, name, everyMonths: every, nextDate: date, subscription: type === 'expense' && subscription, earlyWhenClosed: type === 'income' } },
        () => toast(`${name} will repeat on its own`))
    }
    const full = { ...body, date, note }
    if (entry) return send({ method: 'PUT', path: `/transactions/${entry.id}`, body: full }, () => toast('Changes saved'))
    return send({ method: 'POST', path: '/transactions', body: full }, () => toast(`${formatKr(ore)} added`))
  }

  function remove(old: Transaction) {
    const { type, amount, date, categoryId, note, recurringId, countsOn } = old
    send({ method: 'DELETE', path: `/transactions/${old.id}` }, () =>
      toast('Deleted', () => undo.mutate({ method: 'POST', path: '/transactions', body: { type, amount, date, categoryId, note, recurringId, countsOn } })))
  }

  return (
    <Sheet title={entry ? 'Edit entry' : 'Add to your month'} onClose={onClose}>
      <form onSubmit={submit}>
        <Segmented label="Type" options={TYPES} value={type} onChange={setType} />
        <AmountField value={amount} onChange={setAmount} autoFocus={!entry} />
        {type === 'expense' && <CategoryPicker value={categoryId} onChange={setCategoryId} />}
        <div className="field">
          <span id="when">When</span>
          <div className="when" role="group" aria-labelledby="when">
            {[{ label: 'Today', d: today }, { label: 'Yesterday', d: addDays(today, -1) }].map(({ label, d }) => (
              <button key={d} type="button" className="chip" aria-pressed={date === d} onClick={() => setDate(d)}>{label}</button>
            ))}
            <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <label className="field"><span>{every ? 'Name' : 'Note (optional)'}</span>
          <input value={note} maxLength={60} placeholder={type === 'income' ? 'Salary, gift' : 'ICA, lunch with Sam'} onChange={(e) => setNote(e.target.value)} />
        </label>
        {!entry && (
          <div className="field"><span>Repeats</span>
            <Segmented label="Repeats" options={[{ value: 0 as const, label: 'Never' }, ...EVERY]} value={every} onChange={setEvery} />
          </div>
        )}
        {every > 0 && type === 'expense' && (
          <Switch label="This is a subscription" hint="Shows it on your Subscriptions page. Turn off for things like rent." checked={subscription} onChange={setSubscription} />
        )}
        <Problem text={problem} />
        <footer>
          {entry && <DeleteButton label="Delete" disabled={busy} onConfirm={() => remove(entry)} />}
          <button className="button primary" disabled={busy}>{entry ? 'Save changes' : type === 'income' ? 'Add income' : 'Add expense'}</button>
        </footer>
      </form>
    </Sheet>
  )
}

export function RecurringSheet({ item, subscription: startAsSubscription = false, onClose }: { item?: Recurring; subscription?: boolean; onClose: () => void }) {
  const { toast } = useApp()
  const { send, problem, setProblem, busy } = useForm(onClose)
  const [type, setType] = useState<EntryType>(item?.type ?? 'expense')
  const [name, setName] = useState(item?.name ?? '')
  const [amount, setAmount] = useState(item ? amountInput(item.amount) : '')
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? null)
  const [every, setEvery] = useState<1 | 3 | 12>(item?.everyMonths ?? 1)
  const [nextDate, setNextDate] = useState(item?.nextDate ?? todayIn())
  const [active, setActive] = useState(item?.active ?? true)
  const [subscription, setSubscription] = useState(item?.subscription ?? startAsSubscription)
  const [payee, setPayee] = useState(item?.payee ?? '')
  const [early, setEarly] = useState(item?.earlyWhenClosed ?? true)
  const isSubscription = type === 'expense' && subscription

  function submit(event: FormEvent) {
    event.preventDefault()
    const ore = parseAmount(amount)
    if (!name.trim()) return setProblem('Give it a name')
    if (!ore) return setProblem('Enter an amount, such as 129 or 129,50')
    if (type === 'expense' && !categoryId) return setProblem('Pick a category')
    if (!nextDate) return setProblem('Pick a date')
    const body = { type, name, amount: ore, categoryId: type === 'income' ? null : categoryId, everyMonths: every, nextDate, active, subscription: isSubscription, payee, earlyWhenClosed: type === 'income' && early, mightCancel: isSubscription && active && (item?.mightCancel ?? false) }
    send(item ? { method: 'PUT', path: `/recurring/${item.id}`, body } : { method: 'POST', path: '/recurring', body }, () => toast(`${name.trim()} saved`))
  }

  return (
    <Sheet title={isSubscription ? (item ? 'Edit subscription' : 'New subscription') : item ? 'Edit recurring' : 'New recurring'} onClose={onClose}>
      <form onSubmit={submit}>
        <Segmented label="Type" options={TYPES} value={type} onChange={setType} />
        <label className="field"><span>Name</span>
          <input value={name} maxLength={60} placeholder={type === 'income' ? 'Salary' : isSubscription ? 'Phone plan, Snapchat+' : 'Rent, savings'} autoFocus={!item} onChange={(e) => setName(e.target.value)} />
        </label>
        <AmountField value={amount} onChange={setAmount} />
        {isSubscription && (
          <label className="field"><span>Paid to (optional)</span>
            <input value={payee} maxLength={60} placeholder="The company that charges you" onChange={(e) => setPayee(e.target.value)} />
          </label>
        )}
        {type === 'expense' && <CategoryPicker value={categoryId} onChange={setCategoryId} />}
        <div className="field"><span>How often</span><Segmented label="How often" options={EVERY} value={every} onChange={setEvery} /></div>
        <label className="field"><span>{item ? 'Next payment' : 'First payment'}</span>
          <input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
        </label>
        {type === 'income' && (
          <Switch label="Arrives early on days off" hint="If the date is a weekend or Swedish holiday, it is added on the working day before." checked={early} onChange={setEarly} />
        )}
        {type === 'expense' && (
          <Switch label="This is a subscription" hint="Shows it on your Subscriptions page." checked={subscription} onChange={setSubscription} />
        )}
        {item && (
          <Switch label="Active" hint={isSubscription ? "Turn off once you've cancelled it. Past payments are kept." : 'Turn off to pause it. Paused months are skipped.'} checked={active} onChange={setActive} />
        )}
        <Problem text={problem} />
        <footer>
          {item && <DeleteButton label="Delete" disabled={busy} onConfirm={() => send({ method: 'DELETE', path: `/recurring/${item.id}` }, () => toast(`${item.name} deleted. Past payments are kept.`))} />}
          <button className="button primary" disabled={busy}>Save</button>
        </footer>
      </form>
    </Sheet>
  )
}

export function CategorySheet({ category, limit = 0, onClose }: { category?: Category; limit?: number; onClose: () => void }) {
  const { toast, period, settings, categories } = useApp()
  const overview = useOverview(period)
  const save = useSave()
  const { send, problem, setProblem, busy } = useForm(onClose)
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? 'dots')
  const [saving, setSaving] = useState(category?.saving ?? false)
  const [color, setColor] = useState(() =>
    category?.color ?? CATEGORY_COLORS.find((c) => !categories.some((x) => !x.archived && x.color === c)) ?? 'grey')
  const [amount, setAmount] = useState(limit ? amountInput(limit) : '')
  const summary = overview.data?.categories.find((c) => c.categoryId === category?.id)
  const committed = summary ? summary.spent + summary.upcoming : 0

  async function submit(event: FormEvent) {
    event.preventDefault()
    const ore = amount.trim() === '' ? 0 : parseAmount(amount)
    if (ore === null) return setProblem('Enter a limit, such as 2500, or leave it empty')
    if (!name.trim()) return setProblem('Give the category a name')
    try {
      let id = category?.id
      if (!id) id = ((await save.mutateAsync({ method: 'POST', path: '/categories', body: { name, icon, color, saving } })) as Category).id
      else if (name !== category!.name || icon !== category!.icon || color !== category!.color || saving !== category!.saving) await save.mutateAsync({ method: 'PUT', path: `/categories/${id}`, body: { name, icon, color, saving } })
      if (ore !== limit) await save.mutateAsync({ method: 'PUT', path: `/budgets/${id}`, body: { from: period, amount: ore } })
      onClose()
      toast(`${name.trim()} saved`)
    } catch (error) {
      setProblem((error as Error).message)
    }
  }

  return (
    <Sheet title={category ? category.name : 'New category'} onClose={onClose}>
      <form onSubmit={submit}>
        <AmountField label="Monthly limit" value={amount} onChange={setAmount} autoFocus={Boolean(category)} />
        <p className="hint">
          {committed > 0 && <>This month you have spent or planned {formatKr(committed)} here. </>}
          The limit applies from {settings.monthStartDay === 1 ? 'the month you have open' : `the month starting ${shortDate(overview.data?.start ?? todayIn())}`} and onwards.
        </p>
        <label className="field"><span>Name</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
        <Switch label="This is savings" hint="Counts as money saved, not spent." checked={saving} onChange={setSaving} />
        <fieldset className="picker icons">
          <legend>Colour</legend>
          {CATEGORY_COLORS.map((c) => (
            <label key={c} className="swatch" data-color={c}><input type="radio" name="color" aria-label={c} checked={color === c} onChange={() => setColor(c)} /><i /></label>
          ))}
        </fieldset>
        <fieldset className="picker icons">
          <legend>Icon</legend>
          {Object.keys(ICONS).map((key) => (
            <label key={key}><input type="radio" name="icon" aria-label={key} checked={icon === key} onChange={() => setIcon(key)} /><CategoryIcon category={{ icon: key, color }} /></label>
          ))}
        </fieldset>
        <Problem text={problem} />
        <footer>
          {category && <DeleteButton label="Remove" disabled={busy} onConfirm={() => send({ method: 'DELETE', path: `/categories/${category.id}` }, () => toast(`${category.name} removed. Past spending is kept.`))} />}
          <button className="button primary" disabled={busy || save.isPending}>Save</button>
        </footer>
      </form>
    </Sheet>
  )
}
