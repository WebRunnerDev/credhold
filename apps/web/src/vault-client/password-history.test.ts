import { RecordType, type VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { withHistory } from "./password-history";

const now = new Date("2026-12-30T10:00:00.000Z");
const NOW = "2026-12-30T10:00:00.000Z";
const EARLIER = "2025-05-05T05:05:05.000Z";
const before: VaultRecord = {
  ...{ type: RecordType.Login, id: "1", name: "Mail", favorite: false, reprompt: 0 },
  login: { username: "alice", password: "first", passwordRevisionDate: EARLIER },
  fields: [
    { type: 1, name: "PIN", value: "1111" },
    { type: 0, name: "City", value: "Almaty" },
    { type: 1, value: "of no name" },
  ],
  passwordHistory: [{ password: "zeroth", lastUsedDate: EARLIER }],
};
const history = (after: VaultRecord) => withHistory(after, before, now).passwordHistory;

describe("the password history of an edited record", () => {
  it("gets a replaced password on top, and the login the date of it", () => {
    for (const password of ["second", undefined]) {
      const after = withHistory({ ...before, login: { ...before.login, password } }, before, now);

      expect(after.passwordHistory).toEqual([
        { password: "first", lastUsedDate: NOW },
        { password: "zeroth", lastUsedDate: EARLIER },
      ]);
      expect(after.login).toEqual({ username: "alice", password, passwordRevisionDate: NOW });
    }
  });

  it("stays as it was when only something else is changed", () => {
    const after = { ...before, name: "Post", login: { ...before.login, username: "bob" } };
    expect(withHistory(after, before, now)).toEqual(after);
  });

  it("gets a hidden field that is replaced, renamed or removed, with its name", () => {
    const [, city, unnamed] = before.fields ?? [];
    const kept = city && unnamed ? [city, unnamed] : [];
    for (const pin of [
      [{ type: 1, name: "PIN", value: "2222" }],
      [{ type: 1, name: "Code", value: "1111" }],
      [{ type: 0, name: "PIN", value: "1111" }],
      [],
    ]) {
      expect(history({ ...before, fields: [...pin, ...kept] })).toEqual([
        { password: "PIN: 1111", lastUsedDate: NOW },
        { password: "zeroth", lastUsedDate: EARLIER },
      ]);
    }
    expect(history({ ...before, fields: before.fields?.slice(0, 1) })).toEqual(
      before.passwordHistory,
    );
  });

  it("keeps the five latest", () => {
    const passwordHistory = ["a", "b", "c", "d", "e"].map((password) => ({
      ...{ password, lastUsedDate: EARLIER },
    }));
    const long = { ...before, passwordHistory };
    const after = withHistory({ ...long, login: { password: "second" } }, long, now);
    expect(after.passwordHistory?.map(({ password }) => password)).toEqual([
      ...["first", "a", "b", "c", "d"],
    ]);
  });

  it("does not begin with a password that there was not", () => {
    const empty = { ...before, login: {}, fields: undefined, passwordHistory: undefined };
    const after = withHistory({ ...empty, login: { password: "new" } }, empty, now);
    expect(after.passwordHistory).toBeUndefined();
    expect(after.login).toEqual({ password: "new" });
  });
});
