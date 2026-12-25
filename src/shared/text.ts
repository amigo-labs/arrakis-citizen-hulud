import type { de } from "./lang/de.ts";

/** Every text of the game by its English wording; `{0}`, `{1}` … stand for values. */
export type Key = keyof typeof de;

/**
 * A text as the server sends it: the English wording and its values, so everyone in a match reads their own language.
 * A plain string is a name and stays as it is; a value in brackets is translated too.
 */
export type Text = Key | [Key, ...Value[]];
export type Value = string | number | [Key];

/** Puts the values into a wording. */
export const fill = (wording: string, values: string[]) => wording.replace(/\{(\d)\}/g, (_, i) => values[Number(i)] ?? "");

/** English, for logs. */
export const english = (m: Text): string =>
  typeof m === "string" ? m : fill(m[0], m.slice(1).map((v) => (Array.isArray(v) ? v[0] : String(v))));
