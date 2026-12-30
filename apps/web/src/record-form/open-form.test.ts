import type { VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { draftOf, newDraft, type RecordDraft } from "./draft";
import { afterUnlock } from "./open-form";

const record: VaultRecord = {
  ...{ id: "1", type: 1, name: "Mail", favorite: false, reprompt: 0 },
  login: { username: "alice" },
  revisionDate: "2026-12-01T10:00:00.000Z",
};
const later = { ...record, revisionDate: "2026-12-02T10:00:00.000Z" };
const withName = (draft: RecordDraft, name: string): RecordDraft => ({
  ...draft,
  values: { ...draft.values, name },
});
const edited = withName(draftOf(record), "Work mail");

describe("the form after an unlock", () => {
  it("opens with the unsaved changes", () => {
    const created = withName(newDraft(2), "Idea");

    expect(afterUnlock({ draft: edited }, [record])).toEqual({
      ...{ form: { draft: edited, isRestored: true }, selectedId: "1" },
    });
    expect(afterUnlock({ draft: created }, [record])).toEqual({
      form: { draft: created, isRestored: true },
    });
  });

  it("says at once that the record was changed or deleted elsewhere", () => {
    expect(afterUnlock({ draft: edited }, [later]).form?.failure).toBe("out-of-date");
    expect(afterUnlock({ draft: edited }, []).form?.failure).toBe("record-gone");
  });

  it("stays closed if the record already has the changes", () => {
    const saved = { ...later, name: "Work mail" };

    expect(afterUnlock({ draft: edited }, [saved])).toEqual({ selectedId: "1" });
  });

  it("stays closed without a draft, and tells of one that could not be opened", () => {
    expect(afterUnlock(undefined, [record])).toEqual({});
    expect(afterUnlock({}, [record])).toEqual({ isLost: true });
  });
});
