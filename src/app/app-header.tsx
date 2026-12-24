import Link from "next/link";
import { DIET_LABELS, type Diet } from "@/lib/domain";
import { Brand } from "./brand";

type Profile = { city: string; diet: Diet; allergens: string[]; budget: number };

/** Top bar for signed-in pages. The chips show what Genie already knows about you. */
export function AppHeader({ profile, current }: { profile: Profile; current: "genie" | "orders" | "profile" }) {
  return (
    <header className="topbar">
      <Brand />
      <ul className="chips" aria-label="Your preferences">
        <li>📍 {profile.city}</li>
        <li>{DIET_LABELS[profile.diet]}</li>
        {profile.allergens.map((a) => (
          <li key={a} className="warn">
            No {a.replace("_", " ")}
          </li>
        ))}
        <li>Budget ₹{profile.budget}</li>
      </ul>
      <nav>
        <Link href="/genie" aria-current={current === "genie" ? "page" : undefined}>
          Chat
        </Link>
        <Link href="/orders" aria-current={current === "orders" ? "page" : undefined}>
          Orders
        </Link>
        <Link href="/profile" aria-current={current === "profile" ? "page" : undefined}>
          Profile
        </Link>
      </nav>
    </header>
  );
}
