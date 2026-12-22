"use client";

import { useEffect, useState } from "react";

type Cart = {
  restaurant_name: string | null;
  items: { dish_id: string; name: string; quantity: number; line_total: number }[];
  total: number;
  eta_minutes: number | null;
  budget: number;
  over_budget: boolean;
  problems: string[];
};

/** Reads the same cart the agent writes to. `version` changes whenever a tool finishes. */
export function CartPanel({ version }: { version: number }) {
  const [cart, setCart] = useState<Cart | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/cart", { signal: abort.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((next) => next && setCart(next))
      .catch(() => {});
    return () => abort.abort();
  }, [version]);

  return (
    <aside className="cart" aria-live="polite">
      <h2>Your cart</h2>
      {!cart?.items.length ? (
        <p>Empty</p>
      ) : (
        <>
          <p>
            <strong>{cart.restaurant_name}</strong>
          </p>
          <ul>
            {cart.items.map((item) => (
              <li key={item.dish_id}>
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span>₹{item.line_total}</span>
              </li>
            ))}
          </ul>
          <p>
            <strong>Total ₹{cart.total}</strong> · about {cart.eta_minutes} min
          </p>
          {cart.over_budget && <p className="error">Over your ₹{cart.budget} budget</p>}
          {cart.problems.map((problem) => (
            <p key={problem} className="error">
              {problem}
            </p>
          ))}
        </>
      )}
    </aside>
  );
}
