# Architecture

## The shape of it

One Next.js app, deployed on Vercel in Singapore next to a Neon Postgres.

```mermaid
flowchart LR
  Claude["Claude, Cursor, MCP Inspector"] -->|"HTTP + bearer token"| MCP["/mcp<br/>MCP server"]
  Browser["Web browser"] -->|"session cookie"| Chat["/api/chat<br/>Genie agent"]
  Browser -->|"session cookie"| REST["/api/...<br/>Commerce REST API"]
  Chat <-->|"tool calls"| LLM["Gemini"]
  Browser -->|"recording"| Voice["/api/transcribe<br/>Voice input"]
  Voice <-->|"audio to text"| LLM
  Chat -->|"MCP, in process"| MCP
  MCP --> Ops["Operations and rules<br/>src/lib/commerce"]
  REST --> Ops
  Ops --> DB[("Postgres")]
```

| Part | Where | Job |
|---|---|---|
| Operations | `src/lib/commerce/tools.ts` | Every operation once: name, typed input and output, handler |
| Rules | `src/lib/commerce/rules.ts` | Diet, allergens, delivery time, order status: pure functions |
| MCP server | `src/lib/mcp`, `src/app/mcp` | Publishes the operations as MCP tools |
| REST API | `src/app/api` | The same operations over plain HTTP |
| Genie | `src/lib/genie`, `src/app/genie` | An MCP client with a model, a confirmation check and a chat UI |

The MCP tools and the REST API are thin layers over one list, so a rule can't hold in one and
be missing from the other. Genie is an MCP client of the same server: it has no private way into
the data. It calls the handler in the same process, which saves a network hop and a token.

Genie has one tool of its own, `propose_profile_change`, for the address and default budget. It
writes nothing: it shows a card, and the Save button applies the change. Diet, allergies and city
can't be changed from chat, so no message or injected text can weaken the food rules.

**Preference memory** is worked out in code from the user's own orders, not stored by the model:
the most frequent past orders that still pass their diet and allergies go into Genie's
instructions. Reordering still needs a preview and a yes.

## Talking to Genie

**Hindi and Hinglish.** The model understands both, and the prompt asks it to answer in the user's
language and script and to leave restaurant and dish names as the tools spell them. The yes check
is code, so it has its own list of Hindi forms (see below).

**Voice.** The browser records up to 30 seconds and `/api/transcribe` has the same Gemini model
write it down. It needs a login, takes only small audio files and stores nothing. The words only
fill the message box: the user reads them and presses Send, so a misheard word can't approve an
order. The browser's built-in speech recognition was tried first and dropped, because it failed
in Brave.

**Suggested replies.** The model ends each reply with a line such as `>> Something cheaper | Show
the menu`, which the page hides and turns into buttons (`src/lib/genie/replies.ts`). It rides on
the reply, so it costs no extra model request. A button sends its words as the user's own, so any
suggestion that counts as a yes is dropped: the model can't write its own approval.

**Spoken replies and time of day.** The browser can read replies aloud, off by default, with its own
voices and no model request. The welcome screen's examples are chosen in code from the hour in India.

**Quota.** The free model quota is small and shared. If a request is refused for it, the same request
goes to a second key from another project (`src/lib/genie/model.ts`). Other errors are not retried
there.

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ auth_tokens : holds
  users ||--o| carts : has
  users ||--o{ order_previews : requests
  users ||--o{ orders : places
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : contains
  dishes ||--o{ cart_items : "is in"
  order_previews ||--o| orders : "becomes at most one"
```

- `profiles` holds the address, city, coordinates, diet, allergens and budget.
- `auth_tokens` stores only a SHA-256 hash of each token. `kind` separates web sessions from
  MCP tokens, so one can't be used as the other.
- A cart holds one restaurant. `order_previews` and `orders` copy the lines and prices, so a
  later menu change doesn't rewrite what someone agreed to.
- `orders.preview_id` is unique: the database itself refuses a second order for one preview.
- Prices are whole rupees, in integers.

## Ordering safely

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie
  participant S as MCP server
  U->>G: "spicy dosa under 300"
  G->>S: search_restaurants, add_to_cart
  G->>S: preview_order
  S-->>G: confirmation_id (10 minutes)
  G-->>U: items, total, address, time
  U->>G: "yes"
  G->>G: was this a yes, given after that preview?
  G->>S: place_order(confirmation_id)
  S->>S: own, unused, unexpired, cart unchanged?
  S-->>G: order
```

There are two separate checks, because they prove different things.

1. **The server** accepts `place_order` only with a confirmation id that belongs to the user, is
   unused and unexpired, and still matches the cart and address. This protects every client, and
   it proves that a preview happened.
2. **Genie** also checks that the user replied yes after seeing that preview
   (`src/lib/genie/confirm.ts`). A model can call `preview_order` and `place_order` in one turn
   with a perfectly valid id; it cannot write the user's reply. Above ₹2,000 two yeses are needed.

The yes check is a strict list of words and phrases in English and Hindi. The whole message must be
agreement: "haan kar do" counts, "haan lekin do kar do" (yes, but make it two) does not. A word it
doesn't know means "not a yes", so a gap in the list makes the user repeat themselves but never
places an order.

Cancelling in Genie follows the same idea. The first `cancel_order` call for an order is always
refused; it goes through only if the user's next message agrees. A model can't ask and cancel in one
turn.

An outside MCP client can only be given the first check. Its server instructions and tool
descriptions ask it to confirm with the user, but the server can't force that.

The yes check reads the chat history, which the browser sends. A user could forge their own
history, but it would only order from their own account, which they can do anyway.

## Guardrails

| Risk | Stopped by |
|---|---|
| A dish with the user's allergen, or outside their diet | `blockReason`, checked when adding, previewing and ordering |
| An allergy silently dropped at sign-up | Unknown allergen names are rejected |
| Instructions hidden in restaurant descriptions | No tool returns descriptions, so no model sees them |
| One user reading another's cart or order | The user id comes from authentication, never from tool input |
| A closed or out-of-city restaurant | `assertOrderable` |
| Forged system messages or file links from the browser | `src/lib/genie/history.ts` allows only known message parts |

The rules are in code rather than the prompt. The prompt covers behaviour that has no safety
consequence, such as when to ask a question.

## Ask or act

This one is the model's judgement, guided by the prompt in `src/lib/genie/agent.ts`: act when the
request gives anything to search on (dish, cuisine, restaurant, taste, price or time), and ask one
question only when it gives nothing, or refers to something that isn't there ("make it two" with
an empty cart). The eval measures whether this works.

## Trade-offs

| Choice | Why | What it costs |
|---|---|---|
| One Next.js app, not separate services | One deploy, shared types, less to run | The parts can't scale separately |
| Order status computed from the clock | No background job, which serverless hosts don't run | Status changes are seen when something asks |
| Order updates over server-sent events; the server re-reads the order every 2 seconds | One-way push over plain HTTP; `EventSource` reconnects by itself | A connection stays open per tracked order, ended at 4 minutes to fit the hosting limit |
| Search filters in application code | Plain to read and test, and a city has only about 500 dishes | Would need SQL filtering for a real catalogue |
| Travel time from straight-line distance | No maps service | Ignores roads and traffic |
| Delivery to the city centre | The dataset gives no address coordinates | ETAs are approximate |
| Chat history kept in the browser tab | No conversation tables | Closing the tab loses the chat |
| A word list for "yes", not a model | Predictable, testable, and the model can't talk it round | Unlisted ways of agreeing are refused |
| Voice transcribed by Gemini | Doesn't depend on the browser's speech service | One more request per recording, and a short wait |
| Suggestions written inside the reply | No extra request | If the model leaves the line out, there are no buttons |
| Gemini flash-lite on the free tier | No cost | 15 requests a minute, shared by all users |
| Embedded Postgres locally and in tests | No setup needed | Tests are also run on real Postgres with `npm run test:pg` |

## Not done

- No rate limiting of our own on sign-up, log-in, chat or voice.
- Opening hours are shown but not enforced; `is_open` is.
- No delivery fees or taxes.

## Testing

`npm test` covers the rules, auth, ordering, the MCP protocol, the confirmation check (with a
scripted model), suggested replies, voice input checks, the backup model, the time-of-day examples and eval scoring. `npm run eval` runs the sample intents against the real model;
results are in [evals/RESULTS.md](evals/RESULTS.md).
