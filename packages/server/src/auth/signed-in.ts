import { createMiddleware } from "hono/factory";
import { ProtocolError } from "../http/protocol-error";
import { findSession, type Session } from "./sessions";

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
