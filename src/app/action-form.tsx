"use client";

import { startTransition, useActionState, type ReactNode, type SubmitEvent } from "react";
import type { FormState } from "./actions";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
  children: ReactNode;
};

export function ActionForm({ action, submitLabel, children }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});

  // Submitting by hand stops React from clearing the fields after a validation error.
  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => dispatch(form));
  }

  return (
    <form action={dispatch} onSubmit={onSubmit}>
      {children}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.saved && <p role="status">Saved.</p>}
      <button type="submit" disabled={pending}>{pending ? "Please wait…" : submitLabel}</button>
    </form>
  );
}
