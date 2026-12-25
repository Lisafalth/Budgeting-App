import { describe, expect, test } from 'vitest'
import { addMonths, isDate, periodOf, periodRange } from '../shared/dates.ts'
import { easter, workingDayOnOrBefore } from '../shared/holidays.ts'
import { formatKr, parseAmount } from '../shared/money.ts'

describe('budget months', () => {
  test('starting on the 1st follow the calendar', () => {
    expect(periodRange('2027-02', 1)).toEqual({ start: '2027-02-01', end: '2027-02-28' })
    expect(periodOf('2027-02-28', 1)).toBe('2027-02')
  })

  test('starting on the 25th are named after the month they pay for', () => {
    expect(periodRange('2027-01', 25)).toEqual({ start: '2026-12-25', end: '2027-01-24' })
    expect(periodOf('2026-12-24', 25)).toBe('2026-12')
    expect(periodOf('2026-12-25', 25)).toBe('2027-01')
  })

  test('every date falls inside its own month for every start day', () => {
    for (let startDay = 1; startDay <= 28; startDay++) {
      for (const date of ['2026-12-31', '2027-01-01', '2027-02-14', '2028-02-29', '2027-06-15', '2027-06-16']) {
        const { start, end } = periodRange(periodOf(date, startDay), startDay)
        expect(start <= date && date <= end, `${date} with start day ${startDay}`).toBe(true)
      }
    }
  })
})

test('monthly dates keep their day after a short month', () => {
  expect(addMonths('2027-01-31', 1, 31)).toBe('2027-02-28')
  expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31')
  expect(addMonths('2026-12-05', 1, 5)).toBe('2027-01-05')
})

test('impossible dates are rejected', () => {
  expect(isDate('2027-02-29')).toBe(false)
  expect(isDate('2028-02-29')).toBe(true)
  expect(isDate('2027-13-01')).toBe(false)
})

test('amounts are read the way people type them', () => {
  expect(parseAmount('129')).toBe(12900)
  expect(parseAmount('129,50')).toBe(12950)
  expect(parseAmount('1 200 kr')).toBe(120000)
  expect(parseAmount('19.9')).toBe(1990)
  expect(parseAmount(formatKr(1234550))).toBe(1234550)
  for (const bad of ['', '-5', 'abc', '1,2,3', '1,234']) expect(parseAmount(bad)).toBeNull()
})

test('Swedish bank holidays move a payday to the working day before', () => {
  expect([2026, 2027, 2028, 2038].map(easter)).toEqual(['2026-04-05', '2027-03-28', '2028-04-16', '2038-04-25'])
  expect(workingDayOnOrBefore('2027-01-25')).toBe('2027-01-25') // Monday
  expect(workingDayOnOrBefore('2027-04-25')).toBe('2027-04-23') // Sunday
  expect(workingDayOnOrBefore('2026-12-25')).toBe('2026-12-23') // Christmas
  expect(workingDayOnOrBefore('2027-06-25')).toBe('2027-06-24') // Midsummer's Eve
  expect(workingDayOnOrBefore('2027-03-29')).toBe('2027-03-25') // Easter Monday
  expect(workingDayOnOrBefore('2027-05-06')).toBe('2027-05-05') // Ascension Day
})
