# Budgeting app

For the phone, and works on a computer too. It shows what is left to spend until next payday, limits per category, recurring costs, and monthly statistics.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. To use it from a phone on the same wifi, open the "Network" address that the command prints. On your own computer, the first person to open it creates the account. After that, sign-up needs `INVITE_CODE`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app and restarts it when code changes |
| `npm test` | Runs the automatic tests |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm run build`, then `npm start` | Builds and runs the finished version on port 3000 |
| `npm run reset-password -- you@example.com` | Sets a temporary password, if both the password and the recovery code are lost |
| `npm run build:preview` | Builds a single page with sample data that needs no server |

## Settings

All optional, given as environment variables.

| Name | Default | Purpose |
| --- | --- | --- |
| `INVITE_CODE` | none | The code people need to create an account. On the internet, nobody can sign up without it, you included |
| `DATABASE_PATH` | `data/budget.db` | Where the budget is stored |
| `PORT` | `3000` | Port of the server |
| `APP_TIME_ZONE` | `Europe/Stockholm` | Decides when a new day starts |

## Put it online with Railway

The settings are in `railway.json`. In Railway:

1. Create a project from this GitHub repository.
2. Add a volume to the service, with the mount path `/data`. The app refuses to start without one, because every update would erase the budget.
3. Under Variables, add `INVITE_CODE` with a secret word or phrase of your own.
4. Under Settings, choose the Amsterdam region and generate a domain.
5. Open the domain, create your account with the invite code, and save the recovery code.

## Connect a bank

The app can fetch payments through [Enable Banking](https://enablebanking.com). It reads accounts and payments, and never moves money. Their free restricted mode covers only bank accounts that you link in their control panel yourself.

1. Sign in at enablebanking.com, open API applications, and add a **production** application. Let the browser create the private key, which downloads a `.pem` file. Keep that file private.
2. As the redirect URL, enter your app's address followed by `/bank`. For privacy and terms, enter the address followed by `/privacy.html` and `/terms.html`.
3. Choose "Activate by linking accounts" and link your own accounts.
4. On the server, set `ENABLE_BANKING_APP_ID` to the application ID and `ENABLE_BANKING_KEY` to the whole contents of the `.pem` file.
5. In the app, open Preferences and choose Connect bank.

Payments are fetched when the app is opened, at most every six hours, because banks allow only about four fetches a day. They wait in a review list and count once they are accepted. The approval lasts up to 180 days.

On Railway the app knows its own address. Elsewhere, set `APP_URL`.

## Backups

The server saves a copy of the whole database once a day in `backups/`, next to the database, and keeps 14. To go back to one, stop the server and delete `budget.db-wal` and `budget.db-shm` if they are there, and put the copy in place of `budget.db`. Those copies are on the same disk, so also download a backup from Preferences now and then. That file can be restored from Preferences, into any account.

## Security

In production, the app must be served over https, because the sign-in cookie is only sent on secure connections.

## How it is put together

- `web/`: what you see. React, built with Vite.
- `api/`: the budget rules and the requests the screens make. Hono.
- `server/`: accounts, sign-in and the SQLite database.
- `shared/`: dates, money and data shapes used by both sides.
- `tests/`: automatic tests.
