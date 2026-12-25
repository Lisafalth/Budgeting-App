import type { Ore } from './types.ts'

export const MAX_AMOUNT: Ore = 10_000_000_000

/** Reads what a person types, such as "129", "129,50", "1 200" or "1 200 kr". Null if it is not an amount. */
export function parseAmount(text: string): Ore | null {
  const clean = text.replace(/kr/i, '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(clean)) return null
  const ore = Math.round(Number(clean) * 100)
  return ore <= MAX_AMOUNT ? ore : null
}

const whole = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 })
const exact = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "1 200 kr", with öre shown only when there are any. */
export function formatKr(ore: Ore): string {
  return `${(ore % 100 === 0 ? whole : exact).format(ore / 100)} kr`
}

/** Rounded to whole kronor, for headline figures and charts. */
export function formatRound(ore: Ore): string {
  return `${whole.format(Math.round(ore / 100) || 0)} kr`
}

/** The form an amount takes inside an input field. */
export function amountInput(ore: Ore): string {
  return ore % 100 === 0 ? String(ore / 100) : (ore / 100).toFixed(2).replace('.', ',')
}
