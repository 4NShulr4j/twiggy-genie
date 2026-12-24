"use client";

import { useEffect, useState } from "react";
import type { Output } from "./types";

type Cart = Output<"view_cart">;

/** Reads the same cart the agent writes to. `version` changes whenever a tool finishes. */
export function CartPanel({
  version,
  setQuantity,
  review,
}: {
  version: number;
  review?: () => void;
  setQuantity: (dishId: string, quantity: number) => void;
}) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [open, setOpen] = useState(false); // only matters on narrow screens

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/cart", { signal: abort.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((next) => next && setCart(next))
      .catch(() => {});
    return () => abort.abort();
  }, [version]);

  const items = cart?.items ?? [];
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const used = cart ? Math.min(100, (cart.total / cart.budget) * 100) : 0;

  return (
    <aside className={`cart ${open ? "open" : ""}`} aria-live="polite">
      <button type="button" className="cart-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>🛒 Cart{count > 0 && ` · ${count} item${count > 1 ? "s" : ""}`}</span>
        <strong key={cart?.total} className="bump">{count > 0 ? `₹${cart!.total}` : "Empty"}</strong>
      </button>
      <div className="cart-body">
        <h2>Your cart</h2>
        {!cart || items.length === 0 ? (
          <p className="muted">Nothing yet. Ask Genie for something tasty.</p>
        ) : (
          <>
            <p className="muted">{cart.restaurant_name}</p>
            <dl className="lines">
              {items.map((item) => (
                <div key={item.dish_id}>
                  <dt>
                    {item.name}
                    <span className="stepper">
                      <button
                        type="button"
                        onClick={() => setQuantity(item.dish_id, item.quantity - 1)}
                        aria-label={item.quantity === 1 ? `Remove ${item.name}` : `One less ${item.name}`}
                      >
                        −
                      </button>
                      <span>{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity(item.dish_id, item.quantity + 1)}
                        aria-label={`One more ${item.name}`}
                      >
                        +
                      </button>
                    </span>
                  </dt>
                  <dd>₹{item.line_total}</dd>
                </div>
              ))}
              <div className="total">
                <dt>Total</dt>
                <dd key={cart.total} className="bump">
                  ₹{cart.total}
                </dd>
              </div>
            </dl>
            <div className={`meter ${cart.over_budget ? "over" : ""}`} aria-hidden="true">
              <span style={{ width: `${used}%` }} />
            </div>
            <p className="muted">
              {cart.over_budget ? `Over your ₹${cart.budget} budget` : `₹${cart.budget - cart.total} left in your budget`}
              {cart.eta_minutes !== null && ` · about ${cart.eta_minutes} min`}
            </p>
            {cart.problems.map((problem) => (
              <p key={problem} className="notice">
                {problem}
              </p>
            ))}
            {cart.problems.length === 0 && (
              <button
                type="button"
                className="review"
                disabled={!review}
                onClick={() => {
                  setOpen(false);
                  review?.();
                }}
              >
                Review order
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
