import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import { toCamelCase } from "./field-names";
import { ProtocolError } from "./protocol-error";

export const limitBody = (maxSize: number, status: 400 | 413 = 413) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new ProtocolError("The request is too large", status);
    },
  });

/** Far above what any client sends, and far below what could exhaust the stack later. */
const MAX_NESTING = 100;

const isNestedWithin = (value: unknown, levels: number): boolean =>
  typeof value !== "object" ||
  value === null ||
  (levels > 0 && Object.values(value).every((field) => isNestedWithin(field, levels - 1)));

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
  throw new ProtocolError(field ? `${field}: ${reason}` : reason, 400, "", issue?.path);
}
