"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { issueToken } from "@/lib/auth";
import { currentUser, endSession, startSession } from "@/lib/session";
import {
  changeProfile,
  checkLogin,
  loginSchema,
  profileChangeSchema,
  profileSchema,
  registerUser,
  signupSchema,
  updateProfile,
  type ProfileChange,
} from "@/lib/users";

export type FormState = { error?: string; saved?: boolean };

const fields = (form: FormData) => ({
  ...Object.fromEntries(form),
  allergens: form.getAll("allergens"),
});

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse(fields(form));
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const userId = await registerUser(getDb(), parsed.data);
  if (!userId) return { error: "That email is already registered." };
  await startSession(userId);
  redirect("/profile");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  const userId = parsed.success ? await checkLogin(getDb(), parsed.data) : null;
  if (!userId) return { error: "Wrong email or password." };
  await startSession(userId);
  redirect("/profile");
}

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const parsed = profileSchema.safeParse(fields(form));
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  await updateProfile(getDb(), user.id, parsed.data);
  return { saved: true };
}

/** The Save button on Genie's change card. */
export async function saveProfileChange(change: ProfileChange): Promise<FormState> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const parsed = profileChangeSchema.safeParse(change);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  await changeProfile(getDb(), user.id, parsed.data);
  return { saved: true };
}

export async function createMcpToken(): Promise<string> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return issueToken(getDb(), user.id, "api");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
