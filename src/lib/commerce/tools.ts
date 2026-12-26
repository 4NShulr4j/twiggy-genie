/**
 * Every operation, defined once: name, typed input, typed output and handler.
 * The MCP server and the REST API are both thin layers over this list.
 * The user always comes from authentication, never from a tool's input.
 */
import { z } from "zod";
import type { Db } from "../../db/client";
import { ORDER_STATUSES, VEG_TYPES } from "../domain";
import { addToCart, updateCart, viewCart } from "./cart";
import { getMenu, searchRestaurants } from "./catalogue";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "./orders";
import { MAX_QUANTITY } from "./rules";

// ---------- Output shapes ----------

const dish = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number().describe("Rupees"),
  veg_type: z.enum(VEG_TYPES),
  spice_level: z.number().describe("0 (mild) to 5 (very hot)"),
  rating: z.number(),
  eta_minutes: z.number().nullable().describe("Preparation plus travel to the user"),
});

const blocked = { dish_id: z.string(), name: z.string(), reason: z.string() };

const line = z.object({
  dish_id: z.string(),
  name: z.string(),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
});

const cart = z.object({
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  items: z.array(line),
  total: z.number(),
  eta_minutes: z.number().nullable(),
  budget: z.number(),
  over_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
  problems: z.array(z.string()).describe("Reasons the cart can't be ordered as it is"),
});

const preview = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant_name: z.string(),
  items: z.array(line),
  total: z.number(),
  delivery_address: z.string(),
  eta_minutes: z.number(),
  over_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
});

const order = z.object({
  order_id: z.string(),
  status: z.enum(ORDER_STATUSES),
  restaurant_name: z.string(),
  items: z.array(line),
  total: z.number(),
  delivery_address: z.string(),
  placed_at: z.string(),
  eta_minutes: z.number(),
  minutes_remaining: z.number(),
  can_cancel: z.boolean(),
});

// ---------- Tools ----------

export type AnyTool = Tool<z.ZodObject, z.ZodObject>;

type Tool<I extends z.ZodObject, O extends z.ZodObject> = {
  title: string;
  description: string;
  input: I;
  output: O;
  /** Hints to MCP clients, which use them to decide when to ask the user. */
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean };
  run: (db: Db, userId: string, input: z.output<I>) => Promise<z.input<O>>;
};

const tool = <I extends z.ZodObject, O extends z.ZodObject>(definition: Tool<I, O>) => definition;

const rupees = z.number().positive();
const spice = z.number().int().min(0).max(5);

export const tools = {
  search_restaurants: tool({
    title: "Search restaurants and dishes",
    description:
      "Find open restaurants that deliver to the user, with matching dishes. Results already exclude " +
      "anything that breaks the user's diet or allergies. All filters are optional; combine them to " +
      "answer in one call.",
    input: z.object({
      query: z.string().max(100).optional().describe("Words from a dish name, e.g. 'chicken biryani'"),
      restaurant_name: z.string().max(100).optional().describe("When the user names a restaurant"),
      cuisine: z.string().max(50).optional().describe(
        "South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts or Seafood",
      ),
      veg_only: z.boolean().optional(),
      max_price: rupees.optional().describe("Highest price per dish, in rupees"),
      min_spice_level: spice.optional().describe("Use 4 for 'spicy'"),
      max_spice_level: spice.optional(),
      min_rating: z.number().min(0).max(5).optional().describe("Restaurant rating"),
      max_eta_minutes: z.number().positive().optional().describe("Latest acceptable delivery time"),
      limit: z.number().int().min(1).max(20).optional(),
    }),
    output: z.object({
      delivery_city: z.string(),
      total_restaurants: z.number(),
      restaurants: z.array(z.object({
        restaurant_id: z.string(),
        name: z.string(),
        cuisine: z.string(),
        rating: z.number(),
        distance_km: z.number(),
        matching_dish_count: z.number(),
        dishes: z.array(dish),
      })),
      excluded_count: z.number().describe("Dishes matching the query that this user must not have"),
      excluded_examples: z.array(z.object({ ...blocked, restaurant_id: z.string() })),
    }),
    annotations: { readOnlyHint: true },
    run: searchRestaurants,
  }),

  get_menu: tool({
    title: "Get a restaurant's menu",
    description: "The menu, split into dishes this user can have and dishes they can't, with the reason.",
    input: z.object({ restaurant_id: z.string().describe("e.g. R001") }),
    output: z.object({
      restaurant_id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      city: z.string(),
      rating: z.number(),
      is_open: z.boolean(),
      open_hours: z.string(),
      delivers_to_you: z.boolean(),
      dishes: z.array(dish),
      unavailable_to_you: z.array(z.object(blocked)),
    }),
    annotations: { readOnlyHint: true },
    run: (db, userId, { restaurant_id }) => getMenu(db, userId, restaurant_id),
  }),

  add_to_cart: tool({
    title: "Add a dish to the cart",
    description:
      "Adds to the quantity already in the cart. A cart holds one restaurant; set replace_cart only " +
      "after the user agrees to drop the current items.",
    input: z.object({
      dish_id: z.string().describe("e.g. D0001"),
      quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
      replace_cart: z.boolean().default(false),
    }),
    output: cart,
    annotations: {},
    run: addToCart,
  }),

  update_cart: tool({
    title: "Change or remove a cart line",
    description: "Sets a dish in the cart to an exact quantity. Use 0 to remove it.",
    input: z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(MAX_QUANTITY) }),
    output: cart,
    annotations: {},
    run: updateCart,
  }),

  view_cart: tool({
    title: "View the cart",
    description: "Current items, total, delivery time and any problems.",
    input: z.object({}),
    output: cart,
    annotations: { readOnlyHint: true },
    run: viewCart,
  }),

  preview_order: tool({
    title: "Preview the order",
    description:
      "Returns the exact order and a confirmation_id. Show the items, total, address and ETA to the " +
      "user and wait for them to say yes before calling place_order. If over_budget is true, tell the " +
      "user the total is above their budget before asking.",
    input: z.object({
      delivery_address: z
        .string()
        .trim()
        .min(5)
        .max(300)
        .optional()
        .describe("Only for this order, when the user asks to send it somewhere else. Leave out for their own address."),
    }),
    output: preview,
    annotations: {},
    run: previewOrder,
  }),

  place_order: tool({
    title: "Place the order",
    description:
      "Places a previewed order. Call only after the user has explicitly approved that preview. " +
      "Orders above ₹2,000 also need confirm_high_value, after the user approves the amount.",
    input: z.object({
      confirmation_id: z.string().describe("From preview_order"),
      confirm_high_value: z.boolean().default(false),
    }),
    output: order,
    annotations: { destructiveHint: true },
    run: placeOrder,
  }),

  track_order: tool({
    title: "Track an order",
    description: "Status of an order. Leave order_id out for the most recent one.",
    input: z.object({ order_id: z.string().optional() }),
    output: order,
    annotations: { readOnlyHint: true },
    run: trackOrder,
  }),

  cancel_order: tool({
    title: "Cancel an order",
    description: "Only possible before the restaurant starts preparing it. Confirm with the user first.",
    input: z.object({ order_id: z.string() }),
    output: order,
    annotations: { destructiveHint: true },
    run: cancelOrder,
  }),
};
