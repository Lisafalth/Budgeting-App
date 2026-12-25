import type { DateStr, PeriodKey } from './types.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const DAY_MS = 86_400_000

function parts(date: DateStr): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number)
  return [y, m, d]
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = parts(value)
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function addDays(date: DateStr, days: number): DateStr {
  const [y, m, d] = parts(date)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function daysBetween(from: DateStr, to: DateStr): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

export function shiftPeriod(period: PeriodKey, months: number): PeriodKey {
  const [y, m] = period.split('-').map(Number)
  const index = y * 12 + (m - 1) + months
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/** Moves a date forward by whole months, keeping the preferred day where the month has it. */
export function addMonths(date: DateStr, months: number, day: number): DateStr {
  const target = shiftPeriod(date.slice(0, 7), months)
  const [y, m] = target.split('-').map(Number)
  return `${target}-${pad(Math.min(day, daysInMonth(y, m)))}`
}

/** Today's date in a time zone (or the device's own when none is given). */
export function todayIn(timeZone?: string): DateStr {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

/**
 * A budget month is named after the calendar month it mostly covers. With a
 * start day of 25, "January" runs from 25 December to 24 January.
 */
export function periodRange(period: PeriodKey, startDay: number): { start: DateStr; end: DateStr } {
  const first = startDay > 15 ? shiftPeriod(period, -1) : period
  return {
    start: `${first}-${pad(startDay)}`,
    end: addDays(`${shiftPeriod(first, 1)}-${pad(startDay)}`, -1),
  }
}

export function periodOf(date: DateStr, startDay: number): PeriodKey {
  const started = Number(date.slice(8)) >= startDay ? date.slice(0, 7) : shiftPeriod(date.slice(0, 7), -1)
  return startDay > 15 ? shiftPeriod(started, 1) : started
}
