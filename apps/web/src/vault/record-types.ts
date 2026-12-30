import type { VaultRecord } from "@credhold/crypto";
import type { LucideIcon } from "lucide-react";
import BookUser from "lucide-react/icons/book-user";
import CreditCard from "lucide-react/icons/credit-card";
import FileText from "lucide-react/icons/file-text";
import Globe from "lucide-react/icons/globe";
import IdCard from "lucide-react/icons/id-card";
import Landmark from "lucide-react/icons/landmark";
import Terminal from "lucide-react/icons/terminal";
import User from "lucide-react/icons/user";

type Type = VaultRecord["type"];

// The numbers are those of RecordType. It is not imported: the server renders this code too, and may
// not have the crypto package (ADR 0001).
export const TYPE_ICONS: Record<Type, LucideIcon> = {
  1: Globe,
  2: FileText,
  3: CreditCard,
  4: User,
  5: Terminal,
  6: Landmark,
  7: IdCard,
  8: BookUser,
};

/** The other types are edited only in the official apps. */
export const isEditedHere = (type: Type) => type === 1 || type === 2;
