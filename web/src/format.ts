import { addDays, periodRange, todayIn } from '../../shared/dates.ts'
import type { DateStr, PeriodKey } from '../../shared/types.ts'

const make = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' })
  return (date: DateStr) => format.format(new Date(`${date}T00:00:00Z`))
}
export const shortDate = make({ day: 'numeric', month: 'short' })
export const longDate = make({ weekday: 'long', day: 'numeric', month: 'long' })
const monthYear = make({ month: 'long', year: 'numeric' })
const monthOnly = make({ month: 'long' })
const monthShort = make({ month: 'short' })

export const periodName = (period: PeriodKey) => monthYear(`${period}-01`)
export const periodMonth = (period: PeriodKey) => monthOnly(`${period}-01`)
export const periodShort = (period: PeriodKey) => monthShort(`${period}-01`)

export function periodDates(period: PeriodKey, startDay: number) {
  const { start, end } = periodRange(period, startDay)
  return `${shortDate(start)} to ${shortDate(end)}`
}

export function dayName(date: DateStr) {
  const today = todayIn()
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  if (date === addDays(today, 1)) return 'Tomorrow'
  return longDate(date)
}
