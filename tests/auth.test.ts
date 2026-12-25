import { scryptSync } from 'node:crypto'
import { expect, test } from 'vitest'
import { createServerApp } from '../server/app.ts'
import { setPassword } from '../server/auth.ts'
import { openDatabase } from '../server/sqlite-store.ts'

function setup(inviteCode?: string, openFirstSignup = true) {
  const db = openDatabase(':memory:')
  const app = createServerApp({ db, inviteCode, openFirstSignup, clientIpHeader: 'x-real-ip', secureCookies: true, timeZone: 'Europe/Stockholm' })
  const post = (path: string, body: unknown, cookie = '', ip = '1.1.1.1') =>
    app.request(`/api/auth${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, 'x-real-ip': ip }, body: JSON.stringify(body) })
  const me = (cookie: string) => app.request('/api/me', { headers: { cookie } })
  return { app, db, post, me }
}
const person = (email: string, invite = '') => ({ name: 'Test', email, password: 'correct horse battery', invite })
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]

test('sign up, sign out and sign in again', async () => {
  const { post, me } = setup()
  const signup = await post('/signup', person('a@example.com'))
  expect(signup.status).toBe(201)
  expect(signup.headers.get('set-cookie')).toMatch(/HttpOnly.*Secure|Secure.*HttpOnly/)
  const cookie = cookieOf(signup)
  expect((await me(cookie)).status).toBe(200)
  await post('/logout', {}, cookie)
  expect((await me(cookie)).status).toBe(401)
  const login = await post('/login', { email: 'A@example.com', password: 'correct horse battery' })
  expect((await me(cookieOf(login))).status).toBe(200)
})

test('an account from the first drafts can still sign in, and its password is stored the stronger way', async () => {
  const { db, post } = setup()
  await post('/signup', person('a@example.com'))
  const salt = Buffer.alloc(16, 7)
  db.prepare('UPDATE users SET password = ?').run(`${salt.toString('hex')}:${scryptSync('correct horse battery', salt, 64).toString('hex')}`)
  expect((await post('/login', { email: 'a@example.com', password: 'wrong password' })).status).toBe(401)
  expect((await post('/login', { email: 'a@example.com', password: 'correct horse battery' })).status).toBe(200)
  expect(db.prepare('SELECT password FROM users').pluck().get()).toMatch(/^scrypt\$32768\$/)
  expect((await post('/login', { email: 'a@example.com', password: 'correct horse battery' })).status).toBe(200)
})

test('after the first account, strangers cannot sign up', async () => {
  const closed = setup()
  await closed.post('/signup', person('a@example.com'))
  expect((await closed.post('/signup', person('b@example.com'))).status).toBe(403)

  const invited = setup('welcome-friend')
  expect((await invited.post('/signup', person('a@example.com'))).status).toBe(403)
  expect((await invited.post('/signup', person('a@example.com', 'welcome-friend'))).status).toBe(201)
  expect((await invited.post('/signup', person('b@example.com', 'welcome-friend'))).status).toBe(201)
})

test('two people signing up at once cannot both become the first account', async () => {
  const { post } = setup()
  const results = await Promise.all([post('/signup', person('a@example.com')), post('/signup', person('b@example.com'))])
  expect(results.map((r) => r.status).sort()).toEqual([201, 403])
})

test('a server on the internet lets nobody in without an invite code', async () => {
  const { post } = setup(undefined, false)
  expect((await post('/signup', person('a@example.com'))).status).toBe(403)
})

test('password guessing is slowed down for the guesser only', async () => {
  const { post } = setup()
  await post('/signup', person('a@example.com'))
  const guess = () => post('/login', { email: 'a@example.com', password: 'wrong' })
  for (let i = 0; i < 10; i++) expect((await guess()).status).toBe(401)
  expect((await guess()).status).toBe(429)
  const owner = await post('/login', { email: 'a@example.com', password: 'correct horse battery' }, '', '2.2.2.2')
  expect(owner.status).toBe(200)
})

test('requests that other websites could forge are refused', async () => {
  const { app, post } = setup()
  const cookie = cookieOf(await post('/signup', person('a@example.com')))
  const forged = await app.request('/api/transactions', { method: 'POST', headers: { 'Content-Type': 'text/plain', cookie }, body: '{}' })
  expect(forged.status).toBe(415)
})

test('a recovery code sets a new password once and signs out other devices', async () => {
  const { post, me } = setup()
  const signup = await post('/signup', person('a@example.com'))
  const { recoveryCode } = await signup.json() as { recoveryCode: string }
  expect(recoveryCode).toMatch(/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/)
  const reset = (code: string) => post('/reset', { email: 'a@example.com', code, password: 'a brand new password' })
  expect((await reset('AAAAA-AAAAA-AAAAA-AAAAA')).status).toBe(401)
  const done = await reset(recoveryCode.toLowerCase().replaceAll('-', ' '))
  expect(done.status).toBe(200)
  expect((await me(cookieOf(signup))).status).toBe(401)
  expect((await me(cookieOf(done))).status).toBe(200)
  expect((await reset(recoveryCode)).status).toBe(401)
  expect((await post('/login', { email: 'a@example.com', password: 'correct horse battery' })).status).toBe(401)
  expect((await post('/login', { email: 'a@example.com', password: 'a brand new password' })).status).toBe(200)
})

test('changing the password or recovery code needs the current password', async () => {
  const { post, me } = setup()
  const cookie = cookieOf(await post('/signup', person('a@example.com')))
  expect((await post('/password', { current: 'wrong', password: 'a brand new password' }, cookie)).status).toBe(400)
  expect((await post('/recovery-code', { current: 'wrong' }, cookie)).status).toBe(400)
  expect((await post('/recovery-code', { current: 'correct horse battery' })).status).toBe(401)
  const changed = await post('/password', { current: 'correct horse battery', password: 'a brand new password' }, cookie)
  expect(changed.status).toBe(200)
  expect((await me(cookie)).status).toBe(401)
  expect((await me(cookieOf(changed))).status).toBe(200)
})

test('the owner of the server can set a password', async () => {
  const { db, post } = setup()
  await post('/signup', person('a@example.com'))
  expect(await setPassword(db, 'nobody@example.com', 'temporary pass')).toBe(false)
  expect(await setPassword(db, 'A@example.com', 'temporary pass')).toBe(true)
  expect((await post('/login', { email: 'a@example.com', password: 'temporary pass' })).status).toBe(200)
})
