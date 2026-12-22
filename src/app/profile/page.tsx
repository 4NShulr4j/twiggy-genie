import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { ActionForm } from "../action-form";
import { logout, saveProfile } from "../actions";
import { ProfileFields } from "../profile-fields";
import { McpToken } from "./mcp-token";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <>
      <h1>Hi, {user.name}</h1>
      <p>
        {user.email} · <Link href="/genie">Order with Genie</Link>
      </p>
      <ActionForm action={saveProfile} submitLabel="Save profile">
        <ProfileFields values={user.profile} />
      </ActionForm>
      <McpToken />
      <form action={logout}>
        <button type="submit">Log out</button>
      </form>
    </>
  );
}
