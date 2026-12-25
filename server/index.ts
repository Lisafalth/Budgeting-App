import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { todayIn } from '../shared/dates.ts'
import { createServerApp } from './app.ts'
import { scheduleBackups } from './backups.ts'
import { clientIpHeader, databasePath, inviteCode, port, production, secureCookies, timeZone } from './config.ts'
import { openDatabase } from './sqlite-store.ts'

mkdirSync(dirname(databasePath), { recursive: true })
const db = openDatabase(databasePath)
const app = createServerApp({ db, inviteCode, openFirstSignup: !production, secureCookies, clientIpHeader, timeZone })
app.use('*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

scheduleBackups(db, join(dirname(databasePath), 'backups'), () => todayIn(timeZone))
const server = serve({ fetch: app.fetch, port }, () => console.log(`The budgeting app is running on http://localhost:${port}`))

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => {
      db.close()
      process.exit(0)
    })
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
