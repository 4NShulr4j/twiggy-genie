import Link from "next/link";
import { ActionForm } from "../action-form";
import { signup } from "../actions";
import { Brand } from "../brand";
import { ProfileFields } from "../profile-fields";

export default function SignupPage() {
  return (
    <main className="card auth">
      <Brand />
      <h1>Create your account</h1>
      <p className="muted">Genie uses your diet and allergies on every order.</p>
      <ActionForm action={signup} submitLabel="Sign up">
        <label>Name<input name="name" required autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
        <ProfileFields />
      </ActionForm>
      <p>Have an account? <Link href="/login">Log in</Link></p>
    </main>
  );
}
