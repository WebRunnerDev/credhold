import { DrizzleQueryError } from "drizzle-orm";
import type { Context } from "hono";
import type { z } from "zod";

/** A refusal whose message the client shows to the user. */
export class ProtocolError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 = 400,
  ) {
    super(message);
  }
}

/** The shape of errors that every official client reads, as in Vaultwarden 1.38.0 (src/error.rs). */
const errorBody = (message: string) => ({
  message,
  validationErrors: { "": [message] },
  errorModel: { message, object: "error" },
  error: "",
  error_description: "",
  exceptionMessage: null,
  exceptionStackTrace: null,
  innerExceptionMessage: null,
  object: "error",
});

export function answerError(error: Error, c: Context): Response {
  if (error instanceof ProtocolError) return c.json(errorBody(error.message), error.status);
  // The message of a failed query quotes its parameters: emails, password hashes and keys.
  console.error("Request failed", error instanceof DrizzleQueryError ? error.cause : error);
  return c.json(errorBody("Internal server error"), 500);
}

/** Some clients send field names in PascalCase, some in camelCase, some mix the two in one body. */
function toCamelCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toCamelCase);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name.charAt(0).toLowerCase() + name.slice(1),
      toCamelCase(field),
    ]),
  );
}

/** Reads a JSON body with field names in either case. The schema sees them in camelCase. */
export async function readBody<Schema extends z.ZodType>(
  c: Context,
  schema: Schema,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = toCamelCase(await c.req.json());
  } catch (error) {
    // Also nesting too deep to walk. Anything else, such as a body over the limit, is not ours.
    if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
    throw new ProtocolError("The request body is not valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  // Zod names the field and what was expected of it, not the value.
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".");
  const reason = issue?.message ?? "Invalid request";
  throw new ProtocolError(field ? `${field}: ${reason}` : reason);
}
