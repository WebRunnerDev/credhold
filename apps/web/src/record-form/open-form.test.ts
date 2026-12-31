import type { VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { asNew, draftOf, newDraft, type RecordDraft } from "./draft";
import { afterUnlock } from "./open-form";

const record: VaultRecord = {
  ...{ id: "1", type: 1, name: "Mail", favorite: false, reprompt: 0 },
  login: { username: "alice" },
  revisionDate: "2026-12-01T10:00:00.000Z",
};
const later = { ...record, revisionDate: "2026-12-02T10:00:00.000Z" };
const NO_SAVES = { createdFrom: () => undefined, isOwnChange: () => false };
const withName = (draft: RecordDraft, name: string): RecordDraft => ({
  ...draft,
  values: { ...draft.values, name },
});
const edited = withName(draftOf(record), "Work mail");

describe("the form after an unlock", () => {
  it("opens with the unsaved changes", () => {
    const created = withName(newDraft(2), "Idea");

    expect(afterUnlock({ draft: edited }, [record], NO_SAVES)).toEqual({
      ...{ form: { draft: edited, isRestored: true }, selectedId: "1" },
    });
    expect(afterUnlock({ draft: created }, [record], NO_SAVES)).toEqual({
      form: { draft: created, isRestored: true },
    });
  });

  it("says at once that the record was changed or deleted elsewhere", () => {
    expect(afterUnlock({ draft: edited }, [later], NO_SAVES).form?.failure).toBe("out-of-date");
    expect(afterUnlock({ draft: edited }, [], NO_SAVES).form?.failure).toBe("record-gone");
  });

  it("says that a record in the trash is gone, and opens as usual for one in the archive", () => {
    const deleted = { ...record, deletedDate: "2026-12-03T10:00:00.000Z" };
    const archived = { ...record, archivedDate: "2026-12-03T10:00:00.000Z" };

    expect(afterUnlock({ draft: edited }, [deleted], NO_SAVES).form?.failure).toBe("record-gone");
    expect(afterUnlock({ draft: edited }, [archived], NO_SAVES)).toEqual({
      ...{ form: { draft: edited, isRestored: true }, selectedId: "1" },
    });
  });

  it("stays closed if the record already has the changes", () => {
    const saved = { ...later, name: "Work mail" };

    expect(afterUnlock({ draft: edited }, [saved], NO_SAVES)).toEqual({ selectedId: "1" });
  });

  it("stays closed if only the folder, which the user left alone, is another one", () => {
    const moved = { ...later, name: "Work mail", folderId: "work" };
    const toHome = { ...edited, values: { ...edited.values, folderId: "home" } };

    expect(afterUnlock({ draft: edited }, [moved], NO_SAVES)).toEqual({ selectedId: "1" });
    expect(afterUnlock({ draft: toHome }, [moved], NO_SAVES).form?.failure).toBe("out-of-date");
  });

  it("stays closed if the server has taken the new record", () => {
    const created = withName(draftOf(record), "Mail");
    const draft = { ...created, original: undefined };
    const createdFrom = (form: string) => (form === draft.form ? "1" : "");
    const saves = { createdFrom, isOwnChange: () => true };
    const renamed = withName(draft, "Mail 2");

    expect(afterUnlock({ draft }, [record], saves)).toEqual({ selectedId: "1" });
    expect(afterUnlock({ draft: renamed }, [record], saves).form).toEqual({
      ...{ draft: renamed, isRestored: true },
    });
    const isEditedElsewhere = { createdFrom, isOwnChange: () => false };
    expect(afterUnlock({ draft: renamed }, [record], isEditedElsewhere).form?.failure).toBe(
      "out-of-date",
    );
  });

  it("goes on with a new record in place of one that is gone", () => {
    const draft = asNew(edited);
    const created = { ...later, id: "2", name: "Work mail" };
    const saves = { ...NO_SAVES, createdFrom: (form: string) => (form === draft.form ? "2" : "") };

    expect(afterUnlock({ draft }, [], NO_SAVES)).toEqual({ form: { draft, isRestored: true } });
    expect(afterUnlock({ draft }, [created], saves)).toEqual({ selectedId: "2" });
  });

  it("does not take the user's own save for a change on another device", () => {
    const isOwnChange = (id: string, from: string | undefined, to: string) =>
      id === "1" && from === record.revisionDate && to === later.revisionDate;

    const { form } = afterUnlock({ draft: edited }, [later], { ...NO_SAVES, isOwnChange });

    expect(form).toEqual({ draft: edited, isRestored: true });
  });

  it("stays closed without a draft, and tells of one that could not be opened", () => {
    expect(afterUnlock(undefined, [record], NO_SAVES)).toEqual({});
    expect(afterUnlock({}, [record], NO_SAVES)).toEqual({ isLost: true });
  });
});
