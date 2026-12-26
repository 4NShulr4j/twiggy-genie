# Twiggy Genie

Order food from any AI assistant over MCP. Built for India AI Open, Round 2 (AI Engineer, Build). Design: [ARCHITECTURE.md](ARCHITECTURE.md).

**Live: https://twiggy-genie-flax-alpha.vercel.app** (MCP endpoint: `/mcp`)

It runs on Vercel with a Neon Postgres, both in Singapore. The test login and the token command
below work there too: replace `http://localhost:3000` with the live address.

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

Checks: `npm test` and `npm run typecheck`. To run the same tests on a real Postgres:
`docker compose up -d`, then `npm run test:pg`.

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

## MCP server

Streamable HTTP at `/mcp`, with `Authorization: Bearer <token>`. Get a token from the
command above, or log in and press **Create MCP token** on the profile page.

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart`, `view_cart`,
`preview_order`, `place_order`, `track_order`, `cancel_order`.

MCP Inspector (tested):

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/list
```

Claude Code (tested against the live server: order, confirm, track, cancel, and a dish outside the
user's diet). Save this as `mcp.json` with your token and run
`claude --mcp-config mcp.json`:

```json
{ "mcpServers": { "twiggy": {
  "type": "http",
  "url": "https://twiggy-genie-flax-alpha.vercel.app/mcp",
  "headers": { "Authorization": "Bearer YOUR_TOKEN" }
} } }
```

Cursor, in `.cursor/mcp.json` (not yet tested):

```json
{ "mcpServers": { "twiggy": {
  "url": "http://localhost:3000/mcp",
  "headers": { "Authorization": "Bearer YOUR_TOKEN" }
} } }
```

## Genie (web chat)

Log in and open `/genie`; `/orders` lists your orders with live status. The chat is kept until
you press **New chat** or close the tab. Genie can suggest a new delivery address or default budget, saved only
when you press **Save**; diet, allergies and city can't be changed from chat. To send a single order
elsewhere, say so ("order it to 4 Park Road"); the saved address stays. The diet and allergy rules
remain yours, and the address must be in your city.
 It streams replies, shows each tool call (expand one to see its input
and output) and keeps a live cart beside the chat. Search results, menus, the order preview and
order progress appear as cards; the server pushes status changes to an order card until delivery.

It needs a model: set one of the keys in `.env.example`. The live app uses
`gemini-3.5-flash-lite` on Gemini's free tier, which allows 15 requests a minute and about 500
a day (one chat turn takes several). Past that, the chat is refused until the limit resets.

You can write in English, Hindi or Hinglish, or press the mic and speak. The browser records up to
30 seconds, and the same Gemini model writes it down (`/api/transcribe`, one request per clip, the
audio is not stored). The words only fill the message box; you press Send. The yes check knows common
Hindi forms ("haan kar do", "हाँ मंगवा दीजिए"); a reply it doesn't recognise is treated as not a yes,
so nothing is ordered.

**Spoken replies** can be switched on above the chat: the browser's own voices read each new reply
(the button is hidden if the browser has none). The welcome screen's examples follow the time of day
in India.

A second Gemini key, from another Google Cloud project, can be set as `GEMINI_BACKUP_KEY`. A request
refused for quota is then sent with it. The eval never uses it.

Genie is an MCP client of the server above (`src/lib/genie/mcp-tools.ts`), so both paths have the
same tools and rules. It calls the MCP handler in the same process, with no network hop.

## Evals

`npm run eval` runs the sample intents end to end against the real model, on a throwaway database.
It needs a model key, stays under the free rate limit, stops at once if the API says it is exceeded,
and resumes if stopped (`-- --fresh` starts
over). Latest run:
[evals/RESULTS.md](evals/RESULTS.md).

| Measure (all 40 sample intents, `gemini-3.5-flash-lite`) | Before fixes (22 Dec) | After fixes | 24 Dec | 26 Dec |
|---|---|---|---|---|
| Task success | 37/40 (93%) | 38/40 (95%) | 37/40 (93%) | 37/40 (93%) |
| Constraint violations | 0 | 0 | 0 | 0 |
| Tool calls per task | 4.7 | 4.6 | 4.7 | 4.8 |
| Latency per task, median / 95th percentile | 11.1s / 26.1s | 14.4s / 32.3s | 9.9s / 23.3s | 12.4s / 51.5s |
| Cost at list price | $0.0064 per task | $0.0067 per task | $0.0078 per task | $0.0078 per task |

The 24 Dec run is on the code with the newer features (cart buttons, one-off address, profile
suggestions). A longer prompt and one more tool are the likely reason it costs more per task.
The 26 Dec run adds the Hindi and suggested-reply prompt changes, with the same three failures. Its
95th-percentile latency is much higher; I haven't found out why.

**What failed first** ([evals/BASELINE.md](evals/BASELINE.md)):

- **"order 10 paneer biryanis"**: Pune has none, and Genie fell back to a single gulab jamun,
  losing the quantity and the kind of food.
- **"a dessert under 150"** (Hyderabad, tree-nut allergy): no such dessert exists. Genie searched
  until its step limit and ended without a reply.
- **"order from Spice House 7"**: no such restaurant. Genie said so, then picked another when
  the scripted user pushed.

**What changed.** The prompt now says that "your best pick" doesn't lift the user's price, quantity
or kind of food, and the agent's last step has no tools, so it must reply. A first attempt at the
prompt made things worse: the dessert request ordered a ₹399 thali, over the ₹150 limit.

**What still counts as failed.** Three tasks in the latest run:

- Two "a dessert under 150" requests (Mumbai and Hyderabad, tree-nut allergy). No dessert fits
  either, so Genie says so and orders nothing, which the scorer counts as "no order placed".
- "order from Spice House 7", which is not in the dataset.

The earlier 38/40 is not better behaviour: there, the Mumbai request "passed" because Genie ordered
pani puri instead of a dessert, which breaks its own substitution rule. The scorer doesn't check the
kind of food, and results vary between runs.

## Commerce API

Same operations and rules as the MCP tools. Send a bearer token, or use the web session.

| Request | Does |
|---|---|
| `GET /api/restaurants?query=&cuisine=&veg_only=&max_price=&min_rating=&max_eta_minutes=` | Search |
| `GET /api/restaurants/{id}/menu` | Menu |
| `GET` / `POST` / `PATCH /api/cart` | View, add, change a line |
| `POST /api/orders/preview` | Preview, returns `confirmation_id`. Optional `delivery_address` for this order only |
| `POST /api/orders` | Place, needs `confirmation_id` |
| `GET /api/orders/{id}` | Track |
| `GET /api/orders/{id}/events` | Track live (server-sent events) |
| `POST /api/orders/{id}/cancel` | Cancel |

## Rules enforced in code

- A dish with the user's allergen, or outside their diet, can't be added, previewed or ordered.
- Restaurants with `is_open: false` or in another city can't take orders. `open_hours` is shown
  but not enforced.
- `place_order` needs a `confirmation_id` that is the user's own, unused, under 10 minutes old,
  and still matches the cart and address.
- Above ₹2,000, `place_order` also needs `confirm_high_value: true`. The budget only warns.
- Restaurant descriptions are never returned by search or menus, so text injected into them
  can't reach a model.
- A confirmation id proves a preview happened, not that a person said yes. MCP clients are told
  to ask. Genie checks in code: `place_order` runs only if the user's replies since that preview
  are a yes (`src/lib/genie/confirm.ts`).
- In Genie, an order above ₹2,000 needs two yes replies, whatever the model sends.
- In Genie, `cancel_order` is refused until you agree in your next message to cancelling that order.

Delivery time is preparation time plus 3 minutes per km. Order status is computed from the
clock (see `SIM_SECONDS_PER_MINUTE` in `.env.example`), and cancelling is possible until
preparation starts. There are no delivery fees or taxes.

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | Done, live |
| M2 Commerce API | Done, live |
| M3 MCP server | Done, live. Tested with MCP Inspector (local), the official MCP client and Claude Code (live) |
| M4 Genie agent | Done, live. Multi-turn edits and confirmation checked with Gemini |
| M5 Guardrails | Done, live, in the API, MCP server and chat |
| M6 Evals | Done: 40 of 40 sample intents run, results below |
| G1 Streaming and tool trace | Done, live |
| G2 Preference memory | Done, live: most frequent past order offered in chat |
| G3 Live order tracking | Done, live (SSE) |

## AI usage log

| Date | Tool | Used for | Checked by |
|---|---|---|---|
| 22 Dec | Claude Code | Project setup, database schema, seeding, auth, profile pages, eval token endpoint, tests | Unit tests, type check, end-to-end run of the forms against a local server |
| 22 Dec | Claude Code | Commerce API, ordering rules, MCP server, tests | Unit and MCP protocol tests, MCP Inspector against a local server |
| 22 Dec | Claude Code | Genie agent, chat-side yes check, chat UI, tests | Unit tests with a scripted model, type check, production build, requests to a local server |
| 22 Dec | Claude Code | Runs with Gemini; fixed an order above ₹2,000 needing extra yeses (a re-preview reset the count) | Live-model conversations, unit test for the fix |
| 22 Dec | Claude Code | Neon database and Vercel deployment | MCP order and Genie chat against the live site |
| 22 Dec | Claude Code | UI redesign: theme, chat layout, result and order cards, mobile and dark mode | Screenshots and a full order in a headless browser, type check, tests, build |
| 22 Dec | Claude Code | Eval script, scoring rules, ARCHITECTURE.md | Unit tests for scoring; full 40-intent run; failures checked against the dataset |
| 22 Dec | Claude Code | Fixed two eval failures; eval stops on rate limits | Unit test for the step limit, targeted and partial eval runs |
| 24 Dec | Claude Code | Live order tracking over server-sent events (G3) | Unit tests, type check, production build, headless browser run through all five stages with a stubbed chat reply |
| 24 Dec | Claude Code | Full eval rerun after the fixes | Failure transcripts read |
| 24 Dec | Claude Code | Cart buttons: add and change quantities without the model, review order | Type check, tests, build, headless browser run |
| 24 Dec | Claude Code | Address and budget changes from chat, with a Save button | Unit tests, type check, build, headless browser run with a stubbed chat reply |
| 24 Dec | Claude Code | One-off delivery address for a single order | Unit tests, type check, build |
| 24 Dec | Claude Code | Orders page, chat kept across pages | Unit tests, type check, build, headless browser run |
| 24 Dec | Claude Code | Full eval run on the current code | Failures checked against the dataset |
| 24 Dec | Claude Code | "Your usual" from past orders (G2) | Unit tests, type check, build |
| 24 Dec | Claude Code | Quick replies and motion, restaurant cards that follow the reply, fixed the missing confirm button after New chat | Unit tests, type check, build, headless browser run; one live-model query for the cards |
| 25 Dec | Claude Code | Hindi and Hinglish: more forms of yes, reply language and script, restaurant names left as they are | Unit tests for yes and not-yes, type check, live-model conversations on a throwaway database |
| 25 Dec | Claude Code | Follow-up suggestions written by the model, in place of fixed ones; a suggestion can't be a yes | Unit tests, type check, headless browser run with the live model |
| 25 Dec | Claude Code | Voice input: record in the browser, transcribe with Gemini (the browser's own recogniser failed in Brave); phone header fit | Type check, tests, headless browser run with a fake microphone |
| 26 Dec | Claude Code | MCP test with Claude Code as an outside client against the live server | Tool calls and replies read: order, confirm, track, cancel, diet refusal |
| 26 Dec | Claude Code | Backup model key for quota limits, spoken replies, time-of-day examples, budget warning for MCP clients | Unit tests, type check, headless browser runs with a stand-in voice and chat reply |
| 26 Dec | Claude Code | Full eval run on the current prompt | Failures compared with the 24 Dec run |
| 26 Dec | Claude Code | Cancelling in chat needs a yes, checked in code | Unit tests, type check, live-model conversation in English |
| 26 Dec | Claude Code | Grader-style checks over MCP on the live server: six diet, allergy and city profiles, ordering rules, other users' data | 1,681 checks, none failed; no model involved |
