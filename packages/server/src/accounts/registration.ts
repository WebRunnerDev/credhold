import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { hashPassword } from "../auth/password-hash";
import { emailAllowlist, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import {
  accountKeys,
  email,
  findMismatch,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  name,
  passwordHint,
  userAsymmetricKeys,
} from "./account-data";

declare global {
  interface Env {
    /** "open" lets anyone register. Anything else, or nothing, means by the email allowlist. */
    REGISTRATION?: string;
  }
}

// The texts of the errors follow Vaultwarden 1.38.0 (src/api/identity.rs, src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.
// The Android app looks for "expired" in the second text to offer a new start.
const NOT_ALLOWED = "Registration not allowed or user already exists";
const EXPIRED =
  "Expired link. Please restart registration or try logging in. You may already have an account";

export const startRequest = z.object({ email, name: name.nullish() });

export const clickedRequest = z.object({ email, emailVerificationToken: z.string() });

// The one format that current clients send, with the keys in either of two forms. The older one,
// with masterPasswordHash and kdf at the top level, is not supported.
export const finishRequest = z
  .object({
    ...clickedRequest.shape,
    masterPasswordHint: passwordHint.nullish(),
    masterPasswordAuthentication,
    masterPasswordUnlock,
    accountKeys: accountKeys.nullish(),
    userAsymmetricKeys: userAsymmetricKeys.nullish(),
  })
  .transform((request, check) => {
    const mismatch = findMismatch(
      request.masterPasswordAuthentication,
      request.masterPasswordUnlock,
      request.email,
    );
    if (mismatch) check.addIssue(mismatch);
    const keys = request.accountKeys ?? request.userAsymmetricKeys;
    if (!keys) {
      check.addIssue("The account keys are missing");
      return z.NEVER;
    }
    return { ...request, accountKeys: keys };
  });

type Start = z.infer<typeof startRequest>;

// The token carries the name to the last step, where clients do not send it. It is not signed: with
// no mail it proves nothing about the email, and anyone can get one for any address that may
// register. So the last step checks everything again and trusts nothing in it. A server that sends
// mail must sign it.
const writeToken = (start: Start) => Buffer.from(JSON.stringify(start)).toString("base64url");

/** What the token carries. Refuses one that is not for this email. */
export function readToken(token: string, expectedEmail: string): Start {
  try {
    const start = startRequest.parse(JSON.parse(Buffer.from(token, "base64url").toString()));
    if (start.email === expectedEmail) return start;
  } catch {
    // Not a token of ours.
  }
  throw new ProtocolError(EXPIRED);
}

/** Whether an account may have this email: on the allowlist, or any while registration is open. */
export async function isAllowed(env: Env, address: string): Promise<boolean> {
  if (env.REGISTRATION === "open") return true;
  const listed = await drizzle(env.DB)
    .select()
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, address))
    .get();
  return listed !== undefined;
}

async function checkAllowed(env: Env, address: string): Promise<void> {
  if (!(await isAllowed(env, address))) throw new ProtocolError(NOT_ALLOWED);
}

/** The token for the next steps. */
export async function startRegistration(env: Env, start: Start): Promise<string> {
  await checkAllowed(env, start.email);
  return writeToken(start);
}

export async function finishRegistration(
  env: Env,
  request: z.infer<typeof finishRequest>,
): Promise<void> {
  const { name } = readToken(request.emailVerificationToken, request.email);
  await checkAllowed(env, request.email);

  const { masterPasswordAuthenticationHash } = request.masterPasswordAuthentication;
  const now = new Date();
  const created = await drizzle(env.DB)
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      email: request.email,
      name,
      masterPasswordHint: request.masterPasswordHint || null,
      ...(await hashPassword(masterPasswordAuthenticationHash)),
      masterPasswordUnlock: request.masterPasswordUnlock,
      accountKeys: request.accountKeys,
      securityStamp: crypto.randomUUID(),
      createdAt: now,
      revisedAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (created.length === 0) throw new ProtocolError(NOT_ALLOWED);
}
