import { lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { unknownPaths } from "./db/schema";

/** Stands for whatever is not recorded as it came. */
const MASK = "*";

// Lowercase words, as in every fixed segment of the protocol: "collections_v2", "remove-2fa".
// Not ids, emails or tokens.
const PATH_WORDS = /^(?:[a-z]+\d{0,2}(?:[-_]\d{0,2}[a-z]+\d{0,2})*)?$/;
const MAX_SEGMENT_LENGTH = 40;
const MAX_SEGMENTS = 12;

const CLIENT_NAME = /^[a-z][a-z-]{0,19}$/;
const CLIENT_VERSION = /^\d{1,4}(?:\.\d{1,5}){1,3}$/;

const keepIf = (pattern: RegExp, value: string | null) =>
  value !== null && pattern.test(value) ? value : MASK;

const maskSegment = (segment: string) =>
  segment.length > MAX_SEGMENT_LENGTH ? MASK : keepIf(PATH_WORDS, segment);

function maskPath(pathname: string): string {
  // /icons/{host}/icon.png tells which sites are in a vault, and a host may be a plain word.
  if (pathname.startsWith("/icons/")) return `/icons/${MASK}`;

  const [, ...segments] = pathname.split("/");
  const kept = segments.slice(0, MAX_SEGMENTS).map(maskSegment);
  if (segments.length > MAX_SEGMENTS) kept.push(MASK);
  return `/${kept.join("/")}`;
}

const MAX_ROWS = 1000;
const REPEAT_AFTER_MS = 60 * 60_000;

/**
 * Records that a client asked for a path the server does not have, which is how we learn what a new
 * release of an official client needs. Anyone can send such a request, with anything in it, so:
 * - only values of the expected form are kept, and the query string and the body are not looked at;
 * - a full table takes no new rows, and a repeated request writes at most once an hour.
 *
 * Never rejects: a failed write only goes to the console, with the masked values at most.
 */
export async function recordUnknownPath(db: D1Database, request: Request): Promise<void> {
  const row = {
    path: maskPath(new URL(request.url).pathname),
    method: request.method,
    clientName: keepIf(CLIENT_NAME, request.headers.get("Bitwarden-Client-Name")),
    clientVersion: keepIf(CLIENT_VERSION, request.headers.get("Bitwarden-Client-Version")),
  };
  const now = Date.now();
  const isKnown = sql`(${unknownPaths.path}, ${unknownPaths.method}, ${unknownPaths.clientName}, ${unknownPaths.clientVersion}) = (${row.path}, ${row.method}, ${row.clientName}, ${row.clientVersion})`;

  const write = drizzle(db)
    .insert(unknownPaths)
    .select(
      sql`select ${row.path}, ${row.method}, ${row.clientName}, ${row.clientVersion}, ${now}
        where exists (select 1 from ${unknownPaths} where ${isKnown})
          or (select count(*) from ${unknownPaths}) < ${MAX_ROWS}`,
    )
    .onConflictDoUpdate({
      target: [
        unknownPaths.path,
        unknownPaths.method,
        unknownPaths.clientName,
        unknownPaths.clientVersion,
      ],
      set: { lastSeenAt: new Date(now) },
      setWhere: lt(unknownPaths.lastSeenAt, new Date(now - REPEAT_AFTER_MS)),
    });
  try {
    await write;
  } catch (error) {
    console.error("Could not write to the unknown path log", error);
  }
}
