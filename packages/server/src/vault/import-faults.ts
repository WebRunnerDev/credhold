import type { MiddlewareHandler } from "hono";
import { ProtocolError } from "../http/protocol-error";

type ItemList = "ciphers" | "folders";

/** Runs `read` on every item, and has an error of it tell which item of the request it was. */
export const eachItem = <Item, Result>(
  list: ItemList,
  items: Item[],
  read: (item: Item, index: number) => Result,
): Result[] =>
  items.map((item, index) => {
    try {
      return read(item, index);
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
      throw new ProtocolError(error.message, error.status, error.code, [list, index]);
    }
  });

const LIST_NAMES: Record<string, string> = { ciphers: "Ciphers", folders: "Folders" };

/** The name of the item as the clients read it, such as "Ciphers[3]". */
function itemName([list, index]: readonly PropertyKey[]): string | undefined {
  const name = LIST_NAMES[String(list)];
  return name && typeof index === "number" ? `${name}[${index}]` : undefined;
}

/**
 * Has the errors of an import name the record or the folder they are about. The web and the CLI look
 * it up in what they import and show its name with the message (`handleServerError` in
 * libs/importer/src/services/import.service.ts of bitwarden/clients). They crash on the "" that our
 * other errors have for a key, so an error about no item in particular has no keys at all.
 */
export const nameFaultyItem: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.error) return;
  const body = await c.res.json<{ message: string }>();
  const item = c.error instanceof ProtocolError ? itemName(c.error.path) : undefined;
  c.res = Response.json(
    { ...body, validationErrors: item ? { [item]: [body.message] } : null },
    { status: c.res.status },
  );
};
