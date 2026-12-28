/** Path prefixes of the protocol that the official clients speak. */
export const PROTOCOL_PREFIXES = ["/api", "/identity", "/notifications", "/icons"];

/** Every prefix that Hono answers for, unknown paths included. Everything else is a page. */
export const SERVER_PREFIXES = [...PROTOCOL_PREFIXES, "/credhold/v1"];

export const isServerPath = (pathname: string) =>
  SERVER_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
