import type { VaultRecord } from "@credhold/crypto";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Alert } from "../components/ui/alert";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { cn } from "../lib/class-names";
import { draftOf, type EditedType, isChanged, newDraft } from "../record-form/draft";
import { nameOf } from "../record-form/draft-name";
import {
  afterUnlock,
  notDeleted,
  type OpenForm,
  recordOf,
  savedFrom,
} from "../record-form/open-form";
import { RecordEditor } from "../record-form/record-editor";
import { useUnsaved } from "../record-form/use-unsaved";
import { getAccess } from "../session/access";
import { focusMainContent, MAIN_ID } from "../shell/main-content";
import { Page } from "../shell/page";
import { usePreferences, useText } from "../shell/preferences";
import type { Vault } from "../vault-client/vault-client";
import { RecordList, type Selection } from "./record-list";
import type { SavedRecord } from "./record-rows";
import { RecordView } from "./record-view";
import { listRecords, searchRecords } from "./records";
import { usePanes } from "./use-panes";
import { VaultMenu } from "./vault-menu";
import { VaultNavigation } from "./vault-navigation";

interface OpenVaultProps {
  email: string;
  vault: Vault;
  /** The records whose save is under way. */
  savingIds: string[];
}

/**
 * The open vault: the navigation, the list of records and the record view or the form. What it keeps
 * of the records is their ids and what is in the form; the records themselves are in `vault`. All of
 * it goes away at a lock, and the unsaved changes are encrypted first.
 */
export function OpenVault({ email, vault, savingIds }: OpenVaultProps) {
  const { vault: text, records: recordsText, recordForm: formText } = useText();
  const { language } = usePreferences();
  const records = useMemo(() => listRecords(vault.records, language), [vault, language]);
  // Only after an unlock, and not each time that the user comes back from another page.
  const [isOpening] = useState(() => getAccess().isOpening);
  const [start] = useState(() => afterUnlock(getAccess().restored, vault.records, getAccess()));
  const opening = (delay: string) => isOpening && cn("animate-unlock", delay);

  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<Selection | undefined>(
    start.selectedId ? { id: start.selectedId, isHeld: false } : undefined,
  );
  const [isConfirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState<"lost" | "gone" | undefined>(
    start.isLost ? "lost" : undefined,
  );
  const [saved, setSaved] = useState<SavedRecord & { isNew: boolean }>();
  /** The save whose motion in the list is still to come. It runs once. */
  const [unseen, setUnseen] = useState<SavedRecord>();
  const forgetUnseen = useCallback(() => setUnseen(undefined), []);
  const list = useRef<HTMLElement>(null);
  const unsaved = useUnsaved(start.form);
  const { form, getDraft, open, close, write, leave, asked, settle, isSaving, setSaving } = unsaved;
  const { recordPane, isRecordOpen, showRecord, showList } = usePanes({
    isRecordFirst: start.form !== undefined,
    onList: close,
  });

  useEffect(() => {
    getAccess().isOpening = false;
    getAccess().forgetRestored();
    // The form of the unlock is gone, and the keyboard goes on from here. A form that cannot be
    // saved has taken the focus to the reason.
    if (!start.form) focusMainContent({ preventScroll: true });
    else if (!start.form.failure) recordPane.current?.focus({ preventScroll: true });
  }, [start, recordPane]);

  const shown = useMemo(() => searchRecords(records, query), [records, query]);
  // A record that the search has left out is not open either: its password would be the wrong one.
  // The form is another matter: it stays until the user leaves it.
  // One in the archive is in no list, and it is open only after an edit.
  const selected = notDeleted(vault.records).filter(({ id }) => id === selection?.id);
  const [record] = searchRecords(selected, query);
  const editedId = form?.draft.original?.id;
  const edited = editedId && notDeleted(vault.records).find(({ id }) => id === editedId);
  const isFilled = form !== undefined || record !== undefined;

  const focusRecord = () => recordPane.current?.focus({ preventScroll: true });
  const select = (next: Selection) => leave(() => setSelection(next));
  const openRecord = useCallback(
    (id: string) =>
      leave(() => {
        setSelection({ id, isHeld: false });
        forgetUnseen();
        showRecord();
      }),
    [leave, showRecord, forgetUnseen],
  );
  const openForm = (next: OpenForm) => {
    setNotice(undefined);
    forgetUnseen();
    open(next);
    showRecord();
  };
  const create = (type: EditedType) => leave(() => openForm({ draft: newDraft(type) }));
  const cancel = () =>
    leave(() => {
      // From an edit back to the record, and from a new one to the list.
      if (edited) focusRecord();
      else if (isRecordOpen) showList();
      else focusRecord();
    });
  const signOut = () => leave(() => void getAccess().signOut());

  /** Shows this record in place of the form. */
  const replaceForm = (next: VaultRecord) => {
    close();
    setSelection({ id: next.id ?? "", isHeld: false });
    if (searchRecords([next], query).length === 0) setQuery("");
    focusRecord();
  };
  const onSaved = (next: VaultRecord) => {
    // As it is now: an edit may have become a new record since the save began.
    const isNew = !getDraft()?.original;
    replaceForm(next);
    const now = { id: next.id ?? "", isNew, run: (saved?.run ?? 0) + 1 };
    setSaved(now);
    if (next.archivedDate) return;
    // Of an edit on a narrow window the list shows nothing, now or when the user goes back to it.
    if (isNew || list.current?.getClientRects().length) setUnseen(now);
    if (isNew) showList();
  };
  // A save that a lock has cut off from its form may get its answer after the unlock.
  const onLateAnswer = useEffectEvent((current: VaultRecord[]) => {
    const draft = getDraft();
    if (!form?.isRestored || isSaving || !draft || !isChanged(draft)) return;
    const next = savedFrom(draft, current, getAccess());
    if (next) onSaved(next);
  });
  useEffect(() => onLateAnswer(vault.records), [vault.records]);
  /** The vault has been read anew, and `vault` here is still the one before. */
  const onRefreshed = () => {
    const state = getAccess().getState();
    const current = state.status === "unlocked" ? state.vault.records : [];
    const next = form && recordOf(form.draft, current, getAccess());
    if (next) return replaceForm(next);
    close();
    setSelection(undefined);
    setNotice("gone");
    if (isRecordOpen) showList();
    else focusRecord();
  };

  // The answer to a save may come while the user reads the question.
  const question = isSaving ? formText.unsaved.whileSaving : formText.unsaved;

  const lastFocus = useRef<HTMLElement>(null);
  /** After the question: to the form, or to wherever the answer has led. */
  const focusAfterQuestion = () => {
    if (lastFocus.current?.isConnected) lastFocus.current.focus();
    else if (document.activeElement !== document.body) return;
    else if (recordPane.current?.getClientRects().length) focusRecord();
    else focusMainContent({ preventScroll: true });
  };

  return (
    <div className="flex h-dvh flex-col zsd-lg:flex-row">
      <VaultMenu email={email} count={records.length} onSignOut={signOut} />
      <VaultNavigation
        email={email}
        count={records.length}
        onSignOut={signOut}
        className={cn(
          "hidden w-(--zsd-x-zsd-layout-nav-width) shrink-0 border-border border-r zsd-lg:flex",
          opening(""),
        )}
      />
      <main id={MAIN_ID} tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 outline-none">
        <Page title={text.allRecords} headline={null} className="flex min-h-0 min-w-0 flex-1">
          <RecordList
            ref={list}
            count={records.length}
            shown={shown}
            hasOthers={vault.records.length > records.length}
            unreadableCount={vault.unreadableRecordIds.length}
            query={query}
            onQuery={(next) => {
              forgetUnseen();
              setQuery(next);
            }}
            selection={form && !editedId ? undefined : selection}
            onSelect={select}
            onOpen={openRecord}
            onCreate={create}
            saved={saved}
            unseen={unseen}
            onSeen={forgetUnseen}
            notice={notice && <Notice of={notice} />}
            className={cn(
              "w-full border-border zsd-md:w-(--zsd-x-zsd-layout-list-width) zsd-md:shrink-0 zsd-md:border-r",
              isRecordOpen && isFilled && "max-zsd-md:hidden",
              opening("[animation-delay:80ms]"),
            )}
          />
          <section
            ref={recordPane}
            aria-label={recordsText.record}
            tabIndex={-1}
            onFocus={({ target, currentTarget }) => {
              const isInForm = target !== currentTarget && currentTarget.contains(target);
              if (isInForm) lastFocus.current = target;
            }}
            className={cn(
              "min-w-0 flex-1 overflow-y-auto p-zsd-lg outline-none",
              !(isRecordOpen && isFilled) && "max-zsd-md:hidden",
              opening("[animation-delay:160ms]"),
            )}
          >
            {form ? (
              <RecordEditor
                key={form.key}
                form={form}
                record={edited || undefined}
                folders={vault.folders}
                isConfirmed={isConfirmed}
                onConfirmed={() => {
                  setConfirmed(true);
                  focusRecord();
                }}
                onChange={write}
                onSaving={setSaving}
                onSaved={onSaved}
                onRefreshed={onRefreshed}
                onCancel={cancel}
                onBack={() => leave(showList)}
              />
            ) : record ? (
              <RecordView
                key={record.id}
                record={record}
                folders={vault.folders}
                isConfirmed={isConfirmed}
                onConfirmed={() => {
                  setConfirmed(true);
                  // The form that had the focus gives way to the fields.
                  focusRecord();
                }}
                onBack={showList}
                onEdit={() => {
                  openForm({ draft: draftOf(record) });
                  focusRecord();
                }}
                isSaving={savingIds.includes(record.id ?? "")}
                isStill={selection?.isHeld ?? false}
              />
            ) : (
              <p className="text-muted-foreground">
                {shown.length > 0 ? recordsText.choose : recordsText.opensHere}
              </p>
            )}
          </section>
        </Page>
      </main>
      <p role="status" className="sr-only">
        {saved && (
          // Another element for every save, or the same words again would not be announced.
          <span key={saved.run}>{saved.isNew ? formText.created : formText.saved}</span>
        )}
      </p>
      {asked && (
        <ConfirmDialog
          title={question.title}
          about={question.about(nameOf(asked, formText))}
          stay={formText.unsaved.stay}
          go={question.leave}
          onStay={() => settle(false)}
          onGo={() => settle(true)}
          onClosed={focusAfterQuestion}
        />
      )}
    </div>
  );
}

/** What has become of unsaved changes that are in no form any more. */
function Notice({ of }: { of: "lost" | "gone" }) {
  const { notRestored, newVersion } = useText().recordForm;
  return (
    <Alert variant="warning" role="alert">
      {of === "gone" ? (
        <p>{newVersion.gone}</p>
      ) : (
        <p>
          <strong className="font-zsd-label-md">{notRestored.what}</strong> {notRestored.next}
        </p>
      )}
    </Alert>
  );
}
