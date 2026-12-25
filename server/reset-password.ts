import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { setPassword } from './auth.ts'
import { databasePath } from './config.ts'
import { openDatabase } from './sqlite-store.ts'

const email = process.argv[2]
if (!email || !existsSync(databasePath)) {
  console.error(email ? `No database at ${databasePath}` : 'Usage: npm run reset-password -- you@example.com')
  process.exit(1)
}
const password = randomBytes(9).toString('base64url')
const found = await setPassword(openDatabase(databasePath), email, password)
console.log(found ? `Temporary password: ${password}\nSign in and change it under Preferences.` : 'No account has that email')
