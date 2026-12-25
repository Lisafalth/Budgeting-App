import { addDays } from './dates.ts'
import type { DateStr } from './types.ts'

/** Days besides weekends when Swedish banks move no money, including the eves. */
const FIXED = ['01-01', '01-06', '05-01', '06-06', '12-24', '12-25', '12-26', '12-31']

/** Easter Sunday, by the anonymous Gregorian method. */
export function easter(year: number): DateStr {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`
}

const weekday = (date: DateStr) => new Date(`${date}T00:00:00Z`).getUTCDay()

export function isBankClosed(date: DateStr): boolean {
  const day = weekday(date)
  if (day === 0 || day === 6 || FIXED.includes(date.slice(5))) return true
  const sunday = easter(Number(date.slice(0, 4)))
  // Good Friday, Easter Monday and Ascension Day.
  if ([-2, 1, 39].some((offset) => addDays(sunday, offset) === date)) return true
  // Midsummer's Eve is the Friday between 19 and 25 June.
  return day === 5 && date.slice(5) >= '06-19' && date.slice(5) <= '06-25'
}

/** The date itself, or the last working day before it when banks are closed. */
export function workingDayOnOrBefore(date: DateStr): DateStr {
  while (isBankClosed(date)) date = addDays(date, -1)
  return date
}
