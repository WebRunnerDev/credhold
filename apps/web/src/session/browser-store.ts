import type { SavedSession, SessionStore } from "../vault-client/session";

type Place = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const inMemory = (): Place => {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
};

/** Every tab hears of a change to it, except the one that made it. */
export const SESSION_KEY = "credhold.session";
const DEVICE_KEY = "credhold.device";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Nothing if it is not as this version of the page saves it. */
function parseSession(text: string | null): SavedSession | null {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "null");
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  const { email, sessionToken, refreshToken } = value;
  return typeof email === "string" &&
    typeof sessionToken === "string" &&
    typeof refreshToken === "string"
    ? { email, sessionToken, refreshToken }
    : null;
}

/**
 * Keeps the session in the storage of the browser, which outlives the tab and is shared by all of
 * them: the user stays signed in and enters only the master password. The tokens let their holder
 * take the encrypted vault, and never open it. No key may be put here.
 *
 * If the browser refuses its storage, the session lives as long as the page, and the next visit
 * begins with a sign-in.
 */
export class BrowserStore implements SessionStore {
  #place: () => Place;

  /** A function, because merely reading `localStorage` fails where the browser forbids it. */
  constructor(place: () => Place = () => localStorage) {
    this.#place = place;
  }

  /** The same as `load`, for a page that must not wait. */
  read(): SavedSession | null {
    return parseSession(this.#use((place) => place.getItem(SESSION_KEY)));
  }

  async load() {
    return this.read();
  }

  async save(session: SavedSession) {
    this.#use((place) => place.setItem(SESSION_KEY, JSON.stringify(session)));
  }

  async clear() {
    this.forget();
  }

  /** The same as `clear`, for a page that must not wait. */
  forget() {
    this.#use((place) => place.removeItem(SESSION_KEY));
  }

  /** The identifier of this browser as a device. It stays after a sign-out, and tells nothing. */
  deviceIdentifier(): string {
    return this.#use((place) => {
      const saved = place.getItem(DEVICE_KEY);
      if (saved) return saved;
      const identifier = crypto.randomUUID();
      place.setItem(DEVICE_KEY, identifier);
      return identifier;
    });
  }

  #use<T>(work: (place: Place) => T): T {
    try {
      return work(this.#place());
    } catch {
      const memory = inMemory();
      this.#place = () => memory;
      return work(memory);
    }
  }
}
