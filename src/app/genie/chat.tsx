"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import type { Usual } from "@/lib/commerce/usuals";
import { splitReply } from "@/lib/genie/replies";
import type { ProfileChange } from "@/lib/users";
import { Menu, OrderStatus, Preview, ProfileChangeCard, SearchResults } from "./cards";
import { CartPanel } from "./cart-panel";
import type { MealIdeas } from "./meal-ideas";
import { Mic } from "./mic";
import { Speaker } from "./speaker";
import { suggestions } from "./suggestions";
import { refusalOf, ToolCall } from "./trace";
import type { Output } from "./types";

const succeeded = (part: UIMessage["parts"][number]): part is DynamicToolUIPart & { state: "output-available" } =>
  part.type === "dynamic-tool" && part.state === "output-available" && !refusalOf(part);

/** The preview waiting for an answer, if any. Only drives a button: the server enforces the rule. */
function pendingPreview(messages: UIMessage[]) {
  let pending: Output<"preview_order"> | null = null;
  for (const part of messages.flatMap((m) => m.parts)) {
    if (!succeeded(part)) continue;
    if (part.toolName === "preview_order") pending = part.output as Output<"preview_order">;
    if (["add_to_cart", "update_cart", "place_order"].includes(part.toolName)) pending = null;
  }
  return pending;
}

const CARD_OF: Record<string, string> = {
  search_restaurants: "search",
  get_menu: "menu",
  preview_order: "preview",
  place_order: "order",
  track_order: "order",
  cancel_order: "order",
  propose_profile_change: "profile",
};

/** One-tap follow-ups that the model wrote at the end of its last reply. */
function quickReplies(message: UIMessage | undefined): string[] {
  if (message?.role !== "assistant") return [];
  const last = message.parts.findLast((p) => p.type === "text");
  return last ? splitReply(last.text).suggestions : [];
}

/** A model may call a tool twice in one reply; only the last result of each kind gets a card. */
function cardsToShow(message: UIMessage): Set<string> {
  const last = new Map<string, string>();
  for (const part of message.parts) {
    if (succeeded(part) && CARD_OF[part.toolName]) last.set(CARD_OF[part.toolName]!, part.toolCallId);
  }
  // Search cards are chosen from the whole reply, not simply the last search.
  last.delete("search");
  const search = suggestions(message);
  if (search) last.set("search", search.toolCallId);
  return new Set(last.values());
}

type CardProps = {
  part: DynamicToolUIPart & { state: "output-available" };
  add: (dishId: string) => Promise<boolean>;
  onProfileSaved: () => void;
};

function Card({ part, add, onProfileSaved }: CardProps) {
  switch (CARD_OF[part.toolName]) {
    case "search":
      return <SearchResults result={part.output as Output<"search_restaurants">} add={add} />;
    case "menu":
      return <Menu menu={part.output as Output<"get_menu">} add={add} />;
    case "preview":
      return <Preview preview={part.output as Output<"preview_order">} />;
    case "profile":
      return <ProfileChangeCard change={part.output as ProfileChange} onSaved={onProfileSaved} />;
    default:
      return <OrderStatus initial={part.output as Output<"track_order">} />;
  }
}

/** A saved chat, without any tool call that was cut off before it finished. */
function loadChat(key: string): UIMessage[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "[]") as UIMessage[];
    return saved.map((message) => ({
      ...message,
      parts: message.parts.filter((p) => p.type !== "dynamic-tool" || p.state.startsWith("output-")),
    }));
  } catch {
    return [];
  }
}

const errorText = (error: Error) => {
  try {
    return (JSON.parse(error.message) as { error: string }).error;
  } catch {
    return error.message;
  }
};

type ChatProps = { userId: string; name: string; usual?: Usual; ideas: MealIdeas };

export function Chat({ userId, name, usual, ideas }: ChatProps) {
  const { messages, setMessages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");

  // The chat is kept in this tab, so visiting another page or reloading doesn't lose it.
  const storageKey = `genie-chat:${userId}`;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    setMessages(loadChat(storageKey));
    setRestored(true);
  }, [storageKey, setMessages]);
  useEffect(() => {
    if (restored) sessionStorage.setItem(storageKey, JSON.stringify(messages));
  }, [restored, storageKey, messages]);
  const busy = status === "submitted" || status === "streaming";
  // Changes made with the buttons go straight to the cart, without the model. A preview
  // from before such a change no longer matches the cart, so it isn't offered.
  const [edits, setEdits] = useState({ count: 0, after: 0 });
  const [cartError, setCartError] = useState("");
  const [micError, setMicError] = useState("");
  const pending = busy ? null : pendingPreview(messages.slice(edits.after));

  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length;

  // Follow the conversation, unless the reader has scrolled up.
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages, status, pending]);

  async function changeCart(method: "POST" | "PATCH", body: object) {
    const request = (extra = {}) =>
      fetch("/api/cart", { method, body: JSON.stringify({ ...body, ...extra }) });
    setCartError("");
    try {
      let res = await request();
      // Adding from another restaurant: the only conflict, and it needs the user's yes.
      if (method === "POST" && res.status === 409) {
        if (!window.confirm("Your cart has dishes from another restaurant. Empty it and add this one?")) return false;
        res = await request({ replace_cart: true });
      }
      if (!res.ok) {
        setCartError(((await res.json()) as { error: string }).error);
        return false;
      }
      setEdits(({ count }) => ({ count: count + 1, after: messages.length }));
      return true;
    } catch {
      setCartError("Couldn't update the cart. Try again.");
      return false;
    }
  }

  const add = (dishId: string) => changeCart("POST", { dish_id: dishId });

  // Refreshes the chips and the cart's budget, and drops a preview for the old address.
  const router = useRouter();
  function profileSaved() {
    setEdits(({ count }) => ({ count: count + 1, after: messages.length }));
    router.refresh();
  }

  function newChat() {
    setMessages([]);
    // "after" is a position in the old chat; left as it was, it would hide every new preview.
    setEdits(({ count }) => ({ count, after: 0 }));
    setCartError("");
  }

  function send(text: string) {
    if (!text.trim() || busy) return;
    following.current = true;
    setCartError("");
    setMicError("");
    void sendMessage({ text });
    setInput("");
  }

  const replies = busy ? [] : quickReplies(messages.at(-1));
  const lastPart = messages.at(-1)?.parts.at(-1);
  const last = messages.at(-1);
  const spoken =
    last?.role === "assistant"
      ? last.parts.map((p) => (p.type === "text" ? splitReply(p.text).text : "")).join(" ").trim()
      : "";
  const thinking = busy && !(lastPart?.type === "text" && lastPart.text);

  return (
    <div className="genie">
      <section className="thread">
        <div className="thread-bar">
          <Speaker busy={busy} reply={spoken} />
          <button type="button" className="new-chat small" disabled={busy || messages.length === 0} onClick={newChat}>
            <span aria-hidden="true">＋</span> New chat
          </button>
        </div>
        <div
          className="scroller"
          ref={scroller}
          onScroll={(event) => {
            const el = event.currentTarget;
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          }}
        >
          <div className="column">
            {messages.length === 0 && (
              <div className="welcome">
                <h1>{ideas.greeting}, {name}. What are you craving?</h1>
                <p className="muted">Say it in your own words. Your diet and allergies are already applied.</p>
                {usual && (
                  <button type="button" className="usual" onClick={() => send(`Order my usual from ${usual.restaurant}`)}>
                    <strong>
                      {usual.times_ordered > 1 ? "Your usual" : "Order again"} from {usual.restaurant}?
                    </strong>
                    <small>
                      {usual.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · ₹{usual.total}
                    </small>
                  </button>
                )}
                <div className="examples">
                  {ideas.examples.map(([icon, example]) => (
                    <button key={example} type="button" onClick={() => send(example)}>
                      <span aria-hidden="true">{icon}</span>
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message) => {
              const cards = cardsToShow(message);
              const search = suggestions(message);
              return (
                <div key={message.id} className={`message ${message.role}`}>
                  {message.parts.map((part, i) => {
                    if (part.type === "text") {
                      const text = message.role === "user" ? part.text : splitReply(part.text).text;
                      return text && <p key={i}>{text}</p>;
                    }
                    if (part.type !== "dynamic-tool") return null;
                    return (
                      <div key={part.toolCallId} className="step">
                        <ToolCall part={part} />
                        {succeeded(part) && cards.has(part.toolCallId) && <Card
                            part={part.toolCallId === search?.toolCallId ? { ...part, output: search.result } : part}
                            add={add}
                            onProfileSaved={profileSaved}
                          />}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {replies.length > 0 && (
              <div className="quick">
                {replies.map((reply) => (
                  <button key={reply} type="button" className="secondary small" onClick={() => send(reply)}>
                    {reply}
                  </button>
                ))}
              </div>
            )}
            {thinking && (
              <p className="typing" role="status" aria-label="Genie is thinking">
                <i /> <i /> <i />
              </p>
            )}
            {error && <p className="notice" role="alert">{errorText(error)}</p>}
          </div>
        </div>

        <div className="dock column">
          {cartError && <p className="notice" role="alert">{cartError}</p>}
          {micError && <p className="notice" role="alert">{micError}</p>}
          {pending && (
            <div className="confirm">
              <span>
                <strong>₹{pending.total}</strong> from {pending.restaurant_name}
                <small>Or tell Genie what to change.</small>
              </span>
              <button type="button" onClick={() => send("yes")}>
                Yes, place order
              </button>
            </div>
          )}
          <form
            className="composer"
            onSubmit={(event: SubmitEvent) => {
              event.preventDefault();
              send(input);
            }}
          >
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={1000}
              placeholder="What would you like to eat?"
              aria-label="Message"
            />
            <Mic disabled={busy} onText={setInput} onError={setMicError} />
            {busy ? (
              <button type="button" className="secondary" onClick={() => void stop()}>Stop</button>
            ) : (
              <button type="submit" disabled={!input.trim()}>Send</button>
            )}
          </form>
        </div>
      </section>
      <CartPanel
        version={finishedTools + edits.count}
        // Asks Genie, so the preview and the "yes" check work as they do when typed.
        review={busy || pending ? undefined : () => send("Show me the order preview for my cart")}
        setQuantity={(dishId, quantity) => void changeCart("PATCH", { dish_id: dishId, quantity })}
      />
    </div>
  );
}
