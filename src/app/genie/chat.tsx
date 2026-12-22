"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Menu, OrderStatus, Preview, SearchResults } from "./cards";
import { CartPanel } from "./cart-panel";
import { refusalOf, ToolCall } from "./trace";
import type { Output } from "./types";

const EXAMPLES = [
  ["🌶️", "Something spicy under ₹300"],
  ["🍛", "Chicken biryani for two"],
  ["🍨", "A dessert under ₹150"],
  ["🛵", "Where is my order?"],
];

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
};

/** A model may call a tool twice in one reply; only the last result of each kind gets a card. */
function cardsToShow(message: UIMessage): Set<string> {
  const last = new Map<string, string>();
  for (const part of message.parts) {
    if (succeeded(part) && CARD_OF[part.toolName]) last.set(CARD_OF[part.toolName]!, part.toolCallId);
  }
  return new Set(last.values());
}

function Card({ part, ask }: { part: DynamicToolUIPart & { state: "output-available" }; ask: (text: string) => void }) {
  switch (CARD_OF[part.toolName]) {
    case "search":
      return <SearchResults result={part.output as Output<"search_restaurants">} ask={ask} />;
    case "menu":
      return <Menu menu={part.output as Output<"get_menu">} ask={ask} />;
    case "preview":
      return <Preview preview={part.output as Output<"preview_order">} />;
    default:
      return <OrderStatus initial={part.output as Output<"track_order">} />;
  }
}

const errorText = (error: Error) => {
  try {
    return (JSON.parse(error.message) as { error: string }).error;
  } catch {
    return error.message;
  }
};

export function Chat({ name }: { name: string }) {
  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const pending = busy ? null : pendingPreview(messages);

  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length;

  // Follow the conversation, unless the reader has scrolled up.
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages, status, pending]);

  function send(text: string) {
    if (!text.trim() || busy) return;
    following.current = true;
    void sendMessage({ text });
    setInput("");
  }

  const lastPart = messages.at(-1)?.parts.at(-1);
  const thinking = busy && !(lastPart?.type === "text" && lastPart.text);

  return (
    <div className="genie">
      <section className="thread">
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
                <h1>What are you craving, {name}?</h1>
                <p className="muted">Say it in your own words. Your diet and allergies are already applied.</p>
                <div className="examples">
                  {EXAMPLES.map(([icon, example]) => (
                    <button key={example} type="button" onClick={() => send(example!)}>
                      <span aria-hidden="true">{icon}</span>
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message) => {
              const cards = cardsToShow(message);
              return (
                <div key={message.id} className={`message ${message.role}`}>
                  {message.parts.map((part, i) => {
                    if (part.type === "text") return part.text && <p key={i}>{part.text}</p>;
                    if (part.type !== "dynamic-tool") return null;
                    return (
                      <div key={part.toolCallId} className="step">
                        <ToolCall part={part} />
                        {succeeded(part) && cards.has(part.toolCallId) && <Card part={part} ask={send} />}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {thinking && (
              <p className="typing" role="status" aria-label="Genie is thinking">
                <i /> <i /> <i />
              </p>
            )}
            {error && <p className="notice" role="alert">{errorText(error)}</p>}
          </div>
        </div>

        <div className="dock column">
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
            {busy ? (
              <button type="button" className="secondary" onClick={() => void stop()}>Stop</button>
            ) : (
              <button type="submit" disabled={!input.trim()}>Send</button>
            )}
          </form>
        </div>
      </section>
      <CartPanel version={finishedTools} />
    </div>
  );
}
