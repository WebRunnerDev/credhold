import { eq } from "drizzle-orm";
import { records, type User } from "./db/schema";

// The access rule of every route, and which records a user may reach. Not every check is here:
// records.ts refuses the records of organizations, and answers `edit`, `viewPassword` and
// `permissions` as for the user's own record. Both must change when a user may reach other records.

type AccessRule =
  /** No session needed. */
  | "anyone"
  /** Needs a session (`signedIn`), and is about nothing but the user's own account. */
  | "signed in"
  /**
   * Needs a session, and has the id of a record in the path. Someone else's record gets the same
   * answer as one that does not exist: `ownRecords` below keeps it out of the query.
   */
  | "own record";

/**
 * The rule of every route, by its method and path as Hono has them. test/access-rules.test.ts fails
 * if a route is not here, and checks that each route does what its rule says.
 */
export const ACCESS_RULES: Record<string, AccessRule> = {
  "GET /credhold/v1/health": "anyone",

  "POST /identity/accounts/register/send-verification-email": "anyone",
  "POST /identity/accounts/register/verification-email-clicked": "anyone",
  "POST /identity/accounts/register/finish": "anyone",
  "POST /identity/accounts/prelogin": "anyone",
  "POST /identity/accounts/prelogin/password": "anyone",
  "POST /identity/connect/token": "anyone",

  "GET /api/alive": "anyone",
  "GET /api/now": "anyone",
  "GET /api/version": "anyone",
  "GET /api/config": "anyone",
  "GET /api/devices/knowndevice": "anyone",

  "GET /api/sync": "signed in",
  "GET /api/settings/domains": "signed in",
  "GET /api/devices": "signed in",
  "GET /api/accounts/profile": "signed in",
  "PUT /api/accounts/profile": "signed in",
  "POST /api/accounts/profile": "signed in",
  "GET /api/accounts/keys": "signed in",
  "GET /api/accounts/revision-date": "signed in",
  "POST /api/accounts/verify-password": "signed in",
  "POST /api/accounts/kdf": "signed in",
  "POST /api/accounts/key-management/user-key-id": "signed in",

  "GET /api/ciphers": "signed in",
  "POST /api/ciphers": "signed in",
  "GET /api/ciphers/:id{[0-9a-f-]{36}}": "own record",
  "GET /api/ciphers/:id{[0-9a-f-]{36}}/details": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}": "own record",

  // Attachments are disabled: the answer is the same whatever the record.
  "POST /api/ciphers/:id/attachment": "own record",
  "POST /api/ciphers/:id/attachment-admin": "own record",
  "POST /api/ciphers/:id/attachment/v2": "own record",
  "GET /api/ciphers/:id/attachment/:attachmentId": "own record",
  "POST /api/ciphers/:id/attachment/:attachmentId": "own record",
  "DELETE /api/ciphers/:id/attachment/:attachmentId": "own record",
  "GET /api/ciphers/:id/attachment/:attachmentId/admin": "own record",
  "DELETE /api/ciphers/:id/attachment/:attachmentId/admin": "own record",
  "POST /api/ciphers/:id/attachment/:attachmentId/:action{share|delete|delete-admin}": "own record",

  // Sends are disabled: nobody has any.
  "GET /api/sends": "signed in",
  "POST /api/sends": "signed in",
  "POST /api/sends/file/v2": "signed in",
  "GET /api/sends/:id": "signed in",
  "PUT /api/sends/:id": "signed in",
  "DELETE /api/sends/:id": "signed in",
  "PUT /api/sends/:id/remove-password": "signed in",
  "POST /api/sends/:id/file/:fileId": "signed in",

  "GET /notifications/hub": "anyone",
  "GET /notifications/anonymous-hub": "anyone",
  "GET /icons/:host/icon.png": "anyone",
};

/**
 * The records that the user may reach, as a condition for a query. Only their own. It guards both
 * reading and writing, so a record that the user may only read must not be let in here alone.
 */
export const ownRecords = (user: User) => eq(records.userId, user.id);
