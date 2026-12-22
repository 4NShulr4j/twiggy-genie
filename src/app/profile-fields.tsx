import { ALLERGENS, CITIES, DEFAULT_BUDGET, DIETS, type Diet } from "@/lib/domain";

const DIET_LABELS: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

type Values = { address: string; city: string; diet: Diet; allergens: string[]; budget: number };

export function ProfileFields({ values }: { values?: Values }) {
  return (
    <>
      <label>
        Delivery address
        <input name="address" required defaultValue={values?.address} />
      </label>
      <label>
        City
        <select name="city" defaultValue={values?.city}>
          {Object.keys(CITIES).map((city) => <option key={city}>{city}</option>)}
        </select>
      </label>
      <label>
        Diet
        <select name="diet" defaultValue={values?.diet}>
          {DIETS.map((diet) => <option key={diet} value={diet}>{DIET_LABELS[diet]}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>Allergens</legend>
        {ALLERGENS.map((a) => (
          <label key={a} className="check">
            <input type="checkbox" name="allergens" value={a} defaultChecked={values?.allergens.includes(a)} />
            {a.replace("_", " ")}
          </label>
        ))}
      </fieldset>
      <label>
        Usual budget per order (₹)
        <input name="budget" type="number" min={1} required defaultValue={values?.budget ?? DEFAULT_BUDGET} />
      </label>
    </>
  );
}
