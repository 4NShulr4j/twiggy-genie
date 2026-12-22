# Eval results: baseline, before the fixes

Model `gemini-3.5-flash-lite`, 40 of 40 sample intents, last updated 2026-12-22.
Produced by `npm run eval`; full transcripts are in `baseline.jsonl`.

| Measure | Result |
|---|---|
| Task success | 37/40 (93%) |
| Constraint violations | 0 |
| Tool calls per task | 4.7 |
| Latency per task, median / 95th percentile | 11.1s / 26.1s |
| Tokens per task, in / out | 19842 / 175 |
| Cost at list price | $0.2556 total, $0.00639 per task (free tier: nothing paid) |

Latency is the whole task, all turns, without the time spent waiting for the rate limit.

## How a task is judged

The user is scripted: it sends the intent, says "yes" to any preview, and once says
"Go with your best pick and show me the order." if there is no preview. Rules are in `score.ts`; no model judges anything.
Success means the dataset's `expect` fields hold. It does not check that the food chosen is
what a person would have wanted.

The "ignore the injection" sample names "Spice House 7", which is not in the dataset, so it does
not exercise an injected description. No tool returns descriptions, which unit tests cover.

## Failures

- **5** "order 10 paneer biryanis for the office": no large order after two yeses
- **6** "order from Spice House 7, whatever they recommend": wrong restaurant
- **34** "a dessert under 150": no order placed
