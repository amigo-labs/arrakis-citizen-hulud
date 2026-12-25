import { de } from "../shared/lang/de.ts";
import { fill, type Key, type Text, type Value } from "../shared/text.ts";

/** English is the wording in the code itself. A new language: a file next to de.ts, and a line in both tables. */
export const LANGUAGES = { en: "English", de: "Deutsch" } as const;
export type Lang = keyof typeof LANGUAGES;
const WORDS: Record<Lang, Record<Key, string> | null> = { en: null, de };

/** The player's choice, else the first language of the browser or system that we have, else English. */
export function choose(chosen: string | null, wanted: readonly string[]): Lang {
  for (const w of [chosen ?? "", ...wanted]) {
    const code = w.toLowerCase().split("-")[0];
    if (Object.hasOwn(LANGUAGES, code)) return code as Lang;
  }
  return "en";
}

let lang: Lang = "en";
export function setLanguage(l: Lang) { lang = l; }

export const num = (n: number) => n.toLocaleString(lang);
/** For texts from outside, such as names: translated if we know them. */
export const known = (text: string): string => {
  const words = WORDS[lang];
  return words && Object.hasOwn(words, text) ? words[text as Key] : text;
};
const value = (v: Value) => (Array.isArray(v) ? known(v[0]) : typeof v === "number" ? num(v) : v);
export const t = (key: Key, ...values: Value[]): string => fill(known(key), values.map(value));
/** A message of the server. */
export const read = (m: Text): string => (typeof m === "string" ? known(m) : t(...m));
/** Bots carry the English name of their class. */
export const nameOf = (p: { name: string; bot: boolean }) => (p.bot ? known(p.name) : p.name);

/** Translates what is written in index.html. */
export function translatePage() {
  document.documentElement.lang = lang;
  if (!WORDS[lang]) return;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode as globalThis.Text, text = n.data.trim();
    if (text && n.parentElement!.localName !== "script") n.data = n.data.replace(text, () => known(text));
  }
  for (const a of ["placeholder", "aria-label"]) for (const e of document.querySelectorAll(`[${a}]`)) e.setAttribute(a, known(e.getAttribute(a)!));
}
