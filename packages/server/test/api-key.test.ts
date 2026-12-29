import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_HASH, EMAIL, kdf, messageOf, register, v1Registration } from "./accounts";
import { turnOn } from "./authenticator";
import { sendAndSettle } from "./send";
import {
  askForTokens,
  callApi,
  claimsOf,
  DEVICE,
  passwordForm,
  signIn,
  type Tokens,
} from "./sign-in";

const START = Date.parse("2027-01-10T12:00:00Z");
const HOUR = 60 * 60_000;
const WEB = "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11";
const confirmed = { masterPasswordHash: CLIENT_HASH };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM attempts");
});

afterEach(() => {
  vi.useRealTimers();
});

/** Signs in on another device than the one that `bw` runs on, as our web is. */
const openWeb = async () => (await signIn({ deviceIdentifier: WEB })).access_token;

const apiKeyFrom = async (path: string, sessionToken: string): Promise<string> => {
  const response = await callApi(`/api/accounts/${path}`, sessionToken, confirmed);
  expect(response.status).toBe(200);
  const answer = await response.json<{ apiKey: string }>();
  expect(answer).toEqual({
    apiKey: expect.stringMatching(/^[A-Za-z0-9]{30,}$/),
    revisionDate: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    object: "apiKey",
  });
  return answer.apiKey;
};
const view = (sessionToken: string) => apiKeyFrom("api-key", sessionToken);
const rotate = (sessionToken: string) => apiKeyFrom("rotate-api-key", sessionToken);

/** The form of `bw login --apikey`: UserApiTokenRequest of bitwarden/clients. */
const apiKeyForm = (sessionToken: string, client_secret: string) => {
  const { username, password, ...device } = passwordForm;
  return {
    ...device,
    scope: "api",
    grant_type: "client_credentials",
    client_id: `user.${claimsOf(sessionToken).sub}`,
    client_secret,
  };
};

const signInWithKey = async (sessionToken: string, apiKey: string) => {
  const response = await askForTokens(apiKeyForm(sessionToken, apiKey));
  expect(response.status).toBe(200);
  return response.json<Tokens>();
};

const statusWith = async (sessionToken: string) =>
  (await callApi("/api/sync", sessionToken)).status;

const expectRefused = async (response: Response) => {
  expect(response.status).toBe(400);
  const body = await response.clone().json();
  // `bw` shows its own text about the client_id and client_secret on this code.
  expect(body).toMatchObject({ error: "invalid_client" });
  expect(await messageOf(response)).toBe("client_id or client_secret is incorrect. Try again.");
};

describe("the API key", () => {
  it("is the same every time it is viewed, on any device", async () => {
    await register();
    const web = await openWeb();
    const { access_token } = await signIn();

    const apiKey = await view(web);

    expect(await view(web)).toBe(apiKey);
    expect(await view(access_token)).toBe(apiKey);
  });

  it.each(["api-key", "rotate-api-key"])(
    "is refused by %s when the account is deleted while the request is under way",
    async (path) => {
      await register();
      const web = await openWeb();
      // Stands in for a deletion on another device: it comes after the session has been checked, when
      // the attempt at the password is counted.
      await env.DB.prepare(
        "CREATE TRIGGER deletion AFTER UPDATE ON attempts BEGIN DELETE FROM users; END",
      ).run();
      try {
        const response = await callApi(`/api/accounts/${path}`, web, confirmed);

        expect(response.status).toBe(401);
        expect(await messageOf(response)).toBe("Unauthorized");
      } finally {
        await env.DB.prepare("DROP TRIGGER deletion").run();
      }
    },
  );

  it("is one when it is viewed for the first time twice at once", async () => {
    await register();
    const web = await openWeb();

    const [one, other] = await Promise.all([view(web), view(web)]);

    expect(one).toBe(other);
    await signInWithKey(web, one);
  });

  it("is another one for every user", async () => {
    await register();
    const alices = await view(await openWeb());
    await env.DB.exec("DELETE FROM users");
    await register();

    expect(await view(await openWeb())).not.toBe(alices);
  });

  it.each(["api-key", "rotate-api-key"])(
    "is not given by %s with a wrong password",
    async (path) => {
      await register();
      const web = await openWeb();
      const apiKey = await view(web);

      const response = await callApi(`/api/accounts/${path}`, web, {
        masterPasswordHash: "d3Jvbmc=",
      });

      expect(response.status).toBe(400);
      expect(await messageOf(response)).toBe("Invalid password");
      expect(await view(web)).toBe(apiKey);
      await signInWithKey(web, apiKey);
    },
  );

  it("is not in the database in a form that could be used", async () => {
    await register();
    const web = await openWeb();
    const apiKey = await view(web);

    const rows = JSON.stringify((await env.DB.prepare("SELECT * FROM users").all()).results);

    expect(rows).not.toContain(apiKey);
    const { api_key, api_key_hash } = JSON.parse(rows)[0];
    for (const stolen of [api_key, api_key_hash]) {
      await expectRefused(await askForTokens(apiKeyForm(web, stolen)));
    }
  });
});

describe("signing in with the API key", () => {
  it.each([
    ["v1", v1Registration],
    ["v2", undefined],
  ])("gives `bw` what it needs to unlock a %s account", async (_, registration) => {
    await register(registration);
    const web = await openWeb();

    const answer = await signInWithKey(web, await view(web));

    expect(answer).toMatchObject({
      expires_in: 7200,
      token_type: "Bearer",
      scope: "api",
      Key: "wrapped-user-key",
      PrivateKey: "wrapped-private-key",
      Kdf: 0,
      KdfIterations: 600_000,
      AccountKeys: { publicKeyEncryptionKeyPair: { publicKey: "public-key" } },
      UserDecryptionOptions: {
        hasMasterPassword: true,
        masterPasswordUnlock: { kdf, salt: EMAIL, masterKeyWrappedUserKey: "wrapped-user-key" },
      },
    });
    // `bw` then signs in with the key again when the session token expires.
    expect(answer).not.toHaveProperty("refresh_token");
    expect(claimsOf(answer.access_token)).toMatchObject({
      sub: claimsOf(web).sub,
      client_id: `user.${claimsOf(web).sub}`,
      device: DEVICE,
      scope: ["api"],
    });
    expect(await statusWith(answer.access_token)).toBe(200);
  });

  it("does not ask for a TOTP code", async () => {
    await register();
    const web = await openWeb();
    await turnOn(web);

    await signInWithKey(web, await view(web));
  });

  it("shows up in the list of devices", async () => {
    await register();
    const web = await openWeb();
    await signInWithKey(web, await view(web));

    const { data } = await (await callApi("/api/devices", web)).json<{ data: object[] }>();

    expect(data).toContainEqual(expect.objectContaining({ identifier: DEVICE, name: "linux" }));
  });

  it("works for two hours, and then with the key again", async () => {
    await register();
    const web = await openWeb();
    const apiKey = await view(web);
    const { access_token } = await signInWithKey(web, apiKey);

    vi.setSystemTime(START + 2 * HOUR);

    expect(await statusWith(access_token)).toBe(401);
    expect(await statusWith((await signInWithKey(web, apiKey)).access_token)).toBe(200);
  });

  // Several `bw` commands started at once share a device, and sign out on a refused token.
  it("again on the same device leaves the session token before it working", async () => {
    await register();
    const web = await openWeb();
    const apiKey = await view(web);

    const sessions = await Promise.all([signInWithKey(web, apiKey), signInWithKey(web, apiKey)]);

    for (const { access_token } of sessions) expect(await statusWith(access_token)).toBe(200);
  });

  it("ends the session that the device had with the password", async () => {
    await register();
    const before = await signIn();

    await signInWithKey(before.access_token, await view(before.access_token));

    expect(await statusWith(before.access_token)).toBe(401);
  });

  it("is refused in the same words for a wrong key and an unknown user", async () => {
    await register();
    const web = await openWeb();
    // Before the user has a key, there is none that is good.
    await expectRefused(await askForTokens(apiKeyForm(web, "null")));
    const form = apiKeyForm(web, await view(web));
    const { sub } = claimsOf(web);

    for (const wrong of [
      { client_secret: `${form.client_secret}0` },
      { client_secret: CLIENT_HASH },
      { client_id: "user.bc020600-0000-4000-8000-000000000000" },
      { client_id: `organization.${sub}` },
      { client_id: sub },
      { client_id: "cli" },
    ]) {
      await expectRefused(await askForTokens({ ...form, ...wrong }));
    }
  });

  it.each([
    ["client_id", "client_id"],
    ["client_secret", "client_secret"],
    ["deviceIdentifier", "device_identifier"],
  ])("needs %s", async (field, name) => {
    await register();
    const web = await openWeb();

    const response = await askForTokens({ ...apiKeyForm(web, await view(web)), [field]: "" });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe(`${name} cannot be blank`);
  });

  it("refuses a client that cannot open a v2 account", async () => {
    await register();
    const web = await openWeb();

    const response = await askForTokens(apiKeyForm(web, await view(web)), {
      "Bitwarden-Client-Version": "2026.7.0",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_client_version" });
  });

  it("with a wrong key uses up no attempts of the address", async () => {
    await register();
    const web = await openWeb();
    const from = (fields: Record<string, string>) =>
      sendAndSettle(
        "/identity/connect/token",
        {
          method: "POST",
          headers: { "CF-Connecting-IP": "192.0.2.1" },
          body: new URLSearchParams(fields),
        },
        { RATE_LIMIT_BURST: 1 },
      );

    // A script with an old key must not keep its owner from signing in with the password.
    for (let count = 0; count < 3; count++) {
      await expectRefused(await from(apiKeyForm(web, "old-key")));
    }

    expect((await from(passwordForm)).status).toBe(200);
  });
});

describe("a new API key", () => {
  it("replaces the old one, and ends the sessions that began with it and no others", async () => {
    await register();
    const web = await openWeb();
    const old = await view(web);
    const { access_token } = await signInWithKey(web, old);

    const apiKey = await rotate(web);

    expect(apiKey).not.toBe(old);
    expect(await view(web)).toBe(apiKey);
    await expectRefused(await askForTokens(apiKeyForm(web, old)));
    expect(await statusWith(access_token)).toBe(401);
    expect(await statusWith((await signInWithKey(web, apiKey)).access_token)).toBe(200);
    expect(await statusWith(access_token)).toBe(401);
  });

  it("can be had before the first one is viewed", async () => {
    await register();
    const web = await openWeb();

    await signInWithKey(web, await rotate(web));
  });

  it("can be had when the server secret has changed and the old one cannot be viewed", async () => {
    await register();
    const web = await openWeb();
    const old = await view(web);
    const AUTH_SECRET = "another-secret-of-a-sufficient-length";
    const ask = (path: string, body: BodyInit, headers = {}) =>
      sendAndSettle(path, { method: "POST", headers, body }, { AUTH_SECRET });
    const signedIn = await ask(
      "/identity/connect/token",
      new URLSearchParams(apiKeyForm(web, old)),
    );
    expect(signedIn.status).toBe(200);
    const { access_token } = await signedIn.json<Tokens>();
    const headers = { Authorization: `Bearer ${access_token}` };

    const response = await ask("/api/accounts/rotate-api-key", JSON.stringify(confirmed), headers);

    expect(response.status).toBe(200);
  });
});

describe("the API key stays good, and the sessions that began with it end,", () => {
  const { authenticationData, unlockData } = {
    authenticationData: { kdf, salt: EMAIL, masterPasswordAuthenticationHash: "bmV3" },
    unlockData: { kdf, salt: EMAIL, masterKeyWrappedUserKey: "rewrapped-user-key" },
  };

  it.each([
    ["the user signs out everywhere", "security-stamp", confirmed],
    ["the master password changes", "password", { ...confirmed, authenticationData, unlockData }],
  ])("when %s", async (_, path, body) => {
    await register();
    const web = await openWeb();
    const apiKey = await view(web);
    const { access_token } = await signInWithKey(web, apiKey);

    expect((await callApi(`/api/accounts/${path}`, web, body)).status).toBe(200);

    expect(await statusWith(access_token)).toBe(401);
    expect(await statusWith((await signInWithKey(web, apiKey)).access_token)).toBe(200);
  });
});
