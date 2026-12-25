import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { createApi } from '../api/app.ts'
import { todayIn } from '../shared/dates.ts'
import { createAuth } from './auth.ts'
import { openDatabase, SqliteStore } from './sqlite-store.ts'

export interface ServerOptions {
  databasePath: string
  inviteCode?: string
  secureCookies: boolean
  timeZone: string
}

export function createServerApp({ databasePath, inviteCode, secureCookies, timeZone }: ServerOptions) {
  const db = openDatabase(databasePath)
  const auth = createAuth({ db, inviteCode, secureCookies })
  const api = createApi({ store: new SqliteStore(db), today: () => todayIn(timeZone), currentUser: auth.currentUser })

  const app = new Hono()
  app.use(secureHeaders())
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
