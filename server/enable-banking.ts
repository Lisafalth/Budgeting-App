import { createPrivateKey, createSign, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { BankError, type BankClient, type BankPayment } from '../api/bank.ts'
import { addDays, isDate, todayIn } from '../shared/dates.ts'

const API = 'https://api.enablebanking.com'
const COUNTRY = 'SE'
const LONGEST_APPROVAL_DAYS = 180

export interface EnableBankingOptions {
  appId: string
  /** The private key file from Enable Banking, as text. */
  key: string
  /** Where the bank sends the person back. Must be registered with Enable Banking. */
  redirectUrl: string
  /** Only for trying the app against a pretend bank. */
  api?: string
}

/** Accepts the key however it was pasted: with line breaks, with "\n" written out, or on one line. */
export function readKey(text: string): KeyObject {
  const label = /-----BEGIN ([A-Z ]+)-----/.exec(text)?.[1] ?? 'PRIVATE KEY'
  const body = text.replace(/-----[A-Z ]+-----/g, '').replace(/\\n|["'\s]/g, '')
  return createPrivateKey(`-----BEGIN ${label}-----\n${body.match(/.{1,64}/g)?.join('\n')}\n-----END ${label}-----\n`)
}

const text = z.string().nullish()
const party = z.object({ name: text }).nullish()
const sessionShape = z.object({
  session_id: z.string(),
  access: z.object({ valid_until: z.string() }),
  accounts: z.array(z.object({
    uid: text, identification_hash: text, name: text, details: text, product: text, currency: z.string(),
    account_id: z.object({ iban: text, other: z.object({ identification: text }).nullish() }).nullish(),
  })),
})
const transactionShape = z.object({
  entry_reference: text,
  transaction_amount: z.object({ currency: z.string(), amount: z.string() }),
  credit_debit_indicator: z.enum(['CRDT', 'DBIT']),
  status: z.string(),
  booking_date: text, value_date: text, transaction_date: text,
  creditor: party, debtor: party,
  remittance_information: z.array(z.string()).nullish(),
})

function toPayment(t: z.infer<typeof transactionShape>): BankPayment | null {
  const date = [t.transaction_date, t.booking_date, t.value_date].map((d) => d?.slice(0, 10)).find((d) => d && isDate(d))
  const amount = Math.round(Math.abs(Number(t.transaction_amount.amount)) * 100)
  if (t.status !== 'BOOK' || !date || !Number.isSafeInteger(amount)) return null
  const out = t.credit_debit_indicator === 'DBIT'
  const name = (out ? t.creditor : t.debtor)?.name || t.remittance_information?.join(' ')
  return {
    ref: t.entry_reference?.slice(0, 200) || null,
    date, amount, type: out ? 'expense' : 'income',
    currency: t.transaction_amount.currency,
    text: (name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || (out ? 'Payment' : 'Money in'),
  }
}

const EXPIRED = ['EXPIRED_SESSION', 'CLOSED_SESSION', 'REVOKED_SESSION', 'SESSION_DOES_NOT_EXIST', 'WRONG_SESSION_STATUS']

/** Reads accounts and payments through enablebanking.com. It never starts a payment. */
export function enableBanking({ appId, key, redirectUrl, api = API }: EnableBankingOptions): BankClient {
  const privateKey = readKey(key)

  function token() {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const iat = Math.floor(Date.now() / 1000)
    const content = `${part({ typ: 'JWT', alg: 'RS256', kid: appId })}.${part({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 600 })}`
    return `${content}.${createSign('RSA-SHA256').update(content).sign(privateKey, 'base64url')}`
  }

  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response
    try {
      response = await fetch(api + path, {
        method, signal: AbortSignal.timeout(40_000),
        headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new BankError('The bank service did not answer. Try again later.')
    }
    const data = await response.json().catch(() => ({})) as { error?: string }
    if (response.ok) return data
    // Only the code is logged: the rest of an answer can hold private details.
    console.error(`Bank service: ${method} ${path.split(/[/?]/)[1]} answered ${response.status} ${data.error ?? ''}`)
    if (EXPIRED.includes(data.error ?? '')) throw new BankError('Your approval has ended. Connect the bank again.', true)
    if (response.status === 429) throw new BankError('The bank allows only a few updates a day. Try again in some hours.')
    if (data.error === 'REDIRECT_URI_NOT_ALLOWED') throw new BankError(`Add ${redirectUrl} as a redirect URL at Enable Banking first.`)
    if (response.status === 401 || response.status === 403) throw new BankError("The bank service did not accept this app's key.")
    throw new ServiceError(data.error ?? '')
  }

  async function banks() {
    const shape = z.object({ aspsps: z.array(z.object({ name: z.string(), maximum_consent_validity: z.number().nullish() })) })
    return shape.parse(await call('GET', `/aspsps?country=${COUNTRY}&psu_type=personal`)).aspsps
  }

  async function payments(uid: string, from: string, first: boolean) {
    const shape = z.object({ transactions: z.array(transactionShape), continuation_key: text })
    const found: BankPayment[] = []
    let next: string | null | undefined
    for (let page = 0; page < 100; page++) {
      const query = new URLSearchParams({ date_from: from, ...(first ? { strategy: 'longest' } : {}), ...(next ? { continuation_key: next } : {}) })
      const data = shape.parse(await call('GET', `/accounts/${encodeURIComponent(uid)}/transactions?${query}`))
      found.push(...data.transactions.map(toPayment).filter((p) => p !== null))
      next = data.continuation_key
      if (!next) return found
    }
    throw new BankError('The bank sent more payments than the app can read at once. Pick a later start date.')
  }

  return {
    async listBanks() {
      return (await banks()).map((b) => b.name)
    },
    async start(bank, state) {
      const chosen = (await banks()).find((b) => b.name === bank)
      if (!chosen) throw new BankError('That bank is not available')
      const longest = LONGEST_APPROVAL_DAYS * 86_400
      const seconds = Math.min(longest, chosen.maximum_consent_validity || longest)
      const answer = await call('POST', '/auth', {
        access: { valid_until: new Date(Date.now() + (seconds - 60) * 1000).toISOString(), balances: false, transactions: true },
        aspsp: { name: bank, country: COUNTRY }, psu_type: 'personal', state, redirect_url: redirectUrl, language: 'en',
      })
      return z.object({ url: z.url({ protocol: /^https?$/ }) }).parse(answer).url
    },
    async finish(code) {
      const session = sessionShape.parse(await call('POST', '/sessions', { code }))
      return {
        sessionId: session.session_id,
        validUntil: session.access.valid_until,
        accounts: session.accounts.flatMap((a) => {
          if (!a.uid) return []
          const number = a.account_id?.iban ?? a.account_id?.other?.identification ?? ''
          return [{
            id: a.identification_hash ?? a.uid, uid: a.uid, currency: a.currency, ending: number.slice(-4),
            name: (a.details || a.product || a.name || 'Account').slice(0, 60),
          }]
        }),
      }
    },
    async payments(uid, from, first) {
      try {
        return await payments(uid, from, first)
      } catch (error) {
        // Some banks refuse dates further back than 90 days.
        const recent = addDays(todayIn('Europe/Stockholm'), -88)
        if (!(error instanceof ServiceError) || !error.code.startsWith('WRONG_') || from >= recent) throw error
        return payments(uid, recent, false)
      }
    },
    async close(sessionId) {
      await call('DELETE', `/sessions/${encodeURIComponent(sessionId)}`)
    },
  }
}

class ServiceError extends BankError {
  code: string
  constructor(code: string) {
    super('Your bank could not be reached right now. Try again later.')
    this.code = code
  }
}
