import type { VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { listRecords, searchRecords } from "./records";

const record = (name: string, more: Partial<VaultRecord> = {}): VaultRecord => ({
  ...{ id: name, type: 1, name, favorite: false, reprompt: 0 },
  ...more,
});
const names = (records: VaultRecord[]) => records.map(({ name }) => name);

describe("the list of records", () => {
  it("is in the order of the alphabet, whatever the case, and counts numbers as numbers", () => {
    const records = ["server 10", "почта", "GitHub", "Банк", "Server 9", "apple"].map((name) =>
      record(name),
    );

    expect(names(listRecords(records, "ru"))).toEqual([
      ...["Банк", "почта", "apple", "GitHub", "Server 9", "server 10"],
    ]);
    expect(names(listRecords(records, "en"))).toEqual([
      ...["apple", "GitHub", "Server 9", "server 10", "Банк", "почта"],
    ]);
  });

  it("leaves out the records in the trash and in the archive", () => {
    const records = [
      record("kept"),
      record("in the trash", { deletedDate: "2026-12-01T00:00:00Z" }),
      record("in the archive", { archivedDate: "2026-12-01T00:00:00Z" }),
    ];

    expect(names(listRecords(records, "en"))).toEqual(["kept"]);
  });
});

describe("the search", () => {
  const records = listRecords(
    [
      record("GitHub", {
        login: { username: "Morlova", uris: [{ uri: "https://code.example.com/login" }, {}] },
      }),
      record("Почта", { login: { username: "maria@example.org", password: "github" } }),
      record("Door codes", { type: 2, notes: "github" }),
    ],
    "en",
  );
  const found = (query: string) => names(searchRecords(records, query));

  it.each([
    ["the name", "hub", ["GitHub"]],
    ["the name in another case", "ПОЧ", ["Почта"]],
    ["the username", "morl", ["GitHub"]],
    ["an address", "code.example", ["GitHub"]],
    ["several of them", "example", ["GitHub", "Почта"]],
    ["the text without the spaces around it", "  door ", ["Door codes"]],
    ["nothing that is there", "terraform", []],
  ])("goes by %s", (_, query, expected) => {
    expect(found(query)).toEqual(expected);
  });

  it("never matches a password or a note, which the list does not show", () => {
    expect(found("github")).toEqual(["GitHub"]);
  });

  it("takes й typed as one character for й saved as two", () => {
    const saved = listRecords([record("Мой банк".normalize("NFD"))], "ru");

    expect(searchRecords(saved, "мой")).toHaveLength(1);
  });

  it("without a query is the whole list", () => {
    expect(found("  ")).toEqual(names(records));
  });
});
