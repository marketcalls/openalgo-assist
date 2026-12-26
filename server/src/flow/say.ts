/** Words for values in messages. A value is repeated only when it is short and cannot be a secret. */
import { nearest } from "../result.ts";
import { findSecrets } from "./secrets.ts";

/** Long runs of letters and digits may be a key of a kind that no pattern knows. */
const MAY_BE_KEY = /[A-Za-z0-9+/_=-]{24,}/;

export function show(value: unknown): string {
  if (value === null || value === undefined) return "an empty value";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "string") return Array.isArray(value) ? "a list" : "an object";
  if (!value.trim()) return "an empty text";
  if (value.length > 48 || /[\n\r`]/.test(value) || MAY_BE_KEY.test(value) || findSecrets(value).length) return "this value";
  return `"${value}"`;
}

/** `"a", "b" or "c"`. */
export function options(values: readonly string[]): string {
  const quoted = values.map((value) => `"${value}"`);
  return quoted.length < 2 ? quoted.join() : `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}`;
}

/** "Did you mean ...?" for a name, or nothing. */
export function meant(name: unknown, known: Iterable<string>): string {
  // One or two letters are close to everything.
  const near = typeof name === "string" && name.length > 2 && name.length <= 60 ? nearest(name, known, 1)[0] : undefined;
  return near && show(near) === `"${near}"` ? `Did you mean "${near}"? ` : "";
}

/** "an indicator node", "a log node". */
export const aNode = (type: string): string => `${/^(?:[aeiou]|http)/i.test(type) ? "an" : "a"} ${type} node`;
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
