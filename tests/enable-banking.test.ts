import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { enableBanking, readKey } from '../server/enable-banking.ts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string

const calls: { method: string; path: string; query: Record<string, string | undefined>; auth: string; body: any }[] = []
let answer: (path: string, query: Record<string, string | undefined>) => [number, unknown] = () => [200, {}]
const app = new Hono()
app.all('*', async (c) => {
  const query = c.req.query()
  calls.push({ method: c.req.method, path: c.req.path, query, auth: c.req.header('authorization') ?? '', body: await c.req.json().catch(() => null) })
  const [status, body] = answer(c.req.path, query)
  return c.json(body as object, status as 200)
})
const server = serve({ fetch: app.fetch, port: 0 })
afterAll(() => { server.close() })
beforeEach(() => { calls.length = 0; vi.spyOn(console, 'error').mockImplementation(() => {}) })
const client = () => enableBanking({ appId: 'app-1', key: pem, redirectUrl: 'https://app.example/bank', api: `http://localhost:${(server.address() as AddressInfo).port}` })

const transaction = (extra: object) => ({
  entry_reference: 'r1', status: 'BOOK', credit_debit_indicator: 'DBIT', booking_date: '2027-01-11', transaction_date: '2027-01-10',
  transaction_amount: { currency: 'SEK', amount: '129.90' }, creditor: { name: 'ICA  Nära' }, ...extra,
})

test('the key can be pasted in any shape', () => {
  for (const shape of [pem, pem.replaceAll('\n', '\\n'), pem.replaceAll('\n', ' '), `"${pem.replaceAll('\n', '')}"`]) {
    expect(readKey(shape).equals(privateKey)).toBe(true)
  }
  expect(() => readKey('nonsense')).toThrow()
})

test('requests are signed the way Enable Banking asks', async () => {
  answer = () => [200, { aspsps: [{ name: 'Länsförsäkringar Bank', maximum_consent_validity: 7_776_000 }], url: 'https://bank.example/x' }]
  expect(await client().start('Länsförsäkringar Bank', 'state-1')).toBe('https://bank.example/x')
  const [head, body, signature] = calls[0].auth.replace('Bearer ', '').split('.')
  expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, signature, 'base64url')).toBe(true)
  expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-1' })
  expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toMatchObject({ iss: 'enablebanking.com', aud: 'api.enablebanking.com' })
  expect(calls[1].body).toMatchObject({ state: 'state-1', redirect_url: 'https://app.example/bank', psu_type: 'personal', aspsp: { country: 'SE' } })
  const days = (Date.parse(calls[1].body.access.valid_until) - Date.now()) / 86_400_000
  expect(days).toBeGreaterThan(89)
  expect(days).toBeLessThan(90)
})

test('reads every page, and only finished payments', async () => {
  answer = (_path, query) => [200, query.continuation_key
    ? { transactions: [transaction({ entry_reference: null, credit_debit_indicator: 'CRDT', creditor: null, debtor: null, remittance_information: ['Swish', 'Sam'], transaction_date: null, transaction_amount: { currency: 'SEK', amount: '1000' } })] }
    : { transactions: [transaction({}), transaction({ status: 'PDNG' })], continuation_key: 'more' }]
  expect(await client().payments('acc/1', '2027-01-01', true)).toEqual([
    { ref: 'r1', date: '2027-01-10', type: 'expense', amount: 12990, currency: 'SEK', text: 'ICA Nära' },
    { ref: null, date: '2027-01-11', type: 'income', amount: 100000, currency: 'SEK', text: 'Swish Sam' },
  ])
  expect(calls.map((c) => c.path)).toEqual(['/accounts/acc%2F1/transactions', '/accounts/acc%2F1/transactions'])
  expect(calls[1].query).toEqual({ date_from: '2027-01-01', strategy: 'longest', continuation_key: 'more' })
})

test('asks for less when the bank refuses old dates', async () => {
  answer = (_path, query) => query.date_from === '2020-01-01' ? [422, { error: 'WRONG_TRANSACTIONS_PERIOD' }] : [200, { transactions: [] }]
  expect(await client().payments('a', '2020-01-01', true)).toEqual([])
  expect(calls).toHaveLength(2)
})

test('problems are explained in plain words', async () => {
  const fails = async (status: number, error: string) => {
    answer = () => [status, { error }]
    return client().payments('a', '2027-01-01', false).then(() => null, (e) => e)
  }
  expect(await fails(401, 'EXPIRED_SESSION')).toMatchObject({ expired: true })
  expect(await fails(429, 'ASPSP_RATE_LIMIT_EXCEEDED')).toMatchObject({ expired: false, message: expect.stringMatching(/few updates a day/) })
  expect(await fails(401, 'UNAUTHORIZED_ACCESS')).toMatchObject({ expired: false, message: expect.stringMatching(/key/) })
  expect(await fails(500, 'ASPSP_ERROR')).toMatchObject({ message: expect.stringMatching(/could not be reached/) })
})

test('reads the accounts after an approval', async () => {
  answer = () => [200, {
    session_id: 's1', access: { valid_until: '2027-06-01T00:00:00Z' },
    accounts: [{ uid: 'u1', identification_hash: 'h1', currency: 'SEK', name: 'Test Person', product: 'Privatkonto', account_id: { iban: 'SE4550000000058398257466' } }, { uid: null, currency: 'SEK' }],
  }]
  expect(await client().finish('code')).toEqual({
    sessionId: 's1', validUntil: '2027-06-01T00:00:00Z', accounts: [{ id: 'h1', uid: 'u1', currency: 'SEK', ending: '7466', name: 'Privatkonto' }],
  })
})
