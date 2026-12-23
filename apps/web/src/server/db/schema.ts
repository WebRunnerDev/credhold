import { sql } from "drizzle-orm";
import { check, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { AccountKeys, MasterPasswordUnlock } from "../account-data";

/** The latest run of each scheduled job. */
export const jobRuns = sqliteTable("job_runs", {
  job: text("job").primaryKey(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }).notNull(),
});

/** Requests that no route answered, one row per distinct request. See unknown-paths.ts. */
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
  /** The hash of the client's hash, and how it was made (ADR 0003). See password-hash.ts. */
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
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});
