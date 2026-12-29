import { useEffect, useState } from "react";
import { cn } from "../lib/class-names";
import { getAccess } from "../session/access";
import { focusMainContent, MAIN_ID } from "../shell/main-content";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";
import type { Vault } from "../vault-client/vault-client";
import { VaultMenu } from "./vault-menu";
import { VaultNavigation } from "./vault-navigation";

interface OpenVaultProps {
  email: string;
  vault: Vault;
}

/** The open vault: the navigation, the list of records and the record view. */
export function OpenVault({ email, vault }: OpenVaultProps) {
  const { vault: text } = useText();
  // Only after an unlock, and not each time that the user comes back from another page.
  const [isOpening] = useState(() => getAccess().isOpening);
  useEffect(() => {
    getAccess().isOpening = false;
    // The form of the unlock is gone, and the keyboard goes on from here.
    focusMainContent({ preventScroll: true });
  }, []);
  const opening = (delay: string) => isOpening && cn("animate-unlock", delay);
  const count = vault.records.length + vault.unreadableIds.length;

  return (
    <div className="flex flex-1 flex-col zsd-lg:flex-row">
      <VaultMenu email={email} count={count} />
      <VaultNavigation
        email={email}
        count={count}
        className={cn(
          "sticky top-0 hidden h-dvh w-(--zsd-x-zsd-layout-nav-width) shrink-0 border-border border-r zsd-lg:flex",
          opening(""),
        )}
      />
      <main id={MAIN_ID} tabIndex={-1} className="flex min-w-0 flex-1 outline-none">
        <Page title={text.allRecords} headline={null} className="flex min-w-0 flex-1">
          <section
            aria-labelledby="records-title"
            className={cn(
              "grid w-full content-start gap-zsd-xl border-border p-zsd-lg zsd-md:w-(--zsd-x-zsd-layout-list-width) zsd-md:shrink-0 zsd-md:border-r",
              opening("[animation-delay:80ms]"),
            )}
          >
            <h1 id="records-title" className="font-zsd-headline-lg text-zsd-headline-lg">
              {text.allRecords}
            </h1>
            <RecordsInstead count={count} />
          </section>
          <section
            aria-label={text.record}
            className={cn(
              "hidden min-w-0 flex-1 place-items-center p-zsd-xl zsd-md:grid",
              opening("[animation-delay:160ms]"),
            )}
          >
            <p className="text-muted-foreground">{text.noRecordOpen}</p>
          </section>
        </Page>
      </main>
    </div>
  );
}

/** In place of the list, which does not exist yet. */
function RecordsInstead({ count }: { count: number }) {
  const { empty, notShown } = useText().vault;
  return (
    <div className="grid gap-zsd-sm">
      <h2 className="font-zsd-headline-md text-zsd-headline-md">
        {count > 0 ? notShown.title(count) : empty.title}
      </h2>
      <p className="text-muted-foreground">{count > 0 ? notShown.next : empty.next}</p>
    </div>
  );
}
