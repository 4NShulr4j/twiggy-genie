import { ALLERGENS, CITIES, DEFAULT_BUDGET, DIET_LABELS, DIETS, type Diet } from "@/lib/domain";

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
      <fieldset>
        <legend>Diet</legend>
        {DIETS.map((diet) => (
          <label key={diet} className="chip">
            <input type="radio" name="diet" value={diet} required defaultChecked={diet === (values?.diet ?? "veg")} />
            {DIET_LABELS[diet]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        {ALLERGENS.map((a) => (
          <label key={a} className="chip">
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
