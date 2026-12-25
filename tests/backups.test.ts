import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { addDays } from '../shared/dates.ts'
import { backUp } from '../server/backups.ts'
import { openDatabase } from '../server/sqlite-store.ts'

test('keeps one readable copy per day for 14 days', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'budget-'))
  const db = openDatabase(':memory:')
  db.prepare("INSERT INTO users (id, email, name, password, created_at) VALUES ('u', 'e', 'n', 'p', 'now')").run()
  for (let i = 0; i < 16; i++) await backUp(db, folder, addDays('2027-01-01', i))
  await backUp(db, folder, '2027-01-16')
  const files = readdirSync(folder).filter((f) => f.endsWith('.db')).sort()
  expect(files).toHaveLength(14)
  expect(files[0]).toBe('budget-2027-01-03.db')
  expect(readdirSync(folder).some((f) => f.endsWith('.part'))).toBe(false)
  const copy = openDatabase(join(folder, files.at(-1)!))
  expect(copy.prepare('SELECT email FROM users').all()).toEqual([{ email: 'e' }])
  copy.close()
  rmSync(folder, { recursive: true })
})
