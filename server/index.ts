import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createServerApp } from './app.ts'

const databasePath = process.env.DATABASE_PATH ?? 'data/budget.db'
const port = Number(process.env.PORT ?? 3000)
mkdirSync(dirname(databasePath), { recursive: true })

const app = createServerApp({
  databasePath,
  inviteCode: process.env.INVITE_CODE || undefined,
  // Turn off only to try a production build over plain http on your own network.
  secureCookies: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== '1',
  timeZone: process.env.APP_TIME_ZONE ?? 'Europe/Stockholm',
})
app.use('*', serveStatic({ root: './dist' }))
app.get('*', serveStatic({ path: './dist/index.html' }))

serve({ fetch: app.fetch, port }, () => console.log(`The budgeting app is running on http://localhost:${port}`))
