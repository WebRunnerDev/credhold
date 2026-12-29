import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { CLIENT_HASH, EMAIL, messageOf, register, v2Registration } from "./accounts";
import {
  codeFor,
  getRecoveryCode,
  PROVIDER,
  START,
  STEP,
  turnOn,
  wrongCode,
} from "./authenticator";
import { sendAndSettle } from "./send";
import { passwordForm, signIn } from "./sign-in";

const SECOND = 1000;
const OWNER = "198.51.100.1";
const STRANGER = "203.0.113.7";
const WRONG = { password: "d3Jvbmc=" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM attempts");
  await register();
});

afterEach(() => {
  vi.useRealTimers();
});

const signInFrom = (address: string, change: object = {}, settings?: Partial<Env>) =>
  sendAndSettle(
    "/identity/connect/token",
    {
      method: "POST",
      headers: { "CF-Connecting-IP": address },
      body: new URLSearchParams({ ...passwordForm, ...change }),
    },
    settings,
  );

const expectRefused = async (response: Response, seconds = 60) => {
  // Not 429: the Android app then tells the user that this is not a Bitwarden server.
  expect(response.status).toBe(400);
  expect(await response.clone().json()).toMatchObject({ error: "too_many_attempts" });
  expect(await messageOf(response)).toBe(`Too many attempts. Try again in ${seconds} seconds.`);
};

const expectWrong = async (
  response: Response,
  message = "Username or password is incorrect. Try again",
) => {
  expect(response.status).toBe(400);
  expect(await messageOf(response)).toBe(message);
};

const times = async (count: number, action: (i: number) => Promise<unknown>) => {
  for (let i = 0; i < count; i++) await action(i);
};

/** Ten wrong passwords, each from an address of its own. */
const attack = (username = EMAIL) =>
  times(10, async (i) => expectWrong(await signInFrom(`192.0.2.${i}`, { ...WRONG, username })));

describe("an address", () => {
  it("has ten wrong passwords, whatever the emails, and then one a minute", async () => {
    await times(10, async (i) =>
      expectWrong(await signInFrom(STRANGER, { username: `user${i}@example.com` })),
    );
    await expectRefused(await signInFrom(STRANGER));

    vi.setSystemTime(START + 59 * SECOND);
    await expectRefused(await signInFrom(STRANGER));

    vi.setSystemTime(START + 60 * SECOND);
    await expectWrong(await signInFrom(STRANGER, { username: "bob@example.com" }));
    await expectRefused(await signInFrom(STRANGER));

    vi.setSystemTime(START + 120 * SECOND);
    expect((await signInFrom(STRANGER)).status).toBe(200);
  });

  it("gets no more guesses by sending them all at once", async () => {
    const usernames = Array.from({ length: 15 }, (_, i) => `user${i}@example.com`);

    const answers = await Promise.all(
      usernames.map(async (username) => messageOf(await signInFrom(STRANGER, { username }))),
    );

    expect(answers.filter((message) => message.includes("incorrect"))).toHaveLength(10);
  });

  it("uses up nothing by signing in, nor by being asked for a code", async () => {
    await times(11, async () => expect((await signInFrom(OWNER)).status).toBe(200));
    await turnOn((await signIn()).access_token);

    await times(11, async () =>
      expect(await (await signInFrom(OWNER)).json()).toHaveProperty("TwoFactorProviders2"),
    );
  });

  it("is a whole /64 network with IPv6", async () => {
    await times(10, async (i) =>
      expectWrong(await signInFrom(`2001:db8::${i}:0:0:1`, { username: `user${i}@example.com` })),
    );

    await expectRefused(await signInFrom("2001:db8:0:0:1:2:3:4"));
    expect((await signInFrom("2001:db8:0:1::1")).status).toBe(200);
  });

  it("has as many attempts as the settings say, and gets them back as fast", async () => {
    const settings = { RATE_LIMIT_BURST: "2", RATE_LIMIT_SECONDS: 5 };
    await times(2, async () => expectWrong(await signInFrom(STRANGER, WRONG, settings)));
    await expectRefused(await signInFrom(STRANGER, {}, settings), 5);

    vi.setSystemTime(START + 5 * SECOND);
    expect((await signInFrom(STRANGER, {}, settings)).status).toBe(200);
  });
});

describe("an email under attack from many addresses", () => {
  it("lets its owner in from another one", async () => {
    await attack();

    expect((await signInFrom(OWNER)).status).toBe(200);
  });

  it("leaves each address one wrong password a minute", async () => {
    await attack();

    await expectRefused(await signInFrom("192.0.2.1"));
    await expectWrong(await signInFrom(STRANGER, WRONG));
    await expectRefused(await signInFrom(STRANGER));

    vi.setSystemTime(START + 60 * SECOND);
    expect((await signInFrom(STRANGER)).status).toBe(200);
  });

  it("gives them no more guesses for sending them all at once", async () => {
    const addresses = Array.from({ length: 12 }, (_, i) => `192.0.2.${i}`);
    const guesses = Array.from({ length: 4 }, () => addresses).flat();

    const [answers, owner] = await Promise.all([
      Promise.all(guesses.map(async (address) => messageOf(await signInFrom(address, WRONG)))),
      signInFrom(OWNER),
    ]);

    // One after another: ten, all from one address at best, and then one from each of the other 11.
    const checked = answers.filter((message) => message.includes("incorrect"));
    expect(checked.length).toBeLessThanOrEqual(21);
    expect(checked.length).toBeGreaterThanOrEqual(12);
    expect(owner.status).toBe(200);
  }, 20_000);

  it("gets no attempt back when its owner signs in", async () => {
    await attack();
    await times(2, async () => expect((await signInFrom(OWNER)).status).toBe(200));

    await expectRefused(await signInFrom("192.0.2.1"));
  });

  it("does not stop these addresses from signing in with another email", async () => {
    await attack("bob@example.com");

    expect((await signInFrom("192.0.2.1")).status).toBe(200);
  });

  it("is answered the same whether it is registered or not", async () => {
    for (const username of [EMAIL, "nobody@example.com"]) {
      await attack(username);
      await expectRefused(await signInFrom("192.0.2.1", { username }));
      await expectWrong(await signInFrom(STRANGER, { ...WRONG, username }));
      await expectRefused(await signInFrom(STRANGER, { username }));
    }
  });

  it("is back to normal soon after the attack, however long it was", async () => {
    await times(30, async (i) => expectWrong(await signInFrom(`192.0.2.${i}`, WRONG)));

    vi.setSystemTime(START + 180 * SECOND);
    await times(2, async () => expectWrong(await signInFrom(OWNER, WRONG)));
    expect((await signInFrom(OWNER)).status).toBe(200);
  });
});

describe("with TOTP on", () => {
  let key: string;
  let recoveryCode: string;

  beforeEach(async () => {
    const { access_token } = await signIn();
    key = await turnOn(access_token);
    recoveryCode = (await getRecoveryCode(access_token)) ?? "";
    vi.setSystemTime(START + STEP);
  });

  const withCode = (address: string, twoFactorProvider: string, twoFactorToken: string) =>
    signInFrom(address, { twoFactorProvider, twoFactorToken });
  const WRONG_CODE = "Two-step token is invalid. Try again.";

  it.each([
    ["codes", PROVIDER.authenticator, () => wrongCode(key)],
    ["recovery codes", PROVIDER.recoveryCode, () => "A".repeat(32)],
  ])("wrong %s are counted as wrong passwords are", async (_, provider, code) => {
    await times(10, async () =>
      expectWrong(await withCode(STRANGER, provider, code()), WRONG_CODE),
    );

    await expectRefused(await withCode(STRANGER, PROVIDER.authenticator, codeFor(key)));
    await expectRefused(await withCode(STRANGER, PROVIDER.recoveryCode, recoveryCode));
    expect((await withCode(OWNER, PROVIDER.authenticator, codeFor(key))).status).toBe(200);
  });
});

describe("when an attempt cannot be given back", () => {
  /** The database, but for the updates of attempts: they fail, with or without having been applied. */
  const failingDatabase = (isApplied: boolean): Partial<Env> => {
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (target, name) => {
          if (name === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
          return async () => {
            if (isApplied) await target.run();
            throw new Error("D1 does not answer");
          };
        },
      });
    const prepare = (query: string) => {
      const statement = env.DB.prepare(query);
      return /^update "attempts"/i.test(query) ? wrap(statement) : statement;
    };
    return {
      DB: new Proxy(env.DB, {
        get: (target, name) => {
          if (name === "prepare") return prepare;
          const value = Reflect.get(target, name);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    };
  };

  let logged: MockInstance<typeof console.error>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logged.mockRestore();
  });

  it("still signs in with a recovery code, which is spent by then", async () => {
    const { access_token } = await signIn();
    await turnOn(access_token);
    const twoFactorToken = (await getRecoveryCode(access_token)) ?? "";
    const code = { twoFactorProvider: PROVIDER.recoveryCode, twoFactorToken };

    const response = await signInFrom(OWNER, code, failingDatabase(false));

    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty("access_token");
    expect(logged).toHaveBeenCalledOnce();
  });

  it("does not give it back twice if only the reply was lost", async () => {
    await times(9, async (i) =>
      expectWrong(await signInFrom(STRANGER, { username: `user${i}@example.com` })),
    );

    expect((await signInFrom(STRANGER, {}, failingDatabase(true))).status).toBe(200);

    await expectWrong(await signInFrom(STRANGER, WRONG));
    await expectRefused(await signInFrom(STRANGER));
  });
});

describe("a signed-in user", () => {
  const confirmation = { masterPasswordHash: CLIENT_HASH };
  const { masterPasswordAuthentication, masterPasswordUnlock } = v2Registration("");
  const kdfChange = {
    authenticationData: masterPasswordAuthentication,
    unlockData: masterPasswordUnlock,
  };

  it.each([
    ["/api/accounts/verify-password", {}],
    ["/api/accounts/kdf", kdfChange],
    ["/api/two-factor/get-authenticator", {}],
    ["/api/two-factor/get-recover", {}],
    ["/api/ciphers/purge", {}],
  ])("has the same limit where %s asks for the password", async (path, body) => {
    const { access_token } = await signIn();
    const ask = (address: string, change: object = {}) =>
      sendAndSettle(path, {
        method: "POST",
        headers: { Authorization: `Bearer ${access_token}`, "CF-Connecting-IP": address },
        body: JSON.stringify({ ...body, ...confirmation, ...change }),
      });

    await times(10, async () =>
      expectWrong(await ask(STRANGER, { masterPasswordHash: WRONG.password }), "Invalid password"),
    );

    await expectRefused(await ask(STRANGER));
    await expectRefused(await signInFrom(STRANGER));
    expect((await ask(OWNER)).status).toBe(200);
  });
});

describe("registration", () => {
  const post = (step: string, body: object, address = STRANGER) =>
    sendAndSettle(`/identity/accounts/register/${step}`, {
      method: "POST",
      headers: { "CF-Connecting-IP": address },
      body: JSON.stringify(body),
    });
  const NOT_ALLOWED = "Registration not allowed or user already exists";
  const start = (address?: string) =>
    post("send-verification-email", { email: "carol@example.com" }, address);

  it("takes ten requests from an address, good or not, and then one a minute", async () => {
    await env.DB.exec("INSERT OR IGNORE INTO email_allowlist VALUES ('alice@example.com')");
    const token = await (await post("send-verification-email", { email: EMAIL })).text();
    await times(5, async () => expectWrong(await start(), NOT_ALLOWED));
    // Alice is registered already.
    await times(4, async () =>
      expectWrong(await post("finish", v2Registration(token)), NOT_ALLOWED),
    );

    await expectRefused(await start());
    await expectRefused(await post("finish", v2Registration(token)));
    await expectWrong(await start(OWNER), NOT_ALLOWED);

    vi.setSystemTime(START + 60 * SECOND);
    await expectWrong(await start(), NOT_ALLOWED);
    await expectRefused(await start());
  });

  it("is counted apart from sign-in", async () => {
    await times(10, () => start());

    expect((await signInFrom(STRANGER)).status).toBe(200);
  });
});

it("neither an address nor an email can be read in the table", async () => {
  await env.DB.exec("DELETE FROM attempts");
  await expectWrong(await signInFrom(STRANGER, WRONG));

  const { results } = await env.DB.prepare("SELECT * FROM attempts").all();

  expect(results).toHaveLength(3);
  for (const row of results) {
    expect(row).toEqual({
      key: expect.stringMatching(/^[\w+/]{43}=$/),
      forgotten_at: START + 60 * SECOND,
    });
  }
});
