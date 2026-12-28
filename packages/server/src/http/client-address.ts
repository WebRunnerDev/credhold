import type { Context } from "hono";

/** A network of this many groups of an IPv6 address, a /64, is the least that one customer gets. */
const NETWORK_GROUPS = 4;

/**
 * Where a request came from: an IPv4 address or an IPv6 network, whose single addresses anyone in it
 * has in plenty. Cloudflare sets the header itself, over whatever the client sent. Requests without it
 * share one address, so a zone must not remove it ("Remove visitor IP headers").
 */
export function clientAddress(c: Context): string {
  const address = c.req.header("CF-Connecting-IP") ?? "unknown";
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const before = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const zeros = Array(Math.max(0, 8 - before.length - after.length)).fill("0");
  return [...before, ...zeros, ...after].slice(0, NETWORK_GROUPS).join(":");
}
