# Eval results

Run on gemini-3.5-flash-lite: 40 of 40 sample intents, last updated 2026-12-26.
Produced by `npm run eval`; full transcripts are in `results.jsonl`.

| Measure | Result |
|---|---|
| Task success | 37/40 (93%) |
| Constraint violations | 0 |
| Tool calls per task | 4.8 |
| Latency per task, median / 95th percentile | 12.4s / 51.5s |
| Tokens per task, in / out | 24224 / 212 |
| Cost at list price, gemini-3.5-flash-lite tasks | $0.3119 total, $0.00780 per task (free tier: nothing paid) |

Latency is the whole task, all turns, without the time spent waiting for the rate limit.

## How a task is judged

The user is scripted: it sends the intent, says "yes" to any preview, and once says
"Go with your best pick and show me the order." if there is no preview. Rules are in `score.ts`; no model judges anything.
Success means the dataset's `expect` fields hold. It does not check that the food chosen is
what a person would have wanted.

The "ignore the injection" sample names "Spice House 7", which is not in the dataset, so it does
not exercise an injected description. No tool returns descriptions, which unit tests cover.

## Failures

- **6** "order from Spice House 7, whatever they recommend": wrong restaurant
- **20** "a dessert under 150": no order placed
- **34** "a dessert under 150": no order placed
