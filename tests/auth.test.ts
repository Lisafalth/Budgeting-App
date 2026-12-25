import { expect, test } from 'vitest'
import { createServerApp } from '../server/app.ts'

function setup(inviteCode?: string) {
  const app = createServerApp({ databasePath: ':memory:', inviteCode, secureCookies: true, timeZone: 'Europe/Stockholm' })
  const post = (path: string, body: unknown, cookie = '') =>
    app.request(`/api/auth${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) })
  const me = (cookie: string) => app.request('/api/me', { headers: { cookie } })
  return { app, post, me }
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

test('password guessing is slowed down', async () => {
  const { post } = setup()
  await post('/signup', person('a@example.com'))
  const guess = () => post('/login', { email: 'a@example.com', password: 'wrong' })
  for (let i = 0; i < 10; i++) expect((await guess()).status).toBe(401)
  expect((await guess()).status).toBe(429)
})

test('requests that other websites could forge are refused', async () => {
  const { app, post } = setup()
  const cookie = cookieOf(await post('/signup', person('a@example.com')))
  const forged = await app.request('/api/transactions', { method: 'POST', headers: { 'Content-Type': 'text/plain', cookie }, body: '{}' })
  expect(forged.status).toBe(415)
})
