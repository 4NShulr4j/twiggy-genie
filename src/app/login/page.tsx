import Link from "next/link";
import { ActionForm } from "../action-form";
import { login } from "../actions";

export default function LoginPage() {
  return (
    <>
      <h1>Log in to Twiggy</h1>
      <ActionForm action={login} submitLabel="Log in">
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
      </ActionForm>
      <p>New here? <Link href="/signup">Create an account</Link></p>
    </>
  );
}
