import type Database from 'better-sqlite3'
import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

const COOKIE = 'budget_session'
const SESSION_DAYS = 60
const MAX_TRIES = 10
const TRY_WINDOW_MS = 15 * 60_000

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

// Cost settings recommended by OWASP that fit a small server: 32 MB per guess.
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 2 ** 20 }
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: ScryptOptions) => Promise<Buffer>

let queue: Promise<unknown> = Promise.resolve()
/** One password at a time, so a burst of guesses cannot use up the server's memory. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work)
  queue = result.catch(() => {})
  return result
}

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const hash = await inTurn(() => derive(password, salt, 64, COST))
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('hex'), hash.toString('hex')].join('$')
}

const isOldFormat = (stored: string) => !stored.startsWith('scrypt$')

async function checkPassword(password: string, stored: string) {
  // The first drafts stored `salt:hash`, made with Node's default cost.
  const [, N, r, p, salt, hash] = (isOldFormat(stored) ? `scrypt$16384$8$1$${stored.replace(':', '$')}` : stored).split('$')
  const cost = { N: Number(N), r: Number(r), p: Number(p), maxmem: COST.maxmem }
  const actual = await inTurn(() => derive(password, Buffer.from(salt, 'hex'), 64, cost))
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'))
}
/** Checked when the email is unknown, so the answer takes equally long either way. */
const nobody = hashPassword(randomBytes(16).toString('hex'))

// Letters and digits that are hard to mix up when written down.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'
function newRecoveryCode() {
  const letters = Array.from({ length: 20 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
  return letters.match(/.{5}/g)!.join('-')
}
const hashCode = (code: string) => hashToken(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))

/** For the owner of the server, when both the password and the recovery code are lost. */
export async function setPassword(db: Database.Database, email: string, password: string) {
  const changed = db.prepare('UPDATE users SET password = ? WHERE email = ?').run(await hashPassword(password), email.toLowerCase())
  if (changed.changes === 0) return false
  db.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)').run(email.toLowerCase())
  return true
}

interface AuthOptions {
  db: Database.Database
  /** When set, creating an account needs this code. */
  inviteCode?: string
  /** Lets the very first person in without an invite code. Only for use on your own computer. */
  openFirstSignup: boolean
  secureCookies: boolean
  /** Header in which the hosting service puts the visitor's address. */
  clientIpHeader?: string
}

export function createAuth({ db, inviteCode, openFirstSignup, secureCookies, clientIpHeader }: AuthOptions) {
  const app = new Hono().basePath('/api/auth')
  const tries = new Map<string, { count: number; until: number }>()

  /**
   * Slows down guessing. Tries are counted per visitor, so someone else's wrong
   * guesses never lock you out of your own account.
   */
  function tooManyTries(c: Context, email: string) {
    const now = Date.now()
    for (const [k, t] of tries) if (t.until < now) tries.delete(k)
    const visitor = visitorOf(c)
    const add = (key: string, max: number) => {
      const entry = tries.get(key) ?? { count: 0, until: now + TRY_WINDOW_MS }
      entry.count++
      tries.set(key, entry)
      return entry.count > max
    }
    const forAccount = add(`${visitor} ${email}`, MAX_TRIES)
    const forVisitor = add(visitor, MAX_TRIES * 4)
    return forAccount || forVisitor
  }
  const forgetTries = (c: Context, email: string) => tries.delete(`${visitorOf(c)} ${email}`)

  function visitorOf(c: Context): string {
    if (clientIpHeader) return c.req.header(clientIpHeader) ?? 'unknown'
    try {
      return getConnInfo(c).remote.address ?? 'unknown'
    } catch {
      return 'unknown'
    }
  }

  const userCount = () => (db.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n
  const inviteNeeded = () => Boolean(inviteCode) || !openFirstSignup || userCount() > 0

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

  const newPassword = z.string().min(10, 'Use at least 10 characters for the password').max(200)

  function replaceRecoveryCode(userId: string) {
    const code = newRecoveryCode()
    db.prepare('UPDATE users SET recovery = ? WHERE id = ?').run(hashCode(code), userId)
    return code
  }

  /** Changes the password and signs out every device. */
  function savePassword(userId: string, hash: string) {
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, userId)
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
  }

  app.get('/status', (c) => c.json({ firstUser: userCount() === 0, inviteNeeded: inviteNeeded() }))

  app.post('/signup', async (c) => {
    const input = z.object({
      name: z.string().trim().min(1, 'Enter your name').max(40),
      email: z.email('Enter a valid email').max(200).transform((e) => e.toLowerCase()),
      password: newPassword,
      invite: z.string().max(200).default(''),
    }).parse(await c.req.json())
    if (inviteNeeded()) {
      if (tooManyTries(c, 'signup')) return c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429)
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
    return c.json({ recoveryCode: replaceRecoveryCode(id) }, 201)
  })

  app.post('/login', async (c) => {
    const input = z.object({
      email: z.string().max(200).transform((e) => e.trim().toLowerCase()),
      password: z.string().max(200),
    }).parse(await c.req.json())
    if (tooManyTries(c, input.email)) return c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429)
    const user = db.prepare('SELECT id, password FROM users WHERE email = ?').get(input.email) as { id: string; password: string } | undefined
    if (!(await checkPassword(input.password, user?.password ?? (await nobody))) || !user) {
      return c.json({ error: 'Wrong email or password' }, 401)
    }
    if (isOldFormat(user.password)) {
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(input.password), user.id)
    }
    forgetTries(c, input.email)
    startSession(c, user.id)
    return c.json({ ok: true })
  })

  app.post('/reset', async (c) => {
    const input = z.object({
      email: z.string().max(200).transform((e) => e.trim().toLowerCase()),
      code: z.string().max(60),
      password: newPassword,
    }).parse(await c.req.json())
    if (tooManyTries(c, input.email)) return c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429)
    const find = () => db.prepare('SELECT id FROM users WHERE email = ? AND recovery = ?').get(input.email, hashCode(input.code)) as { id: string } | undefined
    if (!find()) return c.json({ error: 'That email and recovery code do not match' }, 401)
    const hash = await hashPassword(input.password)
    // Looked up again after the slow step, so one code cannot be used twice.
    const user = find()
    if (!user) return c.json({ error: 'That email and recovery code do not match' }, 401)
    savePassword(user.id, hash)
    const recoveryCode = replaceRecoveryCode(user.id)
    forgetTries(c, input.email)
    startSession(c, user.id)
    return c.json({ recoveryCode })
  })

  /** For someone who is signed in. Both changes ask for the current password first. */
  async function confirmed(c: Context, password: string) {
    const user = currentUser(c.req.raw)
    if (!user) return { problem: c.json({ error: 'Please sign in' }, 401) }
    if (tooManyTries(c, user.id)) return { problem: c.json({ error: 'Too many tries. Wait 15 minutes.' }, 429) }
    const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id) as { password: string }
    if (!(await checkPassword(password, row.password))) return { problem: c.json({ error: 'Your current password is not right' }, 400) }
    forgetTries(c, user.id)
    return { user }
  }

  app.post('/password', async (c) => {
    const input = z.object({ current: z.string().max(200), password: newPassword }).parse(await c.req.json())
    const { user, problem } = await confirmed(c, input.current)
    if (!user) return problem
    savePassword(user.id, await hashPassword(input.password))
    startSession(c, user.id)
    return c.json({ ok: true })
  })

  app.post('/recovery-code', async (c) => {
    const { user, problem } = await confirmed(c, z.object({ current: z.string().max(200) }).parse(await c.req.json()).current)
    return user ? c.json({ recoveryCode: replaceRecoveryCode(user.id) }) : problem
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
