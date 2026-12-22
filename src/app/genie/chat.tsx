"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useState, type SubmitEvent } from "react";
import { CartPanel } from "./cart-panel";
import { refusalOf, ToolCall } from "./trace";

const EXAMPLES = ["Something spicy under ₹300 in 30 minutes", "Chicken biryani for two", "Where is my order?"];

/** True while a preview is waiting for the user's answer. Only shows a button: the server enforces the rule. */
function awaitingYes(messages: UIMessage[]) {
  let waiting = false;
  for (const part of messages.flatMap((m) => m.parts)) {
    if (part.type !== "dynamic-tool" || part.state !== "output-available" || refusalOf(part)) continue;
    if (part.toolName === "preview_order") waiting = true;
    if (["add_to_cart", "update_cart", "place_order"].includes(part.toolName)) waiting = false;
  }
  return waiting;
}

const errorText = (error: Error) => {
  try {
    return (JSON.parse(error.message) as { error: string }).error;
  } catch {
    return error.message;
  }
};

export function Chat() {
  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";

  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length;

  function send(text: string) {
    if (!text.trim() || busy) return;
    void sendMessage({ text });
    setInput("");
  }

  return (
    <div className="genie">
      <section>
        <div className="messages">
          {messages.length === 0 &&
            EXAMPLES.map((example) => (
              <button key={example} type="button" className="example" onClick={() => send(example)}>
                {example}
              </button>
            ))}
          {messages.map((message) => (
            <div key={message.id} className={`message ${message.role}`}>
              {message.parts.map((part, i) =>
                part.type === "text" ? (
                  <p key={i}>{part.text}</p>
                ) : part.type === "dynamic-tool" ? (
                  <ToolCall key={part.toolCallId} part={part} />
                ) : null,
              )}
            </div>
          ))}
          {status === "submitted" && <p role="status">Thinking…</p>}
          {error && <p className="error" role="alert">{errorText(error)}</p>}
        </div>

        {!busy && awaitingYes(messages) && (
          <button type="button" onClick={() => send("yes")}>
            Yes, place the order
          </button>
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
          {busy ? <button type="button" onClick={() => void stop()}>Stop</button> : <button type="submit">Send</button>}
        </form>
      </section>
      <CartPanel version={finishedTools} />
    </div>
  );
}
