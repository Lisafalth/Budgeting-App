import type Database from 'better-sqlite3'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

const COOKIE = 'budget_session'
const SESSION_DAYS = 60
const MAX_TRIES = 10
const TRY_WINDOW_MS = 15 * 60_000

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`
}

async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await derive(password, salt, 64), hash)
}

interface AuthOptions {
  db: Database.Database
  /** When set, creating an account needs this code. */
  inviteCode?: string
  secureCookies: boolean
}

export function createAuth({ db, inviteCode, secureCookies }: AuthOptions) {
  const app = new Hono().basePath('/api/auth')
  const tries = new Map<string, { count: number; until: number }>()

  /** Slows down password guessing against one account. */
  function tooManyTries(key: string) {
    const now = Date.now()
    for (const [k, t] of tries) if (t.until < now) tries.delete(k)
    const entry = tries.get(key) ?? { count: 0, until: now + TRY_WINDOW_MS }
    entry.count++
    tries.set(key, entry)
    return entry.count > MAX_TRIES
  }

  const userCount = () => (db.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n
  /** The first person can always sign up. After that, only people with the invite code. */
  const inviteNeeded = () => Boolean(inviteCode) || userCount() > 0

  function startSession(c: Context, userId: string) {
    const token = randomBytes(32).toString('base64url')
    const maxAge = SESSION_DAYS * 86_400
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), userId, Date.now() + maxAge * 1000)
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: secureCookies, path: '/', maxAge })
  }

  app.onError((error, c) => {
    if (error instanceof z.ZodError) return c.json({ error: error.issues[0].message }, 400)
    if (error instanceof SyntaxError) return c.json({ error: 'That request could not be read' }, 400)
    console.error(error)
    return c.json({ error: 'Something went wrong. Try again.' }, 500)
  })

  app.get('/status', (c) => c.json({ firstUser: userCount() === 0, inviteNeeded: inviteNeeded() }))

  app.post('/signup', async (c) => {
    const input = z.object({
      name: z.string().trim().min(1, 'Enter your name').max(40),
      email: z.email('Enter a valid email').max(200).transform((e) => e.toLowerCase()),
      password: z.string().min(10, 'Use at least 10 characters for the password').max(200),
      invite: z.string().max(200).default(''),
    }).parse(await c.req.json())
    if (inviteNeeded()) {
      if (tooManyTries('signup')) return c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429)
      if (!inviteCode || input.invite !== inviteCode) return c.json({ error: 'That invite code is not right' }, 403)
    }
    const id = crypto.randomUUID()
    const password = await hashPassword(input.password)
    // Checked again after the slow hashing step, so two first sign-ups cannot both get in.
    if (inviteNeeded() && !inviteCode) return c.json({ error: 'That invite code is not right' }, 403)
    const added = db.prepare(`
      INSERT INTO users (id, email, name, password, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
    `).run(id, input.email, input.name, password, new Date().toISOString())
    if (added.changes === 0) return c.json({ error: 'That email already has an account' }, 409)
    startSession(c, id)
    return c.json({ ok: true }, 201)
  })

  app.post('/login', async (c) => {
    const input = z.object({
      email: z.string().max(200).transform((e) => e.trim().toLowerCase()),
      password: z.string().max(200),
    }).parse(await c.req.json())
    if (tooManyTries(input.email)) return c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429)
    const user = db.prepare('SELECT id, password FROM users WHERE email = ?').get(input.email) as { id: string; password: string } | undefined
    if (!user || !(await checkPassword(input.password, user.password))) {
      return c.json({ error: 'Wrong email or password' }, 401)
    }
    tries.delete(input.email)
    startSession(c, user.id)
    return c.json({ ok: true })
  })

  app.post('/logout', (c) => {
    const token = getCookie(c, COOKIE)
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
    deleteCookie(c, COOKIE, { path: '/', secure: secureCookies })
    return c.json({ ok: true })
  })

  function currentUser(request: Request) {
    const token = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1]
    if (!token) return null
    return (db.prepare(`
      SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(hashToken(token), Date.now()) as { id: string; name: string } | undefined) ?? null
  }

  return { app, currentUser }
}
