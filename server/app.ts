import type Database from 'better-sqlite3'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { secureHeaders } from 'hono/secure-headers'
import { createApi } from '../api/app.ts'
import type { BankClient } from '../api/bank.ts'
import { todayIn } from '../shared/dates.ts'
import { createAuth } from './auth.ts'
import { SqliteStore } from './sqlite-store.ts'

export interface ServerOptions {
  db: Database.Database
  inviteCode?: string
  openFirstSignup: boolean
  secureCookies: boolean
  clientIpHeader?: string
  timeZone: string
  bank?: BankClient
}

export function createServerApp({ db, timeZone, bank, ...authOptions }: ServerOptions) {
  const auth = createAuth({ db, ...authOptions })
  const api = createApi({ store: new SqliteStore(db), today: () => todayIn(timeZone), currentUser: auth.currentUser, bank })

  const app = new Hono()
  app.use(secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
    },
  }))
  app.get('/healthz', (c) => c.text('ok'))
  // Only a restored backup is large.
  app.use('/api/restore', bodyLimit({ maxSize: 20 * 1024 * 1024, onError: (c) => c.json({ error: 'That file is too large' }, 413) }))
  app.use('/api/*', async (c, next) => c.req.path === '/api/restore' ? next() : bodyLimit({ maxSize: 64 * 1024 })(c, next))
  app.use('/api/*', async (c, next) => {
    // Changes must be sent as JSON, which other websites cannot do on your behalf.
    const changes = !['GET', 'HEAD', 'DELETE'].includes(c.req.method)
    if (changes && !c.req.header('content-type')?.startsWith('application/json')) {
      return c.json({ error: 'Send JSON' }, 415)
    }
    await next()
    c.header('Cache-Control', 'no-store')
  })
  app.route('/', auth.app)
  app.route('/', api)
  return app
}
