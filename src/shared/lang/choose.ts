/** English is the wording in the code itself. A new language: a file next to de.ts, and a line in both tables. */
export const LANGUAGES = { en: "English", de: "Deutsch" } as const;
export type Lang = keyof typeof LANGUAGES;

/** The player's choice, else the first language of the browser or system that we have, else English. */
export function choose(chosen: string | null, wanted: readonly string[]): Lang {
  for (const w of [chosen ?? "", ...wanted]) {
    const code = w.toLowerCase().split("-")[0];
    if (Object.hasOwn(LANGUAGES, code)) return code as Lang;
  }
  return "en";
}
