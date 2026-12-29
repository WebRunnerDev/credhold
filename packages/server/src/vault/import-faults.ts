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
