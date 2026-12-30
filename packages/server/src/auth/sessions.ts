import { and, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { sign, verify } from "hono/jwt";
import { revised } from "../db/revision";
import { type Device, devices, type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import type { Remembering } from "./second-factor";
import { serverKey } from "./server-keys";
import { hashToken } from "./token-hash";

// Who is behind a request, and for how long. A session belongs to a device: it begins with the
// master password, lives as long as its refresh token is used, and ends when it is revoked, when the
// user signs in on that device again, or when the security stamp of the account changes. One that
// begins with the API key has no refresh token: the client signs in with the key again, and that goes
// on with the same session. It also ends when the user gets another key. The claims and lifetimes
// follow Vaultwarden 1.38.0 (src/auth.rs), https://github.com/dani-garcia/vaultwarden, licensed under
// AGPL-3.0.

/** The session token is `access_token` in the protocol; an "access token" is of a machine account. */
const SESSION_TOKEN_LIFETIME_S = 2 * 60 * 60;
const DAY_MS = 24 * 60 * 60_000;
const REFRESH_TOKEN_LIFETIME_MS = 30 * DAY_MS;
const PHONE_REFRESH_TOKEN_LIFETIME_MS = 90 * DAY_MS;
const REFRESH_TOKEN_BYTES = 32;

/** Android, iOS and Android from the Amazon store, in the DeviceType enum of the clients. */
const PHONES = new Set([0, 1, 15]);

const ALGORITHM = "HS256";

export interface Session {
  user: User;
  device: Device;
}

/** What the client says about itself, and the address it knows the server by. */
export interface ClientInfo {
  clientId: string;
  origin: string;
}

const refreshTokenExpiry = (deviceType: number) =>
  new Date(
    Date.now() +
      (PHONES.has(deviceType) ? PHONE_REFRESH_TOKEN_LIFETIME_MS : REFRESH_TOKEN_LIFETIME_MS),
  );

/** The part of a sign-in or refresh answer that is about tokens. */
async function tokensAnswer(
  env: Env,
  { user, device }: Session,
  { clientId, origin }: ClientInfo,
  refreshToken?: string,
) {
  const scopes = refreshToken ? ["api", "offline_access"] : ["api"];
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
    scope: scopes,
    amr: ["Application"],
  };
  return {
    access_token: await sign(claims, await serverKey(env, "session token"), ALGORITHM),
    expires_in: SESSION_TOKEN_LIFETIME_S,
    token_type: "Bearer",
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
    scope: scopes.join(" "),
  };
}

/** For a session that begins with the API key. */
const isSameKeySession = (apiKeyHash: string, securityStamp: string) =>
  sql`${devices.apiKeyHash} = ${apiKeyHash} and ${devices.securityStamp} = ${securityStamp}`;

/**
 * Begins a session of a user whose password and second factor, or API key, have been checked. Ends the
 * one the device had, unless both are of the same API key: `bw` commands that run at once each sign in
 * when the session token expires, and must not sign each other out.
 */
export async function openSession(
  env: Env,
  user: User,
  { identifier, name, type }: Pick<Device, "identifier" | "name" | "type">,
  client: ClientInfo,
  { remembering = {}, withApiKey = false }: { remembering?: Remembering; withApiKey?: boolean },
) {
  const refreshToken = Buffer.from(
    crypto.getRandomValues(new Uint8Array(REFRESH_TOKEN_BYTES)),
  ).toString("base64url");
  const now = new Date();
  const apiKeyHash = withApiKey ? user.apiKeyHash : null;
  const sessionId = crypto.randomUUID();
  const session = {
    name,
    type,
    sessionId,
    apiKeyHash,
    // As it was when the password was checked. If the password has been changed since, this session
    // is over before it begins.
    securityStamp: user.securityStamp,
    refreshTokenHash: await hashToken(refreshToken),
    // Nobody gets the refresh token of a session that began with the API key.
    refreshTokenExpiresAt: withApiKey ? now : refreshTokenExpiry(type),
    lastActiveAt: now,
    ...remembering,
  };
  const device = await drizzle(env.DB)
    .insert(devices)
    .values({ userId: user.id, identifier, createdAt: now, ...session })
    .onConflictDoUpdate({
      target: [devices.userId, devices.identifier],
      set: apiKeyHash
        ? {
            ...session,
            sessionId: sql`case when ${isSameKeySession(apiKeyHash, user.securityStamp)}
              then ${devices.sessionId} else ${sessionId} end`,
          }
        : session,
    })
    .returning()
    .get();
  return tokensAnswer(env, { user, device }, client, withApiKey ? undefined : refreshToken);
}

const liveSessions = (db: D1Database) =>
  drizzle(db)
    .select({ user: users, device: devices })
    .from(devices)
    .innerJoin(
      users,
      and(
        eq(users.id, devices.userId),
        eq(users.securityStamp, devices.securityStamp),
        or(isNull(devices.apiKeyHash), eq(devices.apiKeyHash, users.apiKeyHash)),
      ),
    );

/**
 * New tokens for a refresh token, whose lifetime starts again. The token itself stays the same: a
 * client that lost the answer, or asked twice at once, must not be signed out.
 */
export async function refreshSession(env: Env, refreshToken: string, client: ClientInfo) {
  const refreshTokenHash = await hashToken(refreshToken);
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

/**
 * Signs one device out: its session and refresh tokens stop working at once, and it is not remembered
 * any more. Given the session, it ends only that one, and not one that has begun on the device since.
 * Returns whether there was anything to end.
 */
export async function revokeSession(
  db: D1Database,
  device: Pick<Device, "userId" | "identifier"> & { sessionId?: string },
): Promise<boolean> {
  const { userId, identifier, sessionId } = device;
  const revoked = await drizzle(db)
    .delete(devices)
    .where(
      and(
        eq(devices.userId, userId),
        eq(devices.identifier, identifier),
        sessionId === undefined ? undefined : eq(devices.sessionId, sessionId),
      ),
    )
    .returning({ identifier: devices.identifier });
  return revoked.length > 0;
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

/**
 * The statements that end every session of the user but this one, for the batch that gives the user a
 * new security stamp. If that did not happen after all, they only delete sessions that were over.
 */
export function endOtherSessions(
  database: DrizzleD1Database,
  { user, device }: Session,
  newStamp: string,
) {
  const currentStamp = sql`(select security_stamp from users where id = ${user.id})`;
  return [
    database
      .update(devices)
      .set({ securityStamp: newStamp })
      .where(
        and(
          eq(devices.userId, user.id),
          eq(devices.identifier, device.identifier),
          // Not one that began on this device meanwhile, nor one that has been revoked.
          eq(devices.sessionId, device.sessionId),
          sql`${currentStamp} = ${newStamp}`,
        ),
      ),
    database
      .delete(devices)
      .where(and(eq(devices.userId, user.id), ne(devices.securityStamp, currentStamp))),
  ] as const;
}
