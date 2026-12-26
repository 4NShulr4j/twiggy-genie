import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { usualOrders } from "@/lib/commerce/usuals";
import { currentUser } from "@/lib/session";
import { AppHeader } from "../app-header";
import { Chat } from "./chat";
import { mealIdeas } from "./meal-ideas";

export default async function GeniePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const [usual] = await usualOrders(getDb(), user.id);

  return (
    <div className="shell">
      <AppHeader profile={user.profile} current="genie" />
      <Chat userId={user.id} name={user.name.split(" ")[0]!} usual={usual} ideas={mealIdeas(new Date())} />
    </div>
  );
}
