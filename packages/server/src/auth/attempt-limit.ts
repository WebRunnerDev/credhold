import { inArray, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { attempts } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { serverKey } from "./server-keys";

declare global {
  interface Env {
    /** How many attempts may come at once. */
    RATE_LIMIT_BURST?: string | number;
    /** How long it takes to get one of them back. */
    RATE_LIMIT_SECONDS?: string | number;
  }
}

// Slows down the guessing of passwords and codes. As in Vaultwarden 1.38.0 (src/ratelimit.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0, there is a burst of attempts and
// then one per period, with the same defaults. Unlike there, only wrong guesses are used up, and
// emails count as well as addresses:
//
// - An address that has used up its attempts is refused, whatever the email.
// - An email that has used up its attempts is not refused, or a stranger could lock its owner out.
//   Instead, each address may be wrong about it only once per period. The owner's address has not
//   been, so the right password still gets in.
//
// An unknown email is treated the same, so a refusal does not tell whether there is an account.

const DEFAULT_BURST = 10;
const DEFAULT_SECONDS = 60;

function readSetting(env: Env, name: "RATE_LIMIT_BURST" | "RATE_LIMIT_SECONDS", usual: number) {
  const value = Number(env[name] ?? usual);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} is not a positive integer`);
  return value;
}

const readLimit = (env: Env) => {
  const burst = readSetting(env, "RATE_LIMIT_BURST", DEFAULT_BURST);
  const seconds = readSetting(env, "RATE_LIMIT_SECONDS", DEFAULT_SECONDS);
  const now = Date.now();
  const period = seconds * 1000;
  // A row is the time when all its attempts are back. The burst is used up when that is further
  // away than this.
  return { seconds, now, period, usedUpAfter: now + (burst - 1) * period };
};

/** A wrong password or code, as opposed to any other refusal: only these are counted. */
export class WrongGuess extends ProtocolError {}

// Not status 429, which Vaultwarden answers with: at sign-in the Android app takes that for a server
// that is not Bitwarden's, and says so. It and every other client show the message of a 400.
const refuse = (seconds: number): never => {
  throw new ProtocolError(
    `Too many attempts. Try again in ${seconds} seconds.`,
    400,
    "too_many_attempts",
  );
};

/** An address has few enough values to find it by its plain hash, so the key is a secret of ours. */
async function hashKeys(env: Env, ...subjects: string[][]): Promise<string[]> {
  const key = await serverKey(env, "attempt limit");
  return Promise.all(
    subjects.map(async (subject) => {
      const text = new TextEncoder().encode(JSON.stringify(subject));
      return Buffer.from(await crypto.subtle.sign("HMAC", key, text)).toString("base64");
    }),
  );
}

/**
 * Counts a request that makes no guess but should not come in great numbers from one address. Every
 * one is used up, unlike a guess, and apart from those.
 */
export async function limitRequests(env: Env, kind: "registration", address: string) {
  const { seconds, now, period, usedUpAfter } = readLimit(env);
  const [key = ""] = await hashKeys(env, [kind, address]);
  const taken = await drizzle(env.DB)
    .insert(attempts)
    .values({ key, forgottenAt: new Date(now + period) })
    .onConflictDoUpdate({
      target: attempts.key,
      set: { forgottenAt: sql`max(${attempts.forgottenAt}, ${now}) + ${period}` },
      setWhere: lte(attempts.forgottenAt, new Date(usedUpAfter)),
    })
    .returning({ key: attempts.key });
  if (taken.length === 0) refuse(seconds);
}

interface Guesser {
  email: string;
  address: string;
}

/**
 * Makes a guess at a password or a code unless there have been too many wrong ones. The attempt is
 * taken before the guess and given back if it was not wrong: among requests sent at once, no more get
 * to guess than there are attempts left.
 */
export async function limitGuesses<Result>(
  env: Env,
  { email, address }: Guesser,
  guess: () => Promise<Result>,
): Promise<Result> {
  const { seconds, now, period, usedUpAfter } = readLimit(env);
  const [byAddress = "", byEmail = "", byBoth = ""] = await hashKeys(
    env,
    ["address", address],
    ["email", email],
    ["email and address", email, address],
  );
  const db = drizzle(env.DB);

  const isLaterThan = (key: string, time: number) =>
    sql`exists (select 1 from ${attempts} where key = ${key} and forgotten_at > ${time})`;
  // One statement, so that no other request comes between the check and the write.
  const taken = await db
    .insert(attempts)
    .select(
      sql`select value, ${now + period} from json_each(${JSON.stringify([byAddress, byBoth])})
        where not ${isLaterThan(byAddress, usedUpAfter)}
        and not (${isLaterThan(byEmail, usedUpAfter)} and ${isLaterThan(byBoth, now)})`,
    )
    .onConflictDoUpdate({
      target: attempts.key,
      set: {
        // For the two together only the last wrong guess matters.
        forgottenAt: sql`case ${attempts.key} when ${byBoth} then ${now + period}
          else max(${attempts.forgottenAt}, ${now}) + ${period} end`,
      },
    })
    .returning({ key: attempts.key });
  if (taken.length === 0) return refuse(seconds);

  try {
    const result = await guess();
    await giveBack();
    return result;
  } catch (error) {
    await (error instanceof WrongGuess ? countForEmail() : giveBack());
    throw error;
  }

  function giveBack() {
    return db
      .update(attempts)
      .set({ forgottenAt: sql`${attempts.forgottenAt} - ${period}` })
      .where(inArray(attempts.key, [byAddress, byBoth]));
  }

  /** No further than the whole burst: the email is back to normal soon after the guessing ends. */
  function countForEmail() {
    return db
      .insert(attempts)
      .values({ key: byEmail, forgottenAt: new Date(now + period) })
      .onConflictDoUpdate({
        target: attempts.key,
        set: {
          forgottenAt: sql`min(max(${attempts.forgottenAt}, ${now}), ${usedUpAfter}) + ${period}`,
        },
      });
  }
}
