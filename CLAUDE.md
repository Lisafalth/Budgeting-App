# Lisa: notes for Claude

Personal budgeting app. Used mostly on a phone, by one person now and maybe friends later. See README.md for commands and layout.

## Rules that are easy to break

- Money is whole öre in integers. Convert only at the edges, with `shared/money.ts`.
- Dates are `YYYY-MM-DD` strings. Use `shared/dates.ts`, never `new Date()` arithmetic or `toISOString()` for "today".
- A budget month starts on the user's chosen day and is named after the month it mostly covers. Never assume calendar months.
- Every `Store` method takes the user's id. Check that any id from a request belongs to that user.
- `api/` must run in a browser too, because the preview does that. Keep Node-only code in `server/`.
- The two stores (`api/memory-store.ts`, `server/sqlite-store.ts`) must behave the same. `tests/api.test.ts` runs against both.
- Things a person can cancel are recurring items with `subscription: true`. Rent and savings transfers are not.
- Change the database only by adding a new entry to `MIGRATIONS`.
- Server code runs directly in Node, so imports need `.ts` endings and only erasable TypeScript syntax works.

## Look

Leaf green, pink and white, with caladium leaves. Anton only for page titles and headline figures; everything else in Schibsted Grotesk. No yellow.

## Before saying it is done

Run `npm run typecheck` and `npm test`, and look at the change at 390px wide in light and dark.

## Later

Imported bank transactions: use `source: 'import'` and `externalId`, which the database already keeps unique per user.
