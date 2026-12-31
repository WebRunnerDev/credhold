import type { Vault } from "../vault-client/vault-client";
import type { Failure, SaveFailure } from "./failure";

export type AccessState =
  | {
      status: "signed-out";
      /** Whose session has ended, so that they need not enter it again. */
      email?: string;
      notice?: "session-ended" | "server-not-told";
      /** Whether unsaved changes come back when the same account opens the vault. */
      hasDraft?: true;
    }
  | {
      status: "locked";
      email: string;
      notice?: "idle";
      /** Of a sign-in that began a session and could not open the vault. */
      failure?: Failure;
      hasDraft?: true;
    }
  | {
      status: "unlocked";
      email: string;
      vault: Vault;
      /** The records whose save is under way, also from a form that is closed by now. */
      savingIds: string[];
    };

/** Nothing if a lock or the end of the session has made it pointless: then the state tells why. */
export type Outcome<T> = { done: T } | { failure: SaveFailure } | undefined;
