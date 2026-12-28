import * as en from "./en";
import type { Language } from "./languages";
import * as ru from "./ru";

/** Every text of the web. The type checker fails if a key is in one language and not in another. */
export type Dictionary = typeof en;

export const dictionaries: Record<Language, Dictionary> = { en, ru };
