import { and, eq, exists, getTableColumns, type SQL, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { inChunks, MAX_PARAMETERS } from "../db/parameters";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";

// What a client sends is encrypted with the user key that it had when it sent it. If a rotation comes
// first, nobody could read it any more. So every write of encrypted content is on this condition.

/**
 * The user, if the user key is still the one of when they were read. Every rotation wraps the private
 * key anew, and nothing else does: a change of the password, the KDF or the email wraps the user key.
 */
export const withSameKey = ({ id, accountKeys }: User): SQL | undefined =>
  and(
    eq(users.id, id),
    sql`json_extract(${users.accountKeys}, '$.publicKeyEncryptionKeyPair.wrappedPrivateKey') = ${accountKeys.publicKeyEncryptionKeyPair.wrappedPrivateKey}`,
  );

export const hasSameKey = (database: DrizzleD1Database, user: User): SQL =>
  exists(database.select({ id: users.id }).from(users).where(withSameKey(user)));

export const keyChanged = () =>
  new ProtocolError("The user key has been changed. Sync and try again.");

/** Those of `withSameKey`. */
const KEY_PARAMETERS = 2;

/** The rows, in lists that each fit in one `insertWithSameKey`: every column of a row is a parameter. */
export const inStatements = <Row>(table: SQLiteTable, rows: Row[]): Row[][] =>
  inChunks(
    rows,
    Math.floor((MAX_PARAMETERS - KEY_PARAMETERS) / Object.keys(getTableColumns(table)).length),
  );

/** The statement that inserts the rows, or none of them if the user has another key by now. */
export function insertWithSameKey<Table extends SQLiteTable>(
  database: DrizzleD1Database,
  user: User,
  table: Table,
  rows: Table["$inferSelect"][],
) {
  const columns = Object.entries(getTableColumns(table));
  const values = rows.map((row) => {
    const parameters = columns.map(([name, column]) => sql`${sql.param(row[name], column)}`);
    return sql`(${sql.join(parameters, sql`, `)})`;
  });
  return database
    .insert(table)
    .select(
      sql`select * from (values ${sql.join(values, sql`, `)}) where ${hasSameKey(database, user)}`,
    );
}
