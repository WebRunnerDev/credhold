// Generic functions that walk a record along its shape; they know nothing of the SDK.
import { UnreadableDataError } from "./errors";
import { LEAF, type Shape } from "./record-shape";

export type Json = { [field: string]: unknown };

const isPresent = (value: unknown) => value !== undefined && value !== null;

export function mapValues(object: Json, map: (value: unknown) => unknown): Json {
  return Object.fromEntries(Object.entries(object).map(([field, value]) => [field, map(value)]));
}

/** The given fields, without the empty ones. */
export function pick(object: Json, fields: readonly string[]): Json {
  return Object.fromEntries(
    fields.filter((field) => isPresent(object[field])).map((field) => [field, object[field]]),
  );
}

/** The nested objects and lists of an object that the shape describes. */
function nested(object: Json, shape: Shape) {
  return Object.entries(shape).flatMap(([field, inner]) =>
    inner === LEAF || !isPresent(object[field]) ? [] : [{ field, inner, value: object[field] }],
  );
}

/** The fields the shape describes, at every level, without the empty ones. */
export function contentOf(object: Json, shape: Shape): Json {
  const result = pick(object, Object.keys(shape));
  for (const { field, inner, value } of nested(object, shape)) {
    result[field] = isList(inner)
      ? (value as Json[]).map((item) => contentOf(item, inner[0]))
      : contentOf(value as Json, inner as Shape);
  }
  return result;
}

const isList = (inner: unknown): inner is readonly [Shape] => Array.isArray(inner);

/** Writes values that mean the same in one way, so that a record does not change on a round trip. */
export function canonical(content: Json): Json {
  const entries = Object.entries(content).flatMap(([field, value]): [string, unknown][] => {
    if (Array.isArray(value)) {
      return value.length > 0 ? [[field, value.map((item) => canonical(item))]] : [];
    }
    if (value && typeof value === "object") return [[field, canonical(value as Json)]];
    // The SDK computes the checksum again when it encrypts.
    if (field === "uriChecksum") return [];
    // The SDK leaves an empty one out of a v1 record and keeps it in a v2 one.
    if (field === "totp" && value === "") return [];
    // The sealed format stores an unset one as `false`.
    if (field === "httpAuthenticationEnabled" && !value) return [];
    // The SDK drops zero milliseconds, `Date.toISOString` writes them.
    if (/Date$/.test(field)) return [[field, String(value).replace(/(T.*:\d\d)Z$/, "$1.000Z")]];
    return [[field, value]];
  });
  return Object.fromEntries(entries);
}

/**
 * Checks that everything that was encrypted is there after decryption. Some fields the SDK drops or
 * empties when they are damaged, even in its strict mode.
 */
export function assertComplete(
  encrypted: Json,
  decrypted: Json,
  shape: Shape,
  isReadable: (text: string) => boolean,
) {
  for (const [field, inner] of Object.entries(shape)) {
    const before = encrypted[field];
    const after = decrypted[field];
    if (!isPresent(before)) continue;
    const lost =
      !isPresent(after) ||
      (Array.isArray(before) && before.length !== (after as unknown[]).length) ||
      (after === "" && typeof before === "string" && !isReadable(before));
    if (lost) throw new UnreadableDataError(`The field "${field}" cannot be decrypted`);
    if (isList(inner)) {
      for (const [index, item] of (before as Json[]).entries()) {
        assertComplete(item, (after as Json[])[index] ?? {}, inner[0], isReadable);
      }
    } else if (inner !== LEAF) {
      assertComplete(before as Json, after as Json, inner as Shape, isReadable);
    }
  }
}

/** Rejects a field we would neither encrypt nor keep, instead of losing it without a word. */
export function assertKnownFields(object: object, shape: Shape, alsoKnown: readonly string[] = []) {
  const known = [...Object.keys(shape), ...alsoKnown, "otherFields"];
  for (const [field, value] of Object.entries(object)) {
    if (isPresent(value) && !known.includes(field)) throw new TypeError(`Unknown field "${field}"`);
  }
  for (const { inner, value } of nested(object as Json, shape)) {
    for (const item of isList(inner) ? (value as Json[]) : [value as Json]) {
      assertKnownFields(item, isList(inner) ? inner[0] : (inner as Shape));
    }
  }
}

/** Adds to a decrypted object, at every level, the fields of the encrypted one we do not read. */
export function withOtherFields(
  decrypted: Json,
  encrypted: Json,
  shape: Shape,
  alsoKnown: readonly string[] = [],
): Json {
  const known = [...Object.keys(shape), ...alsoKnown];
  const others = Object.entries(encrypted).filter(([field]) => !known.includes(field));
  const result = { ...decrypted };
  for (const { field, inner, value } of nested(encrypted, shape)) {
    const target = result[field];
    if (isList(inner)) {
      const items = value as Json[];
      if (Array.isArray(target) && target.length === items.length) {
        result[field] = items.map((item, i) => withOtherFields(target[i], item, inner[0]));
        continue;
      }
    } else if (target) {
      result[field] = withOtherFields(target as Json, value as Json, inner as Shape);
      continue;
    }
    // Nothing decrypted to attach it to: carried whole, if there is anything we do not read.
    if (hasOtherFields(value, inner as Shape | readonly [Shape])) others.push([field, value]);
  }
  return others.length > 0 ? { ...result, otherFields: Object.fromEntries(others) } : result;
}

function hasOtherFields(value: unknown, inner: Shape | readonly [Shape]): boolean {
  if (isList(inner)) return (value as Json[]).some((item) => hasOtherFields(item, inner[0]));
  return "otherFields" in withOtherFields({}, value as Json, inner as Shape);
}

/** The reverse: puts `otherFields` of a decrypted object back into the encrypted one. */
export function restoreOtherFields(
  encrypted: Json | undefined,
  decrypted: Json,
  shape: Shape,
  carry: (value: unknown) => unknown,
): Json | undefined {
  const others = mapValues((decrypted.otherFields ?? {}) as Json, carry);
  const result: Json = { ...others, ...encrypted };
  for (const { field, inner, value } of nested(decrypted, shape)) {
    const target = encrypted?.[field];
    if (isList(inner)) {
      const items = (value as Json[]).map((item, index) =>
        restoreOtherFields((target as Json[] | undefined)?.[index], item, inner[0], carry),
      );
      if (items.some(Boolean)) result[field] = items.map((item) => item ?? {});
    } else {
      const object = restoreOtherFields(target as Json, value as Json, inner as Shape, carry);
      if (object) result[field] = object;
    }
  }
  return encrypted || Object.keys(result).length > 0 ? result : undefined;
}
