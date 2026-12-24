"use client";

import { useEffect, useState } from "react";
import type { ProfileChange } from "@/lib/users";
import { saveProfileChange } from "../actions";
import type { Output } from "./types";

type Dish = Output<"search_restaurants">["restaurants"][number]["dishes"][number];

const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/** The green / amber / brown square used on Indian food packaging and menus. */
const VegMark = ({ type }: { type: Dish["veg_type"] }) => (
  <span className={`vegmark ${type}`} role="img" aria-label={type === "nonveg" ? "non-vegetarian" : type} />
);

function DishRow({ dish, onAdd }: { dish: Dish; onAdd?: () => Promise<boolean> }) {
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), ADDED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [added]);

  return (
    <li className="dish">
      <VegMark type={dish.veg_type} />
      <div>
        <strong>{dish.name}</strong>
        <small>
          {rupees(dish.price)}
          {dish.eta_minutes !== null && ` · ${dish.eta_minutes} min`} · ★ {dish.rating}
          {dish.spice_level >= 3 && ` · ${dish.spice_level >= 4 ? "Spicy" : "Medium spicy"}`}
        </small>
      </div>
      {onAdd && (
        <button
          type="button"
          className="secondary small"
          onClick={async () => setAdded(await onAdd())}
          aria-label={`Add ${dish.name}`}
        >
          <span role="status">{added ? "Added ✓" : "Add"}</span>
        </button>
      )}
    </li>
  );
}

/** Puts a dish in the cart; false if it wasn't added. */
type Add = (dishId: string) => Promise<boolean>;

const ADDED_NOTE_MS = 2000;

export function SearchResults({ result, add }: { result: Output<"search_restaurants">; add?: Add }) {
  if (result.restaurants.length === 0) return null;
  return (
    <div className="results">
      {result.restaurants.slice(0, 3).map((r) => (
        <article key={r.restaurant_id} className="card">
          <header>
            <h3>{r.name}</h3>
            <span className="rating">★ {r.rating}</span>
          </header>
          <p className="muted">
            {r.cuisine} · {r.distance_km} km
          </p>
          <ul>
            {r.dishes.slice(0, 3).map((d) => (
              <DishRow key={d.dish_id} dish={d} onAdd={add && (() => add(d.dish_id))} />
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}

export function Menu({ menu, add }: { menu: Output<"get_menu">; add?: Add }) {
  const canOrder = menu.is_open && menu.delivers_to_you;
  return (
    <article className="card">
      <header>
        <h3>{menu.name}</h3>
        <span className="rating">★ {menu.rating}</span>
      </header>
      <p className="muted">
        {menu.cuisine} · {menu.open_hours}
        {!menu.is_open && " · Closed now"}
        {!menu.delivers_to_you && ` · Doesn't deliver to you`}
      </p>
      <ul className="scroll">
        {menu.dishes.map((d) => (
          <DishRow
            key={d.dish_id}
            dish={d}
            onAdd={canOrder && add ? () => add(d.dish_id) : undefined}
          />
        ))}
      </ul>
      {menu.unavailable_to_you.length > 0 && (
        <p className="muted">{menu.unavailable_to_you.length} dishes hidden because of your diet or allergies.</p>
      )}
    </article>
  );
}

function Lines({ items, total }: { items: Output<"view_cart">["items"]; total: number }) {
  return (
    <dl className="lines">
      {items.map((i) => (
        <div key={i.dish_id}>
          <dt>
            {i.quantity} × {i.name}
          </dt>
          <dd>{rupees(i.line_total)}</dd>
        </div>
      ))}
      <div className="total">
        <dt>Total</dt>
        <dd>{rupees(total)}</dd>
      </div>
    </dl>
  );
}

export function Preview({ preview }: { preview: Output<"preview_order"> }) {
  return (
    <article className="card receipt">
      <header>
        <h3>Check your order</h3>
        <span className="muted">about {preview.eta_minutes} min</span>
      </header>
      <p className="muted">
        {preview.restaurant_name} → {preview.delivery_address}
      </p>
      <Lines items={preview.items} total={preview.total} />
      {preview.requires_high_value_confirmation && (
        <p className="notice">Large order: above ₹2,000 you&apos;ll be asked to confirm a second time.</p>
      )}
      {preview.over_budget && <p className="notice">This is above your usual budget.</p>}
    </article>
  );
}

const STEPS = [
  ["PLACED", "Placed"],
  ["ACCEPTED", "Accepted"],
  ["PREPARING", "Preparing"],
  ["OUT_FOR_DELIVERY", "On the way"],
  ["DELIVERED", "Delivered"],
] as const;

const placedAt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

/** An order's progress. The server pushes each change until the order is finished. */
export function OrderStatus({ initial }: { initial: Output<"track_order"> }) {
  const [order, setOrder] = useState(initial);
  const finished = order.status === "DELIVERED" || order.status === "CANCELLED";

  useEffect(() => {
    if (finished) return;
    // EventSource reconnects by itself when the server ends a long stream.
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (event) => {
      const next = JSON.parse(event.data) as Output<"track_order">;
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") events.close();
    };
    return () => events.close();
  }, [initial.order_id, finished]);

  const [cancelError, setCancelError] = useState("");
  async function cancel() {
    if (!window.confirm(`Cancel the order from ${order.restaurant_name}?`)) return;
    setCancelError("");
    const res = await fetch(`/api/orders/${order.order_id}/cancel`, { method: "POST" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.ok) setOrder(body as Output<"track_order">);
    else setCancelError((body as { error?: string } | null)?.error ?? "Couldn't cancel. Try again.");
  }

  const reached = STEPS.findIndex(([status]) => status === order.status);
  return (
    <article className="card">
      <header>
        <h3>{order.status === "CANCELLED" ? "Order cancelled" : order.restaurant_name}</h3>
        {!finished && <span className="muted">{order.minutes_remaining} min left</span>}
      </header>
      {order.status !== "CANCELLED" && (
        <ol className={`steps ${finished ? "" : "live"}`}>
          {STEPS.map(([status, label], i) => (
            <li key={status} className={i <= reached ? "done" : ""} aria-current={i === reached ? "step" : undefined}>
              {label}
            </li>
          ))}
        </ol>
      )}
      <p className="muted" suppressHydrationWarning>
        {placedAt(order.placed_at)} → {order.delivery_address}
      </p>
      <Lines items={order.items} total={order.total} />
      {order.can_cancel && (
        <button type="button" className="secondary small" onClick={() => void cancel()}>
          Cancel order
        </button>
      )}
      {cancelError && <p className="notice" role="alert">{cancelError}</p>}
    </article>
  );
}

/** A change Genie suggests. Only the Save button applies it. */
export function ProfileChangeCard({ change, onSaved }: { change: ProfileChange; onSaved: () => void }) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");

  async function save() {
    setState("saving");
    setError("");
    const result = await saveProfileChange(change).catch(() => ({ error: "Couldn't save. Try again.", saved: false }));
    if (!result.saved) {
      setError(result.error ?? "");
      return setState("idle");
    }
    setState("saved");
    onSaved();
  }

  return (
    <article className="card receipt">
      <header>
        <h3>Update your profile?</h3>
      </header>
      {change.address !== undefined && <p>Deliver to: {change.address}</p>}
      {change.budget !== undefined && <p>Default budget: {rupees(change.budget)}</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <button type="button" disabled={state !== "idle"} onClick={() => void save()}>
        {state === "saved" ? "Saved ✓" : state === "saving" ? "Saving…" : "Save"}
      </button>
    </article>
  );
}
