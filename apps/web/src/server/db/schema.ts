import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
