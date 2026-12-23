import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  accountKeys,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  sameKdf,
  userAsymmetricKeys,
} from "./account-data";
import { emailAllowlist, users } from "./db/schema";
import { hashPassword } from "./password-hash";
import { ProtocolError, readBody } from "./protocol";

declare global {
  interface Env {
    /** "open" lets anyone register. Anything else, or nothing, means by the email allowlist. */
    REGISTRATION?: string;
  }
}

// The answers and the texts of the errors follow Vaultwarden 1.38.0 (src/api/identity.rs,
// src/api/core/accounts.rs), https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.
// The Android app looks for "expired" in the second text to offer a new start.
const NOT_ALLOWED = "Registration not allowed or user already exists";
const EXPIRED =
  "Expired link. Please restart registration or try logging in. You may already have an account";

/** The keys of an account take about 15 KB. Far below the 2 MB that D1 lets a row have. */
const MAX_BODY_BYTES = 256 * 1024;

/** Trimmed and in lowercase, as the clients turn it into the salt. */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(256)
  .regex(/^[^\s@]+@[^\s@]+$/, "Not an email address");

const startRequest = z.object({ email, name: z.string().max(50).nullish() });

const clickedRequest = z.object({ email, emailVerificationToken: z.string() });

// The one format that current clients send, with the keys in either of two forms. The older one,
// with masterPasswordHash and kdf at the top level, is not supported.
const finishRequest = z
  .object({
    ...clickedRequest.shape,
    masterPasswordHint: z.string().trim().max(50).nullish(),
    masterPasswordAuthentication,
    masterPasswordUnlock,
    accountKeys: accountKeys.nullish(),
    userAsymmetricKeys: userAsymmetricKeys.nullish(),
  })
  .transform((request, check) => {
    const { masterPasswordAuthentication: authentication, masterPasswordUnlock: unlock } = request;
    // Clients derive both from one password, and sign-in gives them only one KDF and salt.
    if (!sameKdf(authentication.kdf, unlock.kdf)) {
      check.addIssue("The KDF of the password hash and of the user key must be the same");
    }
    if (authentication.salt !== request.email || unlock.salt !== request.email) {
      check.addIssue("The salt must be the email");
    }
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

function readToken(token: string, expectedEmail: string): Start {
  try {
    const start = startRequest.parse(JSON.parse(Buffer.from(token, "base64url").toString()));
    if (start.email === expectedEmail) return start;
  } catch {
    // Not a token of ours.
  }
  throw new ProtocolError(EXPIRED);
}

async function checkAllowed(env: Env, address: string): Promise<void> {
  if (env.REGISTRATION === "open") return;
  const listed = await drizzle(env.DB)
    .select()
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, address))
    .get();
  if (!listed) throw new ProtocolError(NOT_ALLOWED);
}

/** The three steps of registration. Only the last one tells that an email is already registered. */
export const registration = new Hono<{ Bindings: Env }>();

registration.use(
  bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: () => {
      throw new ProtocolError("The request is too large", 413);
    },
  }),
);

registration.post("/send-verification-email", async (c) => {
  const start = await readBody(c, startRequest);
  await checkAllowed(c.env, start.email);
  const token = writeToken(start);
  // The iOS app does not ask for JSON and would take the quotes as a part of the token.
  return c.req.header("Accept")?.includes("application/json") ? c.json(token) : c.text(token);
});

registration.post("/verification-email-clicked", async (c) => {
  const request = await readBody(c, clickedRequest);
  readToken(request.emailVerificationToken, request.email);
  return c.body(null, 200);
});

registration.post("/finish", async (c) => {
  const request = await readBody(c, finishRequest);
  const { name } = readToken(request.emailVerificationToken, request.email);
  await checkAllowed(c.env, request.email);

  const { masterPasswordAuthenticationHash } = request.masterPasswordAuthentication;
  const created = await drizzle(c.env.DB)
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      email: request.email,
      name,
      masterPasswordHint: request.masterPasswordHint || null,
      ...(await hashPassword(masterPasswordAuthenticationHash)),
      masterPasswordUnlock: request.masterPasswordUnlock,
      accountKeys: request.accountKeys,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (created.length === 0) throw new ProtocolError(NOT_ALLOWED);
  return c.json({ object: "registerFinish" });
});
