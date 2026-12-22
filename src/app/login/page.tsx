import Link from "next/link";
import { ActionForm } from "../action-form";
import { login } from "../actions";
import { Brand } from "../brand";

export default function LoginPage() {
  return (
    <main className="card auth">
      <Brand />
      <h1>Log in</h1>
      <p className="muted">Order food by saying what you feel like.</p>
      <ActionForm action={login} submitLabel="Log in">
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
      </ActionForm>
      <p className="hint">
        Demo account: <code>demo@twiggy.test</code> / <code>twiggy-demo-1234</code>
      </p>
      <p>New here? <Link href="/signup">Create an account</Link></p>
    </main>
  );
}
