import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { todayIn } from '../shared/dates.ts'
import { createServerApp } from './app.ts'
import { scheduleBackups } from './backups.ts'
import { bankOptions, clientIpHeader, databasePath, inviteCode, port, production, secureCookies, timeZone } from './config.ts'
import { enableBanking } from './enable-banking.ts'
import { openDatabase } from './sqlite-store.ts'

mkdirSync(dirname(databasePath), { recursive: true })
const db = openDatabase(databasePath)

function connectBank() {
  if (!bankOptions) return undefined
  try {
    return enableBanking(bankOptions)
  } catch {
    // A key that was pasted wrong must not take the whole budget offline.
    console.error('The bank connection is off: ENABLE_BANKING_KEY is not a private key. Paste the whole .pem file, including the BEGIN and END lines.')
    return undefined
  }
}

const app = createServerApp({ db, inviteCode, openFirstSignup: !production, secureCookies, clientIpHeader, timeZone, bank: connectBank() })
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
