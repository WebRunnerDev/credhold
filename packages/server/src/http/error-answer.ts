import { DrizzleQueryError } from "drizzle-orm";
import type { Context } from "hono";
import { ProtocolError } from "./protocol-error";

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
