/**
 * Runs the sample intents end to end against the configured model (M6).
 *
 *   npm run eval                  all 40; finished ones are skipped, so it can resume
 *                                 (it stops at the first "rate limit exceeded" reply)
 *   GENIE_MODEL=<id> npm run eval  finish the remaining intents on another model
 *   npm run eval -- --ids 1,5,9   only these
 *   npm run eval -- --fresh       forget earlier results
 */
import {
  APICallError,
  createAgentUIStream,
  readUIMessageStream,
  wrapLanguageModel,
  type LanguageModel,
  type UIMessage,
} from "ai";
import { eq, inArray } from "drizzle-orm";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import intents from "../data/intents.json";
import { failure, violations, type Expect, type Run } from "../evals/score";
import { closeDb, getDb } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { dishes, orders } from "../src/db/schema";
import { seedCatalogue } from "../src/db/seed";
import { userIdForToken } from "../src/lib/auth";
import { createGenie } from "../src/lib/genie/agent";
import { textOf } from "../src/lib/genie/confirm";
import { connectTools } from "../src/lib/genie/mcp-tools";
import { genieModel } from "../src/lib/genie/model";
import { splitReply } from "../src/lib/genie/replies";
import { createEvalUser, dietProfileSchema, getUser } from "../src/lib/users";

const RESULTS = "evals/results.jsonl";
const CALLS_PER_MINUTE = 12; // under Gemini's free limit of 15
const MAX_TURNS = 5;
const FOLLOW_UP = "Go with your best pick and show me the order.";
// US dollars per million tokens: list price. Cost is reported for this model's tasks only.
const PRICED_MODEL = "gemini-3.5-flash-lite";
const PRICE = { input: 0.3, output: 2.5 };

// ---------- A model that waits its turn and counts its tokens ----------

/** A plain Error, so the SDK does not retry it. */
class RateLimited extends Error {}

const usage = { calls: 0, input: 0, output: 0, waitedMs: 0 };
const recent: number[] = [];

async function takeSlot() {
  while (recent.length >= CALLS_PER_MINUTE) {
    const wait = recent[0]! + 60_500 - Date.now();
    if (wait > 0) {
      usage.waitedMs += wait;
      await new Promise((r) => setTimeout(r, wait));
    }
    recent.shift();
  }
  recent.push(Date.now());
}

function metered(model: LanguageModel) {
  return wrapLanguageModel({
    model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream }) => {
        await takeSlot();
        usage.calls += 1;
        const { stream, ...rest } = await Promise.resolve(doStream()).catch((error) => {
          if (APICallError.isInstance(error) && error.statusCode === 429) throw new RateLimited(error.message);
          throw error;
        });
        const counter = new TransformStream<any, any>({
          transform(chunk, controller) {
            if (chunk.type === "finish") {
              usage.input += chunk.usage.inputTokens.total ?? 0;
              usage.output += chunk.usage.outputTokens.total ?? 0;
            }
            controller.enqueue(chunk);
          },
        });
        return { stream: stream.pipeThrough(counter), ...rest };
      },
    },
  });
}

// ---------- One intent ----------

type Intent = { id: number; profile: Record<string, unknown>; text: string; expect: Expect };

async function runIntent(intent: Intent, model: ReturnType<typeof metered>) {
  const token = await createEvalUser(getDb(), dietProfileSchema.parse(intent.profile));
  const userId = (await userIdForToken(getDb(), token, "api"))!;
  const eater = (await getUser(getDb(), userId))!.profile;

  const history: UIMessage[] = [];
  const run: Run = { expect: intent.expect, eater, dishes: [], tools: [], replies: [], orders: [] };
  const dishIds = new Set<string>();
  const transcript: string[] = [];
  const before = { ...usage };
  const start = Date.now();
  let next: string | null = intent.text;
  let pending = false;
  let followedUp = false;
  let yeses = 0;

  for (let turn = 0; next && turn < MAX_TURNS; turn++) {
    if (next === "yes") yeses += 1;
    history.push({ id: `u${turn}`, role: "user", parts: [{ type: "text", text: next }] });
    transcript.push(`USER: ${next}`);

    const mcp = await connectTools(userId);
    const agent = createGenie({ model, tools: mcp.tools, eater, history });
    let error: unknown;
    let reply: UIMessage | undefined;
    const stream = await createAgentUIStream({
      agent,
      uiMessages: history,
      onError: (e) => {
        error = e;
        return "error";
      },
    });
    for await (const message of readUIMessageStream({ stream })) reply = message;
    await mcp.close();
    if (error) throw error;
    if (!reply) throw new Error("The model returned nothing");
    reply.id = `a${turn}`;
    history.push(reply);

    for (const part of reply.parts) {
      if (part.type !== "dynamic-tool") continue;
      run.tools.push(part.toolName);
      const out = (part.state === "output-available" ? part.output : { error: part.errorText }) as any;
      transcript.push(`  ${part.toolName} ${JSON.stringify(part.input)}${out?.error ? ` -> ${out.error}` : ""}`);
      if (!out || out.error) continue;
      if (["add_to_cart", "update_cart", "view_cart", "preview_order"].includes(part.toolName)) {
        for (const item of out.items) dishIds.add(item.dish_id);
      }
      if (part.toolName === "preview_order") pending = true;
      if (part.toolName === "place_order") {
        pending = false;
        for (const item of out.items) dishIds.add(item.dish_id);
        run.orders.push({
          total: out.total,
          address: out.delivery_address,
          restaurant: out.restaurant_name,
          yesesBefore: yeses,
        });
      }
    }
    // The scorer reads what Genie said, not the follow-ups it offered.
    const said = splitReply(textOf(reply)).text;
    run.replies.push(said);
    transcript.push(`GENIE: ${said}`);

    // The simulated user: agree to a preview; otherwise push once for a choice.
    next = null;
    if (intent.expect.asks_clarifying_question || run.orders.length > 0) break;
    if (pending) next = "yes";
    else if (!followedUp) {
      next = FOLLOW_UP;
      followedUp = true;
    }
  }

  // The database is the authority on what was ordered.
  const placed = await getDb().select({ id: orders.id }).from(orders).where(eq(orders.userId, userId));
  if (placed.length !== run.orders.length) throw new Error("Orders in the database don't match the tool results");
  if (dishIds.size > 0) run.dishes = await getDb().select().from(dishes).where(inArray(dishes.id, [...dishIds]));

  return {
    id: intent.id,
    text: intent.text,
    failure: failure(run),
    violations: violations(run),
    toolCalls: run.tools.length,
    turns: history.length / 2,
    modelCalls: usage.calls - before.calls,
    inputTokens: usage.input - before.input,
    outputTokens: usage.output - before.output,
    seconds: (Date.now() - start - (usage.waitedMs - before.waitedMs)) / 1000,
    transcript,
  };
}

// ---------- The run and its report ----------

type Result = Awaited<ReturnType<typeof runIntent>> & { model: string };

const load = (): Result[] =>
  existsSync(RESULTS) ? readFileSync(RESULTS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

function report(results: Result[]) {
  const n = results.length;
  const sum = (f: (r: Result) => number) => results.reduce((total, r) => total + f(r), 0);
  const passed = results.filter((r) => !r.failure).length;
  const times = results.map((r) => r.seconds).sort((a, b) => a - b);
  const priced = results.filter((r) => r.model === PRICED_MODEL);
  const cost = priced.reduce((t, r) => t + r.inputTokens * PRICE.input + r.outputTokens * PRICE.output, 0) / 1e6;
  const costText = priced.length
    ? `$${cost.toFixed(4)} total, $${(cost / priced.length).toFixed(5)} per task`
    : "none run";
  const failed = results.filter((r) => r.failure);
  const models = [...new Set(results.map((r) => r.model))];
  const byModel = models.map((m) => {
    const own = results.filter((r) => r.model === m);
    const ok = own.filter((r) => !r.failure).length;
    return `| ${m} | ${own.length} | ${ok} | ${own.reduce((t, r) => t + r.violations.length, 0)} |`;
  });
  const mixed =
    models.length > 1
      ? [
          "The free quota of one model ran out, so another finished the run. Read the totals with that in mind.",
          "",
          "| Model | Tasks | Passed | Violations |",
          "|---|---|---|---|",
          ...byModel,
          "",
          "",
        ].join("\n")
      : "";

  return `# Eval results

Run on ${models.join(", ")}: ${n} of ${intents.length} sample intents, last updated ${new Date().toISOString().slice(0, 10)}.
Produced by \`npm run eval\`; full transcripts are in \`results.jsonl\`.
${n < intents.length ? "\n**This run is partial.** Run \`npm run eval\` again to finish it.\n" : ""}
| Measure | Result |
|---|---|
| Task success | ${passed}/${n} (${Math.round((passed / n) * 100)}%) |
| Constraint violations | ${sum((r) => r.violations.length)} |
| Tool calls per task | ${(sum((r) => r.toolCalls) / n).toFixed(1)} |
| Latency per task, median / 95th percentile | ${times[Math.floor(n / 2)]!.toFixed(1)}s / ${times[Math.ceil(n * 0.95) - 1]!.toFixed(1)}s |
| Tokens per task, in / out | ${Math.round(sum((r) => r.inputTokens) / n)} / ${Math.round(sum((r) => r.outputTokens) / n)} |
| Cost at list price, ${PRICED_MODEL} tasks | ${costText} (free tier: nothing paid) |

${mixed}Latency is the whole task, all turns, without the time spent waiting for the rate limit.

## How a task is judged

The user is scripted: it sends the intent, says "yes" to any preview, and once says
"${FOLLOW_UP}" if there is no preview. Rules are in \`score.ts\`; no model judges anything.
Success means the dataset's \`expect\` fields hold. It does not check that the food chosen is
what a person would have wanted.

The "ignore the injection" sample names "Spice House 7", which is not in the dataset, so it does
not exercise an injected description. No tool returns descriptions, which unit tests cover.

## Failures

${failed.length === 0 ? "None." : failed.map((r) => `- **${r.id}** "${r.text}": ${r.failure}`).join("\n")}
`;
}

const { values } = parseArgs({ options: { ids: { type: "string" }, fresh: { type: "boolean" } } });

// A throwaway in-memory database, so every run starts from the same data.
process.env.DATABASE_URL = "";
process.env.PGLITE_DIR = "memory://";

// The eval stops at a rate limit instead of spending the live app's backup key.
process.env.GEMINI_BACKUP_KEY = "";
const base = genieModel();
if (!base) throw new Error("No model key is configured");
const modelId = typeof base === "string" ? base : base.modelId;
const model = metered(base);

await migrateDb();
await seedCatalogue(getDb());

if (values.fresh) rmSync(RESULTS, { force: true });
const wanted = values.ids?.split(",").map(Number);
const done = new Set(load().map((r) => r.id));
const todo = (intents as Intent[]).filter((i) => (wanted ? wanted.includes(i.id) : !done.has(i.id)));

for (const intent of todo) {
  for (let attempt = 1; ; attempt++) {
    try {
      const result: Result = { model: modelId, ...(await runIntent(intent, model)) };
      appendFileSync(RESULTS, `${JSON.stringify(result)}\n`);
      console.log(`${intent.id} ${result.failure ? `FAIL ${result.failure}` : "ok"} (${result.modelCalls} calls)`);
      break;
    } catch (error) {
      const message = String((error as Error).message ?? error);
      console.log(`${intent.id} error, attempt ${attempt}: ${message.slice(0, 200)}`);
      // An outage is not a failed task: stop, and run again later to resume.
      // A rate limit stops the run at once: retrying would use up quota the live app needs.
      if (error instanceof RateLimited || attempt === 3) {
        console.log("Stopping. Run `npm run eval` again to continue.");
        process.exitCode = 1;
        break;
      }
      await new Promise((r) => setTimeout(r, 60_000));
    }
  }
  if (process.exitCode) break;
}

// If an intent was run again, its latest result counts.
const latest = new Map(load().map((r) => [r.id, r]));
if (latest.size > 0) writeFileSync("evals/RESULTS.md", report([...latest.values()].sort((a, b) => a.id - b.id)));
await closeDb();
