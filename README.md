# Expense Ledger

A personal expense recordbook built with Tailwind CSS, Vercel Serverless Functions, and **Neon PostgreSQL**, protected by a single passcode stored in environment variables.

## Project Structure

- `public/index.html` — Ledger UI with passcode lock screen, quick-add bar, monthly summary, category breakdown, search/sort, inline budget limit, and CSV export.
- `api/` — Vercel Serverless Functions:
  - `api/auth.js` — Passcode unlock (`POST`), session status (`GET`), and lock (`DELETE`) using signed `HttpOnly` cookies.
  - `api/expenses.js` — List (`GET`) and create (`POST`) expenses in Neon.
  - `api/expenses/[id].js` — Update (`PATCH`) and delete (`DELETE`) an expense by UUID.
  - `api/settings.js` — Read (`GET`) and update (`PATCH`) currency and monthly budgets.
  - `api/health.js` — Database and auth configuration health check.
- `db/schema.sql` — Idempotent Neon PostgreSQL schema (`expenses` and `ledger_settings`).
- `scripts/init-db.mjs` — Applies the schema directly against `DATABASE_URL` (tables are also auto-created safely on first API request).
- `scripts/dev-server.mjs` — Zero-dependency local development server.

## Environment Variables

Copy `.env.example` to `.env.local` for local development, and configure the same variables in Vercel (**Project Settings -> Environment Variables**):

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon PostgreSQL connection string (`postgresql://...?sslmode=require`) |
| `LEDGER_PASSCODE` | Yes | Passcode used to unlock your ledger |
| `SESSION_SECRET` | Optional | Extra 32+ character random string mixed into session cookie signing |

## Local Development

```bash
npm install
npm run db:init
npm run dev
```

Open `http://localhost:3000`.

Run tests:

```bash
npm test
```

## Deploying to Neon + Vercel

1. **Neon Database**: Copy your Neon connection string (`DATABASE_URL`). Optionally run `db/schema.sql` in the Neon SQL Editor or run `npm run db:init` locally (the API also ensures the tables exist automatically on first request).
2. **Vercel**:
   - Import this GitHub repository (`wkblzmn/Expense-Ledger`) in Vercel (or deploy with `npx vercel --prod`).
   - Framework Preset: **Other** (configured automatically via `vercel.json`).
   - Add `DATABASE_URL` and `LEDGER_PASSCODE` (and optionally `SESSION_SECRET`) under **Environment Variables**.
   - Deploy and visit `/api/health` to confirm `"database": "connected"` and `"authConfigured": true`.
