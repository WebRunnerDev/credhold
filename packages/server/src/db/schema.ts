import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { AccountKeys, MasterPasswordUnlock, V2UpgradeToken } from "../accounts/account-data";
import type { FolderContent, RecordContent } from "../vault/content";

/** The latest run of each scheduled job. */
export const jobRuns = sqliteTable("job_runs", {
  job: text("job").primaryKey(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }).notNull(),
});

/** Requests that no route answered, one row per distinct request. See system/unknown-paths.ts. */
export const unknownPaths = sqliteTable(
  "unknown_paths",
  {
    path: text("path").notNull(),
    method: text("method").notNull(),
    clientName: text("client_name").notNull(),
    clientVersion: text("client_version").notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.path, table.method, table.clientName, table.clientVersion] }),
  ],
);

/**
 * How many attempts an address or an email has used up lately. See auth/attempt-limit.ts. A row whose
 * time has come means nothing any more, and the nightly job deletes it.
 */
export const attempts = sqliteTable("attempts", {
  /** A keyed hash: the table does not tell who tried, nor for which email. */
  key: text("key").primaryKey(),
  /** Every attempt moves it one period further. */
  forgottenAt: integer("forgotten_at", { mode: "timestamp_ms" }).notNull(),
});

/** Who may register while registration is by the list. Filled by hand until it has a page. */
export const emailAllowlist = sqliteTable(
  "email_allowlist",
  { email: text("email").primaryKey() },
  // Refuses ASCII capitals and spaces around the address: with them it would never match. SQLite
  // lets through other capitals (É), tabs and line breaks, and such an address never matches either.
  (table) => [check("email_normalized", sql`${table.email} = lower(trim(${table.email}))`)],
);

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  /** Trimmed and in lowercase, as the clients use it for the salt. */
  email: text("email").notNull().unique(),
  name: text("name"),
  masterPasswordHint: text("master_password_hint"),
  /** The hash of the client's hash, and how it was made (ADR 0003). See auth/password-hash.ts. */
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  passwordHashAlgorithm: text("password_hash_algorithm").notNull(),
  passwordHashIterations: integer("password_hash_iterations").notNull(),
  /** The wrapped user key, its id and the KDF of the client, with any field we do not know. */
  masterPasswordUnlock: text("master_password_unlock", { mode: "json" })
    .$type<MasterPasswordUnlock>()
    .notNull(),
  /** The other keys of the account, v1 or v2, with any field we do not know. */
  accountKeys: text("account_keys", { mode: "json" }).$type<AccountKeys>().notNull(),
  /**
   * Set when a rotation has made the account v2 without ending its sessions: with it a client that
   * still has the v1 user key gets the new one. The next rotation clears it.
   */
  v2UpgradeToken: text("v2_upgrade_token", { mode: "json" }).$type<V2UpgradeToken>(),
  /**
   * Replaced to end every session of the account at once. Empty for accounts from before this column,
   * which is as good as any other value: it is only ever compared.
   */
  securityStamp: text("security_stamp").notNull().default(""),
  /** Null while TOTP is off. Sealed, see auth/sealed.ts, so never the same twice even for one secret. */
  totpSecret: text("totp_secret"),
  /**
   * The time step of the last code that was accepted. It and those before it are used up. It stays
   * when TOTP is turned off: the same secret can be turned on again, and its used codes must not be.
   */
  totpLastStep: integer("totp_last_step"),
  /**
   * The recovery code, sealed to be shown again, and its SHA-256 to be checked. Both are null until
   * TOTP is first turned on. They stay when it is turned off, so that a code written down is good for
   * the next authenticator too.
   */
  recoveryCode: text("recovery_code"),
  recoveryCodeHash: text("recovery_code_hash"),
  /** The same two for the API key. Null until the user first asks for it. See auth/api-key.ts. */
  apiKey: text("api_key"),
  apiKeyHash: text("api_key_hash"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /**
   * When anything that sync returns last changed. See revision.ts. Zero for accounts from before this
   * column: nothing has changed since, and a client that has never synced does not look at it.
   */
  revisedAt: integer("revised_at", { mode: "timestamp_ms" }).notNull().default(sql`0`),
});

export type User = typeof users.$inferSelect;

/** Where a user has signed in: one row, and at most one session, per device. See auth/sessions.ts. */
export const devices = sqliteTable(
  "devices",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Made up by the client, so two users may have the same one: they share the device. */
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    /** A number from the DeviceType enum of the official clients. */
    type: integer("type").notNull(),
    /**
     * New at every sign-in, so that the session tokens of the session before it stop working. Only a
     * sign-in with the same API key again goes on with the same session.
     */
    sessionId: text("session_id").notNull(),
    /** That of the user when the session began. The session is over once they differ. */
    securityStamp: text("security_stamp").notNull(),
    /**
     * That of the API key which the session began with, or null if it began with the master password.
     * The session is over once the user has another key.
     */
    apiKeyHash: text("api_key_hash"),
    /** SHA-256. The token itself is never stored. A session of an API key has none that is good. */
    refreshTokenHash: text("refresh_token_hash").notNull().unique(),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }).notNull(),
    /** Set if the device is remembered: it signs in without a code. See auth/second-factor.ts. */
    rememberTokenHash: text("remember_token_hash"),
    rememberTokenExpiresAt: integer("remember_token_expires_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastActiveAt: integer("last_active_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.identifier] })],
);

export type Device = typeof devices.$inferSelect;

/**
 * The records of every vault. Columns hold only what the server decides or selects by, and win over
 * the document (ADR 0011). What each user has of their own, such as the folder, does not belong here.
 */
export const records = sqliteTable(
  "records",
  {
    id: text("id").primaryKey(),
    /**
     * The owner. Always set today: null is left for a record of an organization, since SQLite cannot
     * drop a NOT NULL later without building the table anew.
     */
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** A number from the CipherType enum of the official clients. */
    type: integer("type").notNull(),
    /** What the client sent, with camelCase names and any field we do not know. */
    content: text("content", { mode: "json" }).$type<RecordContent>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    revisedAt: integer("revised_at", { mode: "timestamp_ms" }).notNull(),
    /** When it was put in the trash, or null if it is not there. See vault/trash-expiry.ts. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("records_user_id").on(table.userId),
    // For the nightly job, which would otherwise read every record of the server.
    index("records_deleted_at").on(table.deletedAt).where(sql`${table.deletedAt} is not null`),
  ],
);

export type StoredRecord = typeof records.$inferSelect;

/** The folders of every user. As with records, only what the server needs is in columns. */
export const folders = sqliteTable(
  "folders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** What the client sent: the name, and any field we do not know. */
    content: text("content", { mode: "json" }).$type<FolderContent>().notNull(),
    revisedAt: integer("revised_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("folders_user_id").on(table.userId)],
);

export type StoredFolder = typeof folders.$inferSelect;

/**
 * What a user has set for themselves on a record they can reach, theirs or not (ADR 0011). A record
 * without a row here is in no folder, not a favorite and not archived.
 */
export const recordPreferences = sqliteTable(
  "record_preferences",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordId: text("record_id")
      .notNull()
      .references(() => records.id, { onDelete: "cascade" }),
    /**
     * A folder of the same user: vault/records.ts and vault/import.ts see to that. Its records stay
     * when it is deleted.
     */
    folderId: text("folder_id").references(() => folders.id, { onDelete: "set null" }),
    favorite: integer("favorite", { mode: "boolean" }).notNull().default(false),
    /** When the user archived it, or null if it is not in their archive. */
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.recordId] }),
    // For the deletion of a record and of a folder, which look their rows up here.
    index("record_preferences_record_id").on(table.recordId),
    index("record_preferences_folder_id").on(table.folderId),
  ],
);
