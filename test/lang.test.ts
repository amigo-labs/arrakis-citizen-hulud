import { describe, expect, test } from "bun:test";
import { choose, nameOf, read, setLanguage, t } from "../src/client/lang.ts";
import { de } from "../src/shared/lang/de.ts";
import { english } from "../src/shared/text.ts";
import { Sim, who } from "../src/sim/state.ts";
import { kill } from "../src/sim/combat.ts";

/** Shown in Dune Rise, which has no umlauts and no ß. */
const TITLES = ["House Harkonnen", "The Fremen", "Shai-Hulud", "House Harkonnen prevails", "The Fremen prevail", "Shai-Hulud prevails",
  "Settings", "Paused for you, not for the desert"] as const;

describe("languages", () => {
  test("the player's choice wins, then the first known language of the browser, then English", () => {
    expect(choose("", ["de-AT", "en"])).toBe("de");
    expect(choose("", ["fr-FR", "de"])).toBe("de");
    expect(choose("", ["en-GB", "de"])).toBe("en");
    expect(choose("", ["fr", "constructor"])).toBe("en");
    expect(choose("en", ["de"])).toBe("en");
    expect(choose("xx", ["de"])).toBe("de");
  });

  test("translations keep every value and every key cap", () => {
    const parts = (s: string) => ({ values: (s.match(/\{\d\}/g) ?? []).sort(), caps: (s.match(/<\/?kbd>/g) ?? []).length });
    for (const [en, text] of Object.entries(de)) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect([en, parts(text)]).toEqual([en, parts(en)]);
    }
    for (const title of TITLES) expect(de[title]).toMatch(/^[A-Za-z ,.-]+$/);
  });

  test("everything written in index.html is translated", async () => {
    const html = (await Bun.file("src/client/index.html").text()).split("<body>")[1].replace(/<script[\s\S]*?<\/script>/g, "");
    const same = new Set(["C", "V", "X", "B", "Dune Rise", "ABCDE"]);
    const texts = [...html.replace(/<[^>]*>/g, "\n").split("\n"), ...[...html.matchAll(/(?:placeholder|aria-label)="([^"]*)"/g)].map((m) => m[1])];
    const missing = texts.map((s) => s.trim()).filter((s) => /[A-Za-z]/.test(s) && !same.has(s) && !Object.hasOwn(de, s));
    expect(missing).toEqual([]);
  });

  test("the server sends wordings, and each client reads them in its own language", () => {
    const sim = new Sim(1), [a, b] = [sim.players.find((p) => p.cls === "trooper")!, sim.players.find((p) => p.cls === "sandrider")!];
    a.bot = true; a.name = "Shock Trooper";
    b.bot = false; b.name = "Sandrider {0}";
    kill(sim, b, a);
    const [msg] = JSON.parse(JSON.stringify(sim.feed.slice(-1)));
    expect(english(msg)).toBe("Shock Trooper ▸ Sandrider {0}");
    try {
      setLanguage("de");
      expect(read(msg)).toBe("Stoßtruppler ▸ Sandrider {0}");
      expect(t("{0} spice lifted into orbit", 1250)).toBe("1.250 Spice in den Orbit gebracht");
      expect(nameOf({ name: "Commander", bot: true })).toBe("Kommandant");
      expect(nameOf({ name: "Commander", bot: false })).toBe("Commander");
    } finally { setLanguage("en"); }
    expect(read(msg)).toBe("Shock Trooper ▸ Sandrider {0}");
    expect(who(b)).toBe("Sandrider {0}");
  });
});
