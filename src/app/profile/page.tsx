import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { ActionForm } from "../action-form";
import { logout, saveProfile } from "../actions";
import { AppHeader } from "../app-header";
import { ProfileFields } from "../profile-fields";
import { McpToken } from "./mcp-token";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <>
      <AppHeader profile={user.profile} current="profile" />
      <main className="page">
        <section className="card">
          <h1>Hi, {user.name}</h1>
          <p className="muted">{user.email}</p>
          <ActionForm action={saveProfile} submitLabel="Save profile">
            <ProfileFields values={user.profile} />
          </ActionForm>
        </section>
        <section className="card">
          <McpToken />
        </section>
        <form action={logout}>
          <button type="submit" className="secondary">Log out</button>
        </form>
      </main>
    </>
  );
}
