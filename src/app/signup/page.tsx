import Link from "next/link";
import { ActionForm } from "../action-form";
import { signup } from "../actions";
import { ProfileFields } from "../profile-fields";

export default function SignupPage() {
  return (
    <>
      <h1>Create your Twiggy account</h1>
      <ActionForm action={signup} submitLabel="Sign up">
        <label>Name<input name="name" required autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
        <ProfileFields />
      </ActionForm>
      <p>Have an account? <Link href="/login">Log in</Link></p>
    </>
  );
}
