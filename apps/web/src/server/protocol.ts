import { DrizzleQueryError } from "drizzle-orm";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

/** A refusal whose message the client shows to the user. */
export class ProtocolError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 404 | 413 = 400,
    /** Clients act on it, not only show the message: "invalid_grant" signs them out. */
    readonly code = "",
  ) {
    super(message);
  }
}

/** The shape of errors that every official client reads, as in Vaultwarden 1.38.0 (src/error.rs). */
const errorBody = (message: string, code = "") => ({
  message,
  validationErrors: { "": [message] },
  errorModel: { message, object: "error" },
  error: code,
  error_description: "",
  exceptionMessage: null,
  exceptionStackTrace: null,
  innerExceptionMessage: null,
  object: "error",
});

export function answerError(error: Error, c: Context): Response {
  if (error instanceof ProtocolError) {
    return c.json(errorBody(error.message, error.code), error.status);
  }
  // The message of a failed query quotes its parameters: emails, password hashes and keys.
  console.error("Request failed", error instanceof DrizzleQueryError ? error.cause : error);
  return c.json(errorBody("Internal server error"), 500);
}

export const limitBody = (maxSize: number, status: 400 | 413 = 413) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new ProtocolError("The request is too large", status);
    },
  });

/** Only the length of an id, so that "/organization-details" and the like stay unknown paths. */
export const ID_PATH = "/:id{[0-9a-f-]{36}}";

/** Far above what any client sends, and far below what could exhaust the stack later. */
const MAX_NESTING = 100;

const isNestedWithin = (value: unknown, levels: number): boolean =>
  typeof value !== "object" ||
  value === null ||
  (levels > 0 && Object.values(value).every((field) => isNestedWithin(field, levels - 1)));

/**
 * Some clients send field names in PascalCase, some in camelCase, some mix the two in one body.
 * Renames only the fields of this object: what is inside them may be unknown to us and must stay as
 * it was sent. A field also keeps its name when the object has the camelCase one too.
 */
function toCamelCase(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => {
      const camelCase = name.charAt(0).toLowerCase() + name.slice(1);
      return [Object.hasOwn(value, camelCase) ? name : camelCase, field];
    }),
  );
}

/** An object inside a body whose fields we know. It needs this to have its names in either case. */
export const inEitherCase = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess(toCamelCase, schema);

/** The same for an object that keeps the fields we do not know. */
export const looseObject = <Shape extends z.ZodRawShape>(shape: Shape) =>
  inEitherCase(z.looseObject(shape));

/**
 * Reads a JSON body with field names in either case. The schema sees those of the body itself in
 * camelCase, and wraps every object inside it in `inEitherCase`.
 */
export async function readBody<Schema extends z.ZodType>(
  c: Context,
  schema: Schema,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch (error) {
    // Anything else, such as a body over the limit, is not ours.
    if (!(error instanceof SyntaxError)) throw error;
    throw new ProtocolError("The request body is not valid JSON.");
  }
  if (!isNestedWithin(body, MAX_NESTING)) {
    throw new ProtocolError("The request body is nested too deep.");
  }
  const parsed = schema.safeParse(toCamelCase(body));
  if (parsed.success) return parsed.data;
  // Zod names the field and what was expected of it, not the value.
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".");
  const reason = issue?.message ?? "Invalid request";
  throw new ProtocolError(field ? `${field}: ${reason}` : reason);
}

/** The fields of a body that are to be kept. `names` are those that are not, in lowercase. */
export const omitFields = (body: object, names: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(body).filter(([name]) => !names.has(name.toLowerCase())));
