/**
 * Example requests for the welcome screen, chosen by the time of day in India, where every
 * delivery city is. None names a meat, so they suit any diet.
 */
export type MealIdeas = { greeting: string; examples: [icon: string, text: string][] };

// Each entry starts at its hour and lasts until the next one; before 5 it is still late night.
const MEALS: (MealIdeas & { from: number })[] = [
  { from: 5, greeting: "Good morning", examples: [["🥞", "A South Indian breakfast"], ["🥗", "Something healthy under ₹200"], ["⚡", "Breakfast in 30 minutes"]] },
  { from: 11, greeting: "Lunch time", examples: [["🍛", "A filling lunch under ₹300"], ["🌶️", "Something spicy for lunch"], ["⚡", "Lunch in 30 minutes"]] },
  { from: 16, greeting: "Snack time", examples: [["🥙", "Street food under ₹150"], ["🍨", "Something sweet"], ["🥡", "A Chinese snack"]] },
  { from: 19, greeting: "Dinner time", examples: [["🍲", "North Indian dinner for two"], ["🌶️", "Something spicy under ₹300"], ["🍨", "A dessert under ₹150"]] },
  { from: 23, greeting: "Late night hunger", examples: [["🌙", "Something light under ₹200"], ["⚡", "Food in 30 minutes"], ["🍨", "Something sweet"]] },
];

const hourInIndia = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" });

export function mealIdeas(now: Date): MealIdeas {
  const hour = Number(hourInIndia.format(now));
  const { greeting, examples } = MEALS.findLast((meal) => hour >= meal.from) ?? MEALS.at(-1)!;
  return { greeting, examples: [...examples, ["🛵", "Where is my order?"]] };
}
