import { eq } from "drizzle-orm";
import { folders, records, type User } from "./db/schema";

// The access rule of every route, and which records and folders a user may reach. Not every check is
// here: vault/record-request.ts refuses the records of organizations, and vault/record-answer.ts
// answers `edit`, `viewPassword` and `permissions` as for the user's own record. Both must change when
// a user may reach other records.

type AccessRule =
  /** No session needed. */
  | "anyone"
  /** Needs a session (`signedIn`), and is about nothing but the user's own account. */
  | "signed in"
  /**
   * Needs a session, and has the id of a record in the path, or a list of them in the body. In the
   * path, someone else's record gets the same answer as one that does not exist: `ownRecords` below
   * keeps it out of the query. In a list, one such record refuses the whole request, while those that
   * do not exist are skipped. The top of vault/ids.ts tells why, and why the difference gives nothing away.
   */
  | "own record"
  /**
   * The same for folders and `ownFolders`. A folder to put a record in is checked too, on every route
   * that takes one, whatever its rule: see `checkFolder` in vault/records.ts. Only an import takes the
   * id of another user's folder for no id at all: see vault/import.ts.
   */
  | "own folder"
  /**
   * Needs a session, and has the id of a device in the path. Another user's device gets the same
   * answer as one that does not exist: test/devices.test.ts.
   */
  | "own device"
  /**
   * Needs a session, and has the whole vault in the body, records and folders with their ids. One of
   * another user refuses the request, as in the lists above. Every one of the user's own must be there.
   */
  | "own vault";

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
  "DELETE /api/devices/:id": "own device",
  "GET /api/accounts/profile": "signed in",
  "PUT /api/accounts/profile": "signed in",
  "POST /api/accounts/profile": "signed in",
  "GET /api/accounts/keys": "signed in",
  "GET /api/accounts/revision-date": "signed in",
  "POST /api/accounts/verify-password": "signed in",
  "POST /api/accounts/kdf": "signed in",
  "POST /api/accounts/password": "signed in",
  "POST /api/accounts/security-stamp": "signed in",
  "POST /api/accounts/api-key": "signed in",
  "POST /api/accounts/rotate-api-key": "signed in",
  "DELETE /api/accounts": "signed in",
  "POST /api/accounts/key-management/user-key-id": "signed in",
  "GET /api/accounts/key-management/key-rotation-data": "signed in",
  "POST /api/accounts/key-management/rotate-user-account-keys": "own vault",
  "POST /api/accounts/key-management/rotate-user-keys": "own vault",
  "POST /api/accounts/email-token": "signed in",
  "POST /api/accounts/email": "signed in",

  "GET /api/two-factor": "signed in",
  "POST /api/two-factor/get-authenticator": "signed in",
  "PUT /api/two-factor/authenticator": "signed in",
  "DELETE /api/two-factor/authenticator": "signed in",
  "POST /api/two-factor/get-recover": "signed in",

  "GET /api/ciphers": "signed in",
  "POST /api/ciphers": "signed in",
  "POST /api/ciphers/import": "signed in",
  "GET /api/ciphers/:id{[0-9a-f-]{36}}": "own record",
  "GET /api/ciphers/:id{[0-9a-f-]{36}}/details": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}/partial": "own record",
  "PUT /api/ciphers/move": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}/delete": "own record",
  "PUT /api/ciphers/delete": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}/restore": "own record",
  "PUT /api/ciphers/restore": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}/archive": "own record",
  "PUT /api/ciphers/archive": "own record",
  "PUT /api/ciphers/:id{[0-9a-f-]{36}}/unarchive": "own record",
  "PUT /api/ciphers/unarchive": "own record",
  "DELETE /api/ciphers/:id{[0-9a-f-]{36}}": "own record",
  "DELETE /api/ciphers": "own record",
  "POST /api/ciphers/purge": "signed in",

  "GET /api/folders": "signed in",
  "POST /api/folders": "signed in",
  "GET /api/folders/:id{[0-9a-f-]{36}}": "own folder",
  "PUT /api/folders/:id{[0-9a-f-]{36}}": "own folder",
  "DELETE /api/folders/:id{[0-9a-f-]{36}}": "own folder",
  "DELETE /api/folders": "own folder",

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

/** The folders that the user may reach, for reading and writing. A folder is never shared. */
export const ownFolders = (user: User) => eq(folders.userId, user.id);
