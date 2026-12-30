import { useEffect, useMemo, useState } from "react";
import { cn } from "../lib/class-names";
import { getAccess } from "../session/access";
import { focusMainContent, MAIN_ID } from "../shell/main-content";
import { Page } from "../shell/page";
import { usePreferences, useText } from "../shell/preferences";
import type { Vault } from "../vault-client/vault-client";
import { RecordList, type Selection } from "./record-list";
import { RecordView } from "./record-view";
import { listRecords, searchRecords } from "./records";
import { usePanes } from "./use-panes";
import { VaultMenu } from "./vault-menu";
import { VaultNavigation } from "./vault-navigation";

interface OpenVaultProps {
  email: string;
  vault: Vault;
}

/**
 * The open vault: the navigation, the list of records and the record view. What it keeps of the
 * records is their ids; the records themselves are in `vault`, which goes away at a lock.
 */
export function OpenVault({ email, vault }: OpenVaultProps) {
  const { vault: text, records: recordsText } = useText();
  const { language } = usePreferences();
  // Only after an unlock, and not each time that the user comes back from another page.
  const [isOpening] = useState(() => getAccess().isOpening);
  useEffect(() => {
    getAccess().isOpening = false;
    // The form of the unlock is gone, and the keyboard goes on from here.
    focusMainContent({ preventScroll: true });
  }, []);
  const opening = (delay: string) => isOpening && cn("animate-unlock", delay);

  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<Selection>();
  const [isConfirmed, setConfirmed] = useState(false);
  const records = useMemo(() => listRecords(vault.records, language), [vault, language]);
  const shown = useMemo(() => searchRecords(records, query), [records, query]);
  // A record that the search has left out is not open either: its password would be the wrong one.
  const record = selection && shown.find(({ id }) => id === selection.id);
  const { recordPane, isRecordOpen, openRecord, closeRecord } = usePanes(setSelection);

  return (
    <div className="flex h-dvh flex-col zsd-lg:flex-row">
      <VaultMenu email={email} count={records.length} />
      <VaultNavigation
        email={email}
        count={records.length}
        className={cn(
          "hidden w-(--zsd-x-zsd-layout-nav-width) shrink-0 border-border border-r zsd-lg:flex",
          opening(""),
        )}
      />
      <main id={MAIN_ID} tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 outline-none">
        <Page title={text.allRecords} headline={null} className="flex min-h-0 min-w-0 flex-1">
          <RecordList
            count={records.length}
            shown={shown}
            hasOthers={vault.records.length > records.length}
            unreadableCount={vault.unreadableRecordIds.length}
            query={query}
            onQuery={setQuery}
            selection={selection}
            onSelect={setSelection}
            onOpen={openRecord}
            className={cn(
              "w-full border-border zsd-md:w-(--zsd-x-zsd-layout-list-width) zsd-md:shrink-0 zsd-md:border-r",
              isRecordOpen && record && "max-zsd-md:hidden",
              opening("[animation-delay:80ms]"),
            )}
          />
          <section
            ref={recordPane}
            aria-label={recordsText.record}
            tabIndex={-1}
            className={cn(
              "min-w-0 flex-1 overflow-y-auto p-zsd-lg outline-none",
              !(isRecordOpen && record) && "max-zsd-md:hidden",
              opening("[animation-delay:160ms]"),
            )}
          >
            {record ? (
              <RecordView
                key={record.id}
                record={record}
                folders={vault.folders}
                isConfirmed={isConfirmed}
                onConfirmed={() => {
                  setConfirmed(true);
                  // The form that had the focus gives way to the fields.
                  recordPane.current?.focus({ preventScroll: true });
                }}
                onBack={closeRecord}
                isStill={selection.isHeld}
              />
            ) : (
              <p className="text-muted-foreground">
                {shown.length > 0 ? recordsText.choose : recordsText.opensHere}
              </p>
            )}
          </section>
        </Page>
      </main>
    </div>
  );
}
