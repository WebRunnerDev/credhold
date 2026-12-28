import { createHmac } from "node:crypto";
import { expect } from "vitest";
import { CLIENT_HASH } from "./accounts";
import { askForTokens, callApi, passwordForm } from "./sign-in";

export const START = Date.parse("2027-01-10T12:00:00Z");
export const STEP = 30_000;

/**
 * What an authenticator shows for the secret, `steps` away from the current time. Made apart from the
 * server's code, by RFC 4226, 5.3; test/totp.test.ts checks the server's by the vectors of RFC 6238.
 */
export const codeFor = (key: string, steps = 0) => {
  const bits = [...key]
    .map((letter) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2))
    .map((group) => group.padStart(5, "0"))
    .join("");
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(Date.now() / STEP) + steps, 4);
  const mac = createHmac("sha1", secret).update(counter).digest();
  const number = mac.readUInt32BE((mac.at(-1) ?? 0) & 15) & 0x7fffffff;
  return String(number).slice(-6).padStart(6, "0");
};

/** Some code that is not good now, whatever the secret. */
export const wrongCode = (key: string) => {
  const good = [-1, 0, 1].map((steps) => codeFor(key, steps));
  return ["000000", "111111", "222222", "333333"].find((code) => !good.includes(code)) ?? "";
};

export interface Setup {
  authenticator: { enabled: boolean; key: string };
  userVerificationToken: string;
}

const confirmed = { masterPasswordHash: CLIENT_HASH };

const succeed = async <Answer>(response: Promise<Response>): Promise<Answer> => {
  expect((await response).status).toBe(200);
  return (await response).json();
};

export const getAuthenticator = (sessionToken: string) =>
  succeed<Setup>(callApi("/api/two-factor/get-authenticator", sessionToken, confirmed));

export const getRecoveryCode = async (sessionToken: string) =>
  (
    await succeed<{ code: string | null }>(
      callApi("/api/two-factor/get-recover", sessionToken, confirmed),
    )
  ).code;

export const enable = (
  sessionToken: string,
  { authenticator: { key }, userVerificationToken }: Setup,
  token = codeFor(key),
) =>
  callApi(
    "/api/two-factor/authenticator",
    sessionToken,
    { token, key, userVerificationToken },
    "PUT",
  );

export const disable = async (sessionToken: string, setup?: Setup) => {
  const { authenticator, userVerificationToken } = setup ?? (await getAuthenticator(sessionToken));
  const body = { key: authenticator.key, userVerificationToken };
  return callApi("/api/two-factor/authenticator", sessionToken, body, "DELETE");
};

/** Turns TOTP on and returns the secret. The code of the current step is used up by it. */
export const turnOn = async (sessionToken: string): Promise<string> => {
  const setup = await getAuthenticator(sessionToken);
  expect((await enable(sessionToken, setup)).status).toBe(200);
  return setup.authenticator.key;
};

/** The providers of the TwoFactorProviderType enum of the official clients. */
export const PROVIDER = { authenticator: "0", email: "1", remember: "5", recoveryCode: "8" };

/** Signs in with the second factor, as the clients add it to the form. */
export const signInWith = (
  twoFactorProvider: string,
  twoFactorToken: string,
  change: Record<string, string> = {},
) =>
  askForTokens({
    ...passwordForm,
    twoFactorToken,
    twoFactorProvider,
    twoFactorRemember: "0",
    ...change,
  });
