import { timingSafeEqual } from "node:crypto";

// Time-based codes by RFC 6238, with what every authenticator assumes when the QR code of the
// clients does not say otherwise: SHA-1, six digits, steps of 30 seconds.

const STEP_MS = 30_000;
const DIGITS = 6;
const SECRET_BYTES = 20;
/** Of steps before and after the current one, for a clock that is a little off. */
const TOLERANCE = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 without padding. The length in bits has to be a multiple of 5, as 160 is. */
export function encodeSecret(bytes: Uint8Array): string {
  const bits = Array.from(bytes, (byte) => byte.toString(2).padStart(8, "0")).join("");
  return bits.replace(/.{5}/g, (group) => ALPHABET.charAt(Number.parseInt(group, 2)));
}

export function decodeSecret(secret: string): Uint8Array<ArrayBuffer> {
  const bits = Array.from(secret, (letter) =>
    ALPHABET.indexOf(letter).toString(2).padStart(5, "0"),
  ).join("");
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2));
}

/** 160 random bits in Base32: a new secret of an authenticator, and as good for a recovery code. */
export const randomSecret = () =>
  encodeSecret(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));

/** What `randomSecret` returns. */
export const SECRET_FORMAT = /^[A-Z2-7]{32}$/;

export async function codeAt(secret: Uint8Array<ArrayBuffer>, step: number): Promise<string> {
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const algorithm = { name: "HMAC", hash: "SHA-1" };
  const key = await crypto.subtle.importKey("raw", secret, algorithm, false, ["sign"]);
  const mac = new DataView(await crypto.subtle.sign("HMAC", key, counter.buffer));
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  const number = mac.getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * The time step that the code belongs to, if it is near `now`. The caller must remember it and
 * refuse this step and those before it from then on. If the code is that of several steps, it is the
 * last of them, so that none is left for a second use.
 */
export async function stepOfCode(
  secret: Uint8Array<ArrayBuffer>,
  code: string,
  now: Date,
): Promise<number | undefined> {
  const given = Buffer.from(code);
  if (given.length !== DIGITS) return undefined;
  const current = Math.floor(now.getTime() / STEP_MS);
  let found: number | undefined;
  for (let step = current - TOLERANCE; step <= current + TOLERANCE; step++) {
    if (timingSafeEqual(given, Buffer.from(await codeAt(secret, step)))) found = step;
  }
  return found;
}
