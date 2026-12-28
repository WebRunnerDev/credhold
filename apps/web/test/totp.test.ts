import { describe, expect, it } from "vitest";
import { codeAt, decodeSecret, encodeSecret, stepOfCode } from "../src/server/totp";

// RFC 6238, Appendix B, the rows for SHA-1. The RFC has eight digits, and authenticators show the
// last six of them: the code is a remainder of the same number.
const RFC_SECRET = new TextEncoder().encode("12345678901234567890");
const RFC_CODES = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
] as const;

it.each(RFC_CODES)("the code at the second %i is that of RFC 6238", async (second, code) => {
  expect(await codeAt(RFC_SECRET, Math.floor(second / 30))).toBe(code.slice(-6));
});

// The same secret in Base32, as `printf 12345678901234567890 | base32` writes it.
it("a secret is written in Base32, as an authenticator takes it", () => {
  const written = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  expect(encodeSecret(RFC_SECRET)).toBe(written);
  expect(decodeSecret(written)).toEqual(RFC_SECRET);
});

describe("the time step of a code", () => {
  // The first and the third row above are the middles of these.
  const at = (second: number) => new Date(second * 1000);

  it.each([
    ["the same step", 1111111111, 37037037],
    ["one step later", 1111111111 + 30, 37037037],
    ["one step earlier", 1111111111 - 30, 37037037],
    ["two steps later", 1111111111 + 60, undefined],
    ["two steps earlier", 1111111111 - 60, undefined],
  ])("is found, or not, at %s", async (_, second, step) => {
    expect(await stepOfCode(RFC_SECRET, "050471", at(second))).toBe(step);
  });

  it.each(["", "50471", "0504710", "05047a", "０５０４７１"])(
    "is not found for '%s'",
    async (code) => {
      expect(await stepOfCode(RFC_SECRET, code, at(1111111111))).toBeUndefined();
    },
  );
});
