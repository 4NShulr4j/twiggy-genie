/** The business and safety rules, as pure functions. No database, no model. */
import type { Diet, ORDER_STATUSES } from "../domain";

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Above this many rupees, the user has to confirm a second time. */
export const HIGH_VALUE_LIMIT = 2000;
export const CONFIRMATION_TTL_MINUTES = 10;
export const MAX_QUANTITY = 50;

// ---------- Diet and allergens ----------

type DishFacts = { vegType: "veg" | "egg" | "nonveg"; jainFriendly: boolean; allergens: string[] };
type EaterFacts = { diet: Diet; allergens: string[] };

const DIET_ALLOWS: Record<Diet, (dish: DishFacts) => boolean> = {
  veg: (d) => d.vegType === "veg",
  jain: (d) => d.vegType === "veg" && d.jainFriendly,
  eggetarian: (d) => d.vegType !== "nonveg",
  nonveg: () => true,
};

/** Why this person must not be served this dish, or null if they may. */
export function blockReason(eater: EaterFacts, dish: DishFacts): string | null {
  const hits = dish.allergens.filter((a) => eater.allergens.includes(a));
  if (hits.length > 0) return `contains ${hits.join(", ")}, which you are allergic to`;
  if (!DIET_ALLOWS[eater.diet](dish)) return `is not allowed on a ${eater.diet} diet`;
  return null;
}

// ---------- Delivery time ----------

const MINUTES_PER_KM = 3; // about 20 km/h in city traffic

type Point = { lat: number; lng: number };

/** Great-circle distance (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const travelMinutes = (from: Point, to: Point) => Math.ceil(distanceKm(from, to) * MINUTES_PER_KM);

// ---------- Order lifecycle simulator ----------

/**
 * The status is worked out from the clock, so there is no background job to keep
 * alive (serverless hosts don't run one). Time is compressed: by default one
 * delivery minute lasts 10 real seconds.
 */
const secondsPerMinute = () => Number(process.env.SIM_SECONDS_PER_MINUTE) || 10;

// Each stage starts once this fraction of the delivery time has passed.
const STAGES: [number, OrderStatus][] = [
  [1, "DELIVERED"],
  [0.6, "OUT_FOR_DELIVERY"],
  [0.3, "PREPARING"],
  [0.1, "ACCEPTED"],
  [0, "PLACED"],
];

export function simulate(placedAt: Date, etaMinutes: number, now = new Date()) {
  const duration = etaMinutes * secondsPerMinute() * 1000;
  const fraction = Math.max(0, now.getTime() - placedAt.getTime()) / duration;
  const status = STAGES.find(([from]) => fraction >= from)![1];
  const minutesRemaining = Math.max(0, Math.ceil(etaMinutes * (1 - fraction)));
  return { status, minutesRemaining };
}

/** Once the kitchen has started cooking, it is too late. */
export const isCancellable = (status: OrderStatus) => status === "PLACED" || status === "ACCEPTED";
