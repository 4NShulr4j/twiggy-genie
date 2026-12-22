import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { Chat } from "./chat";

export default async function GeniePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <>
      <h1>Twiggy Genie</h1>
      <p>
        Delivering to {user.profile.city} · <Link href="/profile">Profile</Link>
      </p>
      <Chat />
    </>
  );
}
