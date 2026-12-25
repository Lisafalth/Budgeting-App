import type Database from 'better-sqlite3'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const KEEP = 14
const HOUR = 3_600_000

/** Saves one copy of the whole database per day and keeps the newest ones. */
export async function backUp(db: Database.Database, folder: string, today: string) {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `budget-${today}.db`)
  if (existsSync(file)) return
  // Written under another name first, so a half-finished copy is never mistaken for a backup.
  const unfinished = `${file}.part`
  await db.backup(unfinished)
  renameSync(unfinished, file)
  const old = readdirSync(folder).filter((name) => /^budget-[\d-]+\.db$/.test(name)).sort().slice(0, -KEEP)
  for (const name of old) rmSync(join(folder, name))
}

/** Checks every hour, and right away, because a server that sleeps when idle may miss a fixed time. */
export function scheduleBackups(db: Database.Database, folder: string, today: () => string) {
  const run = () => backUp(db, folder, today()).catch((error) => console.error('Backup failed', error))
  run()
  return setInterval(run, HOUR).unref()
}
