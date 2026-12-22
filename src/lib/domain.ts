/** Shared vocabulary for the whole app. The values match the challenge dataset. */

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const DIET_LABELS: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;

export const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

/** City centres (mean of the dataset's restaurant coordinates), used as the delivery point. */
export const CITIES = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
} as const;
export type City = keyof typeof CITIES;

export const DEFAULT_BUDGET = 500;

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
};

export function parseCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  const exact = (Object.keys(CITIES) as City[]).find((c) => c.toLowerCase() === key);
  return exact ?? CITY_ALIASES[key] ?? null;
}

/**
 * Normalises "Peanuts" or "tree nut" to the dataset's spelling.
 * Returns null for anything unknown, so callers reject it: silently dropping an
 * allergy would be dangerous.
 */
export function parseAllergen(input: string): Allergen | null {
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const known = ALLERGENS as readonly string[];
  if (known.includes(key)) return key as Allergen;
  const singular = key.replace(/s$/, "");
  return known.includes(singular) ? (singular as Allergen) : null;
}
