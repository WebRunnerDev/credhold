import { describe, expect, it } from "vitest";
import { loadCrypto, type PasswordOptions } from "./index";

const crypto = await loadCrypto();
const all: PasswordOptions = {
  length: 20,
  hasUppercase: true,
  hasLowercase: true,
  hasDigits: true,
  hasSymbols: true,
  hasNoLookalikes: false,
};
const many = (options: PasswordOptions) =>
  Array.from({ length: 200 }, () => crypto.generatePassword(options).password);

describe("a generated password", () => {
  it("has the length asked for and a character of every set, each time anew", () => {
    for (const length of [8, 20, 64]) {
      const passwords = many({ ...all, length });
      for (const password of passwords) {
        expect(password).toHaveLength(length);
        for (const set of [/[A-Z]/, /[a-z]/, /[0-9]/, /[!@#$%^&*]/]) expect(password).toMatch(set);
      }
      expect(new Set(passwords).size).toBe(passwords.length);
    }
  });

  it("has nothing of a set that is turned off, and no lookalikes if they are not wanted", () => {
    const onlyDigits = { hasUppercase: false, hasLowercase: false, hasSymbols: false };
    expect(many({ ...all, ...onlyDigits }).join("")).toMatch(/^[0-9]+$/);
    expect(many(all).join("")).toMatch(/[O0Il1]/);
    expect(many({ ...all, hasNoLookalikes: true }).join("")).not.toMatch(/[O0Il1]/);
  });

  it("uses every character about equally often", () => {
    const options = { ...all, length: 64, hasUppercase: false, hasLowercase: false };
    const text = many({ ...options, hasSymbols: false }).join("");
    const counts = Array.from({ length: 10 }, (_, digit) => text.split(String(digit)).length - 1);
    // 12800 characters, so 1280 of each: seven standard deviations are 238.
    for (const count of counts) expect(Math.abs(count - text.length / 10)).toBeLessThan(238);
  });

  it("is told with its strength in bits", () => {
    expect(crypto.generatePassword(all).bits).toBe(122);
    expect(crypto.generatePassword({ ...all, hasNoLookalikes: true }).bits).toBe(120);
    const digits = { ...all, length: 10, hasUppercase: false, hasLowercase: false };
    expect(crypto.generatePassword({ ...digits, hasSymbols: false }).bits).toBe(33);
  });

  it("cannot be made of nothing", () => {
    const nothing = { hasUppercase: false, hasLowercase: false, hasDigits: false };
    expect(() => crypto.generatePassword({ ...all, ...nothing, hasSymbols: false })).toThrow(
      "No character set",
    );
  });
});
