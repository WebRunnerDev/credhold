import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import { revised } from "../db/revision";
import { type Device, devices, type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { hashPassword, isOutdated, verifyPassword } from "./password-hash";
import type { Remembering } from "./second-factor";
import { serverKey } from "./server-keys";

// Who is behind a request, and for how long. A session belongs to a device: it begins with the
// master password, lives as long as its refresh token is used, and ends when it is revoked, when the
// user signs in on that device again, or when the security stamp of the account changes. The claims
// and lifetimes follow Vaultwarden 1.38.0 (src/auth.rs), https://github.com/dani-garcia/vaultwarden,
// licensed under AGPL-3.0.

/** The session token is `access_token` in the protocol; an "access token" is of a machine account. */
const SESSION_TOKEN_LIFETIME_S = 2 * 60 * 60;
const DAY_MS = 24 * 60 * 60_000;
const REFRESH_TOKEN_LIFETIME_MS = 30 * DAY_MS;
const PHONE_REFRESH_TOKEN_LIFETIME_MS = 90 * DAY_MS;
const REFRESH_TOKEN_BYTES = 32;

/** Android, iOS and Android from the Amazon store, in the DeviceType enum of the clients. */
const PHONES = new Set([0, 1, 15]);

const ALGORITHM = "HS256";
const SCOPES = ["api", "offline_access"];

export interface Session {
  user: User;
  device: Device;
}

/** What the client says about itself, and the address it knows the server by. */
export interface ClientInfo {
  clientId: string;
  origin: string;
}

/**
 * The user with this email and password. An unknown email costs as much time as a wrong password and
 * is refused in the same words.
 */
export async function checkPassword(
  db: D1Database,
  email: string,
  clientHash: string,
): Promise<User> {
  const user = await drizzle(db).select().from(users).where(eq(users.email, email)).get();
  if (!user) await hashPassword(clientHash);
  if (!user || !(await verifyPassword(clientHash, user))) {
    throw new ProtocolError("Username or password is incorrect. Try again");
  }
  if (isOutdated(user)) {
    await drizzle(db)
      .update(users)
      .set(await hashPassword(clientHash))
      // Unless the password has been changed since it was read.
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)));
  }
  return user;
}

const refreshTokenExpiry = (deviceType: number) =>
  new Date(
    Date.now() +
      (PHONES.has(deviceType) ? PHONE_REFRESH_TOKEN_LIFETIME_MS : REFRESH_TOKEN_LIFETIME_MS),
  );

/** Enough for a random token: unlike a password, it cannot be guessed. */
async function hashRefreshToken(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(hash).toString("base64");
}

/** The part of a sign-in or refresh answer that is about tokens. */
async function tokensAnswer(
  env: Env,
  { user, device }: Session,
  { clientId, origin }: ClientInfo,
  refreshToken: string,
) {
  const now = Math.floor(Date.now() / 1000);
  // Clients read the account, the expiry and their client id out of it. Only `sub`, `device`, `sid`
  // and `exp` mean anything to us.
  const claims = {
    nbf: now,
    exp: now + SESSION_TOKEN_LIFETIME_S,
    iss: `${origin}|login`,
    sub: user.id,
    premium: true,
    name: user.name ?? user.email,
    email: user.email,
    email_verified: true,
    sstamp: user.securityStamp,
    device: device.identifier,
    sid: device.sessionId,
    client_id: clientId,
    scope: SCOPES,
    amr: ["Application"],
  };
  return {
    access_token: await sign(claims, await serverKey(env, "session token"), ALGORITHM),
    expires_in: SESSION_TOKEN_LIFETIME_S,
    token_type: "Bearer",
    refresh_token: refreshToken,
    scope: SCOPES.join(" "),
  };
}

/**
 * Begins a session of a user whose password and second factor have been checked. Ends the one the
 * device had.
 */
export async function openSession(
  env: Env,
  user: User,
  { identifier, name, type }: Pick<Device, "identifier" | "name" | "type">,
  client: ClientInfo,
  remembering: Remembering,
) {
  const refreshToken = Buffer.from(
    crypto.getRandomValues(new Uint8Array(REFRESH_TOKEN_BYTES)),
  ).toString("base64url");
  const now = new Date();
  const session = {
    name,
    type,
    sessionId: crypto.randomUUID(),
    // As it was when the password was checked. If the password has been changed since, this session
    // is over before it begins.
    securityStamp: user.securityStamp,
    refreshTokenHash: await hashRefreshToken(refreshToken),
    refreshTokenExpiresAt: refreshTokenExpiry(type),
    lastActiveAt: now,
    ...remembering,
  };
  const device = await drizzle(env.DB)
    .insert(devices)
    .values({ userId: user.id, identifier, createdAt: now, ...session })
    .onConflictDoUpdate({ target: [devices.userId, devices.identifier], set: session })
    .returning()
    .get();
  return tokensAnswer(env, { user, device }, client, refreshToken);
}

const liveSessions = (db: D1Database) =>
  drizzle(db)
    .select({ user: users, device: devices })
    .from(devices)
    .innerJoin(
      users,
      and(eq(users.id, devices.userId), eq(users.securityStamp, devices.securityStamp)),
    );

/**
 * New tokens for a refresh token, whose lifetime starts again. The token itself stays the same: a
 * client that lost the answer, or asked twice at once, must not be signed out.
 */
export async function refreshSession(env: Env, refreshToken: string, client: ClientInfo) {
  const refreshTokenHash = await hashRefreshToken(refreshToken);
  const now = new Date();
  const session = await liveSessions(env.DB)
    .where(
      and(eq(devices.refreshTokenHash, refreshTokenHash), gt(devices.refreshTokenExpiresAt, now)),
    )
    .get();
  if (!session) {
    throw new ProtocolError("The session has ended. Sign in again", 400, "invalid_grant");
  }
  await drizzle(env.DB)
    .update(devices)
    .set({ refreshTokenExpiresAt: refreshTokenExpiry(session.device.type), lastActiveAt: now })
    .where(eq(devices.refreshTokenHash, refreshTokenHash));
  return tokensAnswer(env, session, client, refreshToken);
}

/** The session behind a session token, or null if the token is not good or the session is over. */
export async function findSession(env: Env, sessionToken: string): Promise<Session | null> {
  const key = await serverKey(env, "session token");
  const claims = await verify(sessionToken, key, {
    alg: ALGORITHM,
    // The machine that made the token may be a moment ahead of this one.
    nbf: false,
  }).catch(() => null);
  if (!claims) return null;
  const session = await liveSessions(env.DB)
    .where(
      and(
        eq(devices.userId, String(claims.sub)),
        eq(devices.identifier, String(claims.device)),
        eq(devices.sessionId, String(claims.sid)),
      ),
    )
    .get();
  return session ?? null;
}

/** Lets through only requests with a good session token, and tells whose they are. */
export const signedIn = createMiddleware<{ Bindings: Env; Variables: { session: Session } }>(
  async (c, next) => {
    const [, token] = c.req.header("Authorization")?.match(/^Bearer +(\S+)$/i) ?? [];
    const session = token ? await findSession(c.env, token) : null;
    // Clients sign out on 401.
    if (!session) throw new ProtocolError("Unauthorized", 401);
    c.set("session", session);
    await next();
  },
);

/** Signs one device out: its session and refresh tokens stop working at once. */
export async function revokeSession(
  db: D1Database,
  { userId, identifier }: Pick<Device, "userId" | "identifier">,
): Promise<void> {
  await drizzle(db)
    .delete(devices)
    .where(and(eq(devices.userId, userId), eq(devices.identifier, identifier)));
}

/** Signs every device of the user out, even one that is signing in at this moment. */
export async function revokeAllSessions(db: D1Database, userId: string): Promise<void> {
  const database = drizzle(db);
  await database.batch([
    database
      .update(users)
      .set({ securityStamp: crypto.randomUUID(), ...revised() })
      .where(eq(users.id, userId)),
    database.delete(devices).where(eq(devices.userId, userId)),
  ]);
}
