# Twiggy Genie

Order food from any AI assistant over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

## Setup

Needs Node 20.9 or newer. No database install is required: without `DATABASE_URL`
the app uses PGlite, an embedded Postgres stored in `.data/`.

```bash
npm install
npm run db:migrate
npm run db:seed      # 120 restaurants, 3,000 dishes, demo account
npm run dev          # http://localhost:3000
```

To use a real Postgres instead, copy `.env.example` to `.env` and set `DATABASE_URL`
(Neon, or `docker compose up -d` for a local one). Stop the dev server before running
the `db:` scripts against PGlite, which allows one process at a time.

Checks: `npm test` and `npm run typecheck`.

## Test login

`demo@twiggy.test` / `twiggy-demo-1234` (vegetarian, peanut allergy, Bengaluru)

## Test token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns `{"token": "..."}` for a fresh user with that profile. It is the MCP bearer token
and lasts 60 days.

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`
- `allergens`: any of `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`
  (an unknown value is rejected, never ignored)
- `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune
- `budget`: rupees, defaults to 500

Delivery ETAs are measured to the centre of the user's city.

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | Done (cart and order ownership arrives with M2) |
| M2 Commerce API | Schema and seed data only |
| M3 MCP server | Eval token endpoint only |
| M4 Genie agent | Not started |
| M5 Guardrails | Not started |
| M6 Evals | Not started |
| G1–G3 | Not started |

## AI usage log

| Date | Tool | Used for | Checked by |
|---|---|---|---|
| 22 Dec | Claude Code | Project setup, database schema, seeding, auth, profile pages, eval token endpoint, tests | Unit tests, type check, end-to-end run of the forms against a local server |
