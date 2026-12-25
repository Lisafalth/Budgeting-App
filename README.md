# Lisa

A budgeting app for the phone that also works on a computer. It shows what is left to spend until next payday, limits per category, recurring costs, and monthly statistics.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. To use it from a phone on the same wifi, open the "Network" address that the command prints. The first person to open it creates the account. After that, sign-up is closed unless `INVITE_CODE` is set.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app and restarts it when code changes |
| `npm test` | Runs the automatic tests |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm run build`, then `npm start` | Builds and runs the finished version on port 3000 |
| `npm run build:preview` | Builds a single page with sample data that needs no server |

## Settings

All optional, given as environment variables.

| Name | Default | Purpose |
| --- | --- | --- |
| `INVITE_CODE` | none | Lets people who know the code create an account |
| `DATABASE_PATH` | `data/lisa.db` | Where the budget is stored. Back this file up. |
| `PORT` | `3000` | Port of the server |
| `APP_TIME_ZONE` | `Europe/Stockholm` | Decides when a new day starts |

In production, the app must be served over https, because the sign-in cookie is only sent on secure connections.

## How it is put together

- `web/`: what you see. React, built with Vite.
- `api/`: the budget rules and the requests the screens make. Hono.
- `server/`: accounts, sign-in and the SQLite database.
- `shared/`: dates, money and data shapes used by both sides.
- `tests/`: automatic tests.
