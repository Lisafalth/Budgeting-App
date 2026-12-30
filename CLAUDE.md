# Budgeting app: notes for Claude

Personal budgeting app. Used mostly on a phone, by one person now and maybe friends later. See README.md for commands and layout.

## Rules that are easy to break

- Money is whole öre in integers. Convert only at the edges, with `shared/money.ts`.
- Dates are `YYYY-MM-DD` strings. Use `shared/dates.ts`, never `new Date()` arithmetic or `toISOString()` for "today".
- A budget month starts on the user's chosen day and is named after the month it mostly covers. Never assume calendar months.
- Every `Store` method takes the user's id. Check that any id from a request belongs to that user.
- `api/` must run in a browser too, because the preview does that. Keep Node-only code in `server/`.
- The two stores (`api/memory-store.ts`, `server/sqlite-store.ts`) must behave the same. `tests/api.test.ts` runs against both.
- Things a person can cancel are recurring items with `subscription: true`. Rent and savings transfers are not.
- A budget month is decided by `countsOn ?? date`, because a salary can arrive before the day it is due.
- Categories with `saving: true` count as saved, never as spent.
- A new field on stored data must also go into `api/backup.ts`, or restoring a backup loses it. Older backup files must still restore.
- Payments from the bank are `BankRow`s. They change nothing until the person accepts them, and are kept afterwards so the same payment is never offered twice.
- The bank's session and account keys (`sessionId`, `uid`) stay on the server: never in an API answer, a backup or a log.
- Change the database only by adding a new entry to `MIGRATIONS`.
- Server code runs directly in Node, so imports need `.ts` endings and only erasable TypeScript syntax works.

## Look

White rounded cards on a soft blush background, a floating menu, warm pink (never purple-tinted) for main buttons. No yellow, no emojis, no plant drawings, no "Lisa" as a name in the app. Each category has its own bright colour from `CATEGORY_COLORS`, used for its icon, bars and slice of the spending circle everywhere. Playfair Display only for page titles and the month name; everything else, figures included, in Schibsted Grotesk.

## Before saying it is done

Run `npm run typecheck` and `npm test`, and look at the change at 390px wide in light and dark.

## Later

Import of statement files: turn each line into a `BankPayment` and send it through `newPayments`, so files and the bank connection share one review list.
