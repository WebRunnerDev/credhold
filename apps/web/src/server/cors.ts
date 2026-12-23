import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

/** Origins of the official clients that are the same on every machine. */
const FIXED_ORIGINS = new Set([
  // Browser extension in the Chrome, Chrome beta, Edge and Opera stores.
  "chrome-extension://nngceckbapebfimnlniiiahkandclblb",
  "chrome-extension://hccnnhgbibccigepcmlgppchkpfdophk",
  "chrome-extension://jbkfoedolllekgbhcbcoahefnbanhhlh",
  "chrome-extension://ccnckbpmaceehanjmeomladnmlffdjgn",
  // Desktop app: file:// by default, the custom scheme once its rollout is finished.
  // The official server also lists file:// as the Safari extension's origin.
  "file://",
  "bw-desktop-file://bundle",
]);

/**
 * Firefox and Safari give an extension a random UUID per installation, so one extension cannot be
 * told from another here. Never let a cookie authenticate a path that this middleware covers.
 */
const PER_INSTALL_ORIGIN = new RegExp(`^(?:moz-extension|safari-web-extension)://${UUID}$`, "i");

const isOfficialClientOrigin = (origin: string) =>
  FIXED_ORIGINS.has(origin) || PER_INSTALL_ORIGIN.test(origin);

// allowHeaders is left out on purpose: the requested ones are echoed back, as the official server
// does, so a header added by a client release does not lock that client out.
const allowOrigin = cors({ origin: (origin) => origin, credentials: true });

/** CORS for the official clients. Any other origin gets no Access-Control-* header at all. */
export const officialClientCors = createMiddleware(async (c, next) => {
  if (isOfficialClientOrigin(c.req.header("Origin") ?? "")) {
    return allowOrigin(c, next);
  }
  await next();
  c.header("Vary", "Origin", { append: true });
});
