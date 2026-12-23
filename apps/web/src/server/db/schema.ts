import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** The latest run of each scheduled job. */
export const jobRuns = sqliteTable("job_runs", {
  job: text("job").primaryKey(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }).notNull(),
});
