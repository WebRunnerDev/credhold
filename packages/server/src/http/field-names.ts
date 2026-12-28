import { z } from "zod";

/**
 * Some clients send field names in PascalCase, some in camelCase, some mix the two in one body.
 * Renames only the fields of this object: what is inside them may be unknown to us and must stay as
 * it was sent. A field also keeps its name when the object has the camelCase one too.
 */
export function toCamelCase(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => {
      const camelCase = name.charAt(0).toLowerCase() + name.slice(1);
      return [Object.hasOwn(value, camelCase) ? name : camelCase, field];
    }),
  );
}

/** An object inside a body whose fields we know. It needs this to have its names in either case. */
export const inEitherCase = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess(toCamelCase, schema);

/** The same for an object that keeps the fields we do not know. */
export const looseObject = <Shape extends z.ZodRawShape>(shape: Shape) =>
  inEitherCase(z.looseObject(shape));

/** The fields of a body that are to be kept. `names` are those that are not, in lowercase. */
export const omitFields = (body: object, names: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(body).filter(([name]) => !names.has(name.toLowerCase())));
