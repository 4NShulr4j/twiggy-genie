import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { AppHeader } from "../app-header";
import { Chat } from "./chat";

export default async function GeniePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <div className="shell">
      <AppHeader profile={user.profile} current="genie" />
      <Chat userId={user.id} name={user.name.split(" ")[0]!} />
    </div>
  );
}
