import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageOf, register } from "./accounts";
import {
  codeFor,
  disable,
  enable,
  getAuthenticator,
  getRecoveryCode,
  PROVIDER,
  START,
  STEP,
  signInWith,
  turnOn,
  wrongCode,
} from "./authenticator";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, passwordForm, refresh, signIn, type Tokens } from "./sign-in";

const DAY = 24 * 60 * 60_000;
const OTHER_DEVICE = { deviceIdentifier: "0c1b7a52-1111-4222-8333-444455556666" };
const WRONG_PASSWORD = { password: "d3Jvbmc=" };

let token: string;
let key: string;

// Signed in, with TOTP on, and at a moment when no code has been used yet.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START - 10 * STEP });
  await env.DB.exec("DELETE FROM users");
  await register();
  token = (await signIn()).access_token;
  key = await turnOn(token);
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

const withCode = (code: string, change?: Record<string, string>) =>
  signInWith(PROVIDER.authenticator, code, change);

/** The answer by which every official client asks for a code. */
const expectAsked = async (response: Response) => {
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "invalid_grant",
    error_description: "Two factor required.",
    TwoFactorProviders: ["0"],
    TwoFactorProviders2: { "0": null },
    MasterPasswordPolicy: { Object: "masterPasswordPolicy" },
  });
};

/** Clients would ask for a code in silence if a refusal had TwoFactorProviders2 too. */
const expectRefused = async (response: Response) => {
  expect(response.status).toBe(400);
  expect(await response.clone().json()).not.toHaveProperty("TwoFactorProviders2");
  expect(await messageOf(response)).toBe("Two-step token is invalid. Try again.");
};

const expectSignedIn = async (response: Response): Promise<Tokens> => {
  expect(response.status).toBe(200);
  const tokens = await response.json<Tokens>();
  expect((await callApi("/api/accounts/profile", tokens.access_token)).status).toBe(200);
  return tokens;
};

describe("a sign-in with the password alone", () => {
  it("is answered with a request for a code, and the device is not recorded", async () => {
    await expectAsked(await askForTokens({ ...passwordForm, ...OTHER_DEVICE }));

    const { data } = await (await callApi("/api/devices", token)).json<{ data: unknown[] }>();
    expect(data).toHaveLength(1);
  });

  it.each([
    ["a blank code", { twoFactorProvider: "0", twoFactorToken: " " }],
    ["a code of no provider", { twoFactorToken: "123456" }],
    ["a code of a provider that is not a number", { twoFactorProvider: "x", twoFactorToken: "1" }],
  ])("is what a form with %s is", async (_, fields) => {
    await expectAsked(await askForTokens({ ...passwordForm, ...fields }));
  });

  it("goes through once TOTP is off", async () => {
    await disable(token);

    await expectSignedIn(await askForTokens(passwordForm));
  });

  it("does not end the session that there is, nor its refresh", async () => {
    const { refresh_token } = await expectSignedIn(await withCode(codeFor(key)));
    await expectAsked(await askForTokens(passwordForm));

    expect((await refresh(refresh_token)).status).toBe(200);
  });
});

it("without the password nobody learns that the account has TOTP, nor uses a code up", async () => {
  const recoveryCode = (await getRecoveryCode(token)) ?? "";
  const answerTo = async (response: Response) => [response.status, await response.json()];
  const usual = await answerTo(
    await askForTokens({ ...passwordForm, username: "bob@example.com" }),
  );

  for (const response of [
    await askForTokens({ ...passwordForm, ...WRONG_PASSWORD }),
    await withCode(codeFor(key), WRONG_PASSWORD),
    await signInWith(PROVIDER.recoveryCode, recoveryCode, WRONG_PASSWORD),
  ]) {
    expect(await answerTo(response)).toEqual(usual);
  }

  await expectSignedIn(await withCode(codeFor(key), OTHER_DEVICE));
  expect(await getRecoveryCode(token)).toBe(recoveryCode);
});

describe("a code", () => {
  it.each([-1, 0, 1])("is accepted %i steps from the current time", async (steps) => {
    await expectSignedIn(await withCode(codeFor(key, steps)));
  });

  it.each([-2, 2])("is refused %i steps from the current time", async (steps) => {
    await expectRefused(await withCode(codeFor(key, steps)));
  });

  it("is refused when it is wrong", async () => {
    await expectRefused(await withCode(wrongCode(key)));
    await expectRefused(await withCode("not a code"));
  });

  it("is refused the second time, as is any before it", async () => {
    const [before, code, after] = [codeFor(key, -1), codeFor(key), codeFor(key, 1)];
    await expectSignedIn(await withCode(code));

    await expectRefused(await withCode(code));
    await expectRefused(await withCode(before, OTHER_DEVICE));
    vi.setSystemTime(START + STEP);
    await expectRefused(await withCode(code));

    await expectSignedIn(await withCode(after));
  });

  it("is refused if it is the one that turned TOTP on", async () => {
    await disable(token);
    key = await turnOn(token);

    await expectRefused(await withCode(codeFor(key)));
  });

  describe("that has been used does not turn TOTP on again", () => {
    const expectUsedUp = async (response: Response) => {
      expect(response.status).toBe(400);
      expect(await messageOf(response)).toBe("Invalid TOTP code");
      await expectSignedIn(await askForTokens({ ...passwordForm, ...OTHER_DEVICE }));
    };

    it.each([
      ["the last one, with the token from before TOTP was on", 0, false],
      ["the last one, with a token from while it was on", 0, true],
      ["one before it, with the token from before TOTP was on", -1, false],
      ["one before it, with a token from while it was on", -1, true],
    ])("%s", async (_, steps, isTokenFromWhileOn) => {
      await disable(token);
      const offered = await getAuthenticator(token);
      expect((await enable(token, offered)).status).toBe(200);
      vi.setSystemTime(START + 2 * STEP);
      const setup = isTokenFromWhileOn ? await getAuthenticator(token) : offered;
      const secret = setup.authenticator.key;
      const code = codeFor(secret);
      await expectSignedIn(await withCode(code, OTHER_DEVICE));
      expect((await disable(token, setup)).status).toBe(200);

      await expectUsedUp(await enable(token, setup, codeFor(secret, steps)));

      expect((await enable(token, setup, codeFor(secret, 1))).status).toBe(200);
      await expectRefused(await withCode(code));
    });

    it("after the recovery code has turned it off", async () => {
      const setup = await getAuthenticator(token);
      const recoveryCode = (await getRecoveryCode(token)) ?? "";
      await expectSignedIn(await withCode(codeFor(key), OTHER_DEVICE));
      await expectSignedIn(await signInWith(PROVIDER.recoveryCode, recoveryCode, OTHER_DEVICE));

      await expectUsedUp(await enable(token, setup, codeFor(key)));
      await expectUsedUp(await enable(token, setup, codeFor(key, -1)));

      expect((await enable(token, setup, codeFor(key, 1))).status).toBe(200);
    });
  });

  it("lets in only one of the requests that come with it at once", async () => {
    const code = codeFor(key);

    const responses = await Promise.all([1, 2, 3, 4].map(() => withCode(code)));

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 400, 400, 400]);
  });

  it.each([PROVIDER.email, "2", "3", "7", "99"])(
    "is refused under the provider %s, which this server does not have",
    async (provider) => {
      await expectRefused(await signInWith(provider, codeFor(key)));
    },
  );
});

describe("a remembered device", () => {
  const remember = async (change?: Record<string, string>) => {
    const answer = await expectSignedIn(
      await withCode(codeFor(key), { twoFactorRemember: "1", ...change }),
    );
    expect(answer.TwoFactorToken).toEqual(expect.any(String));
    return String(answer.TwoFactorToken);
  };
  const withToken = (rememberToken: string, change?: Record<string, string>) =>
    signInWith(PROVIDER.remember, rememberToken, change);

  it("is one for which the user has asked", async () => {
    // What the Android app sends for "no".
    const response = await withCode(codeFor(key), { twoFactorRemember: "0 " });

    expect(await expectSignedIn(response)).not.toHaveProperty("TwoFactorToken");
  });

  it("signs in without a code, again and again, for 30 days from the code", async () => {
    const rememberToken = await remember();

    for (const time of [START + DAY, START + 30 * DAY - 1000]) {
      vi.setSystemTime(time);
      const answer = await expectSignedIn(await withToken(rememberToken));
      expect(answer).not.toHaveProperty("TwoFactorToken");
    }

    vi.setSystemTime(START + 30 * DAY);
    await expectAsked(await withToken(rememberToken));
  });

  it("is not another device, even with the token of this one", async () => {
    const rememberToken = await remember();

    await expectAsked(await askForTokens({ ...passwordForm, ...OTHER_DEVICE }));
    await expectAsked(await withToken(rememberToken, OTHER_DEVICE));
  });

  it("needs its token and the password", async () => {
    const rememberToken = await remember();

    await expectAsked(await askForTokens(passwordForm));
    await expectAsked(await withToken("nonsense"));
    expect(await messageOf(await withToken(rememberToken, WRONG_PASSWORD))).toBe(
      "Username or password is incorrect. Try again",
    );
  });

  it("is forgotten when the user signs in there with a code and does not ask again", async () => {
    const rememberToken = await remember();
    vi.setSystemTime(START + STEP);
    await expectSignedIn(await withCode(codeFor(key)));

    await expectAsked(await withToken(rememberToken));
  });

  it("is forgotten once the recovery code is used", async () => {
    const rememberToken = await remember();
    const { access_token } = await expectSignedIn(await withToken(rememberToken));
    const recoveryCode = (await getRecoveryCode(access_token)) ?? "";
    await expectSignedIn(await signInWith(PROVIDER.recoveryCode, recoveryCode, OTHER_DEVICE));
    vi.setSystemTime(START + STEP);
    await turnOn((await signIn()).access_token);

    await expectAsked(await withToken(rememberToken));
  });

  it("is forgotten when TOTP is turned off and set up anew", async () => {
    const rememberToken = await remember();
    const { access_token } = await expectSignedIn(await withToken(rememberToken));
    await disable(access_token);
    vi.setSystemTime(START + STEP);
    await turnOn(access_token);

    await expectAsked(await withToken(rememberToken));
  });

  it("is forgotten when the security stamp changes, even after a sign-in with a code", async () => {
    const rememberToken = await remember();
    await env.DB.exec("UPDATE users SET security_stamp = 'another'");

    await expectAsked(await withToken(rememberToken));
    await expectSignedIn(await withCode(codeFor(key, 1)));
    await expectAsked(await withToken(rememberToken));
  });

  it("is forgotten when its session is revoked", async () => {
    const rememberToken = await remember();
    await env.DB.exec("DELETE FROM devices");

    await expectAsked(await withToken(rememberToken));
  });

  it("has its token in the database only as a hash", async () => {
    const rememberToken = await remember();

    const { results } = await env.DB.prepare("SELECT * FROM devices").all();

    expect(JSON.stringify(results)).not.toContain(rememberToken);
  });
});

describe("the recovery code", () => {
  const recover = (code: string, change?: Record<string, string>) =>
    signInWith(PROVIDER.recoveryCode, code, change);

  it.each([
    ["as the server gives it", (code: string) => code],
    ["as the web vault sends it", (code: string) => code.toLowerCase()],
    ["as it is shown and printed", (code: string) => code.replace(/(.{4})/g, "$1 ")],
  ])("%s signs in, turns TOTP off and is replaced", async (_, written) => {
    const code = (await getRecoveryCode(token)) ?? "";

    const response = await recover(written(code), { twoFactorRemember: "1", ...OTHER_DEVICE });

    const answer = await expectSignedIn(response);
    expect(answer).not.toHaveProperty("TwoFactorToken");
    const profile = await (await callApi("/api/accounts/profile", answer.access_token)).json();
    expect(profile).toMatchObject({ twoFactorEnabled: false });
    expect(await (await callApi("/api/accounts/revision-date", token)).json()).toBe(START);
    const { access_token } = await expectSignedIn(await askForTokens(passwordForm));
    const next = await getRecoveryCode(access_token);
    expect(next).toMatch(/^[A-Z2-7]{32}$/);
    expect(next).not.toBe(code);
  });

  it("is not accepted again once TOTP is back on, and the new one is", async () => {
    const code = (await getRecoveryCode(token)) ?? "";
    await expectSignedIn(await recover(code));
    const { access_token } = await signIn();
    const next = (await getRecoveryCode(access_token)) ?? "";
    await turnOn(access_token);

    await expectRefused(await recover(code));
    expect(await getRecoveryCode(access_token)).toBe(next);
    await expectSignedIn(await recover(next));
  });

  it("lets in only one of the requests that come with it at once", async () => {
    const code = (await getRecoveryCode(token)) ?? "";

    // Each reads the account before the slow check of the password, so all of them find TOTP on.
    const devices = ["1", "2", "3"].map((deviceIdentifier) => ({ deviceIdentifier }));
    const responses = await Promise.all(devices.map((device) => recover(code, device)));

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 400, 400]);
    await turnOn(token);
    await expectRefused(await recover(code));
  });

  it("is refused when it is wrong, and TOTP stays on", async () => {
    await expectRefused(await recover("A".repeat(32)));
    await expectRefused(await recover(codeFor(key)));

    await expectAsked(await askForTokens(passwordForm));
  });

  it("is a way in even when the server secret has been changed", async () => {
    const code = (await getRecoveryCode(token)) ?? "";
    const form = { ...passwordForm, twoFactorProvider: "8", twoFactorToken: code };

    const response = await sendAndSettle(
      "/identity/connect/token",
      { method: "POST", body: new URLSearchParams(form) },
      { AUTH_SECRET: "another-secret-that-only-the-tests-know" },
    );

    expect(response.status).toBe(200);
  });

  it("does not come from a client too old for the account: nothing is used up", async () => {
    const code = (await getRecoveryCode(token)) ?? "";
    const form = { ...passwordForm, twoFactorProvider: "8", twoFactorToken: code };

    const response = await askForTokens(form, { "Bitwarden-Client-Version": "2026.7.0" });

    expect(await response.json()).toMatchObject({ error: "invalid_client_version" });
    expect(await getRecoveryCode(token)).toBe(code);
    await expectAsked(await askForTokens(passwordForm));
  });
});
