import type { Lang } from "../shared/lang/choose.ts";

/** What a host tells about itself. `imprint` is free text by the operator, one line per line or separated by "|". */
export interface Operator {
  imprint?: string; host: "cloudflare" | "own";
  /** Passes reports and feedback on to the developers (REPORT_TO). */
  forwards?: boolean;
  /** Opens public issues at GitHub from reports (GITHUB_TOKEN). */
  issues?: boolean;
  /** See `Stats.lan`. */
  lan?: string;
}
export type Page = "imprint" | "privacy";

/** Reports are deleted after this time (`Reports.prune`). The text below promises it. */
export const KEEP_DAYS = 180;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const lines = (o: Operator) => (o.imprint ?? "").split(/\r?\n|\\n|\|/).map((l) => l.trim()).filter(Boolean);
export const hasImprint = (o?: Operator) => !!o && lines(o).length > 0;

/** The operator's text, with addresses that can be clicked. */
const contact = (o: Operator) => lines(o)
  .map((l) => esc(l).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => `<a href="mailto:${m}">${m}</a>`)).join("<br>");

const CLOUDFLARE = '<a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>';
const GITHUB = '<a href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">GitHub</a>';

/** Said wherever feedback and reports are described; the same promise holds for both. */
const FORWARD = {
  en: (o: Operator) => o.forwards ? [`This server passes feedback and reports on to the developers of the game, whose server runs at ${CLOUDFLARE}, without your name. That server sees the IP address of this one. Its <a href="https://arrakis.amigo-labs.dev/api/privacy">privacy notice</a> applies there.`] : [],
  de: (o: Operator) => o.forwards ? [`Dieser Server gibt Rückmeldungen und Berichte ohne deinen Namen an die Entwickler des Spiels weiter, deren Server bei ${CLOUDFLARE} läuft. Er sieht dabei die IP-Adresse dieses Servers. Dort gilt die <a href="https://arrakis.amigo-labs.dev/api/privacy?lang=de">Datenschutzerklärung</a> der Entwickler.`] : [],
};

const ISSUES = {
  en: (o: Operator) => o.issues ? [`When a problem is reported for the first time, the server opens a public entry in the list of bugs at ${GITHUB} (GitHub, Inc., USA). It contains the error message, the place in the program, the version, the graphics card, your side and class and the graphics quality, but not the last 30 seconds, your browser, your name or your IP address. These entries are not deleted automatically.`] : [],
  de: (o: Operator) => o.issues ? [`Wird ein Problem zum ersten Mal gemeldet, legt der Server einen öffentlichen Eintrag in der Fehlerliste bei ${GITHUB} an (GitHub, Inc., USA). Er enthält die Fehlermeldung, die Stelle im Programm, die Version, die Grafikkarte, deine Seite und Klasse und die Grafikqualität, aber nicht die letzten 30 Sekunden, deinen Browser, deinen Namen oder deine IP-Adresse. Diese Einträge werden nicht automatisch gelöscht.`] : [],
};

type Section = [title: string, ...paragraphs: string[]];
interface Texts { imprint: string; privacy: string; fan: string; back: string; other: string; sections(o: Operator): Section[] }

/** Whole documents, so they do not go through t(). Every statement here has to stay true: change it with the code. */
const TEXTS: Record<Lang, Texts> = {
  en: {
    imprint: "Imprint", privacy: "Privacy", back: "To the game", other: "Auf Deutsch",
    fan: "Arrakis: Citizen Hulud is an unofficial fan project. It is not affiliated with the owners of Dune or Giants: Citizen Kabuto.",
    sections: (o) => [
      ["In short", "You can play without an account and without giving your real name. There is no advertising, no tracking and no analysis service."],
      ["Who is responsible", hasImprint(o) ? contact(o) : "The operator of this server has not entered a contact yet."],
      ["When you open the game", "Your browser or the desktop program sends your IP address, the time, the requested address and details about your browser. Without them the game cannot be delivered.",
        ...(o.host === "cloudflare" ? [`This server runs at ${CLOUDFLARE} (Cloudflare, Inc., 101 Townsend St., San Francisco, USA), which processes these data for us and also protects the service against attacks. Data may reach the USA; Cloudflare takes part in the EU-U.S. Data Privacy Framework. We do not keep a log of visits ourselves. Error messages of the server are deleted after seven days at the latest.`]
          : ["The game itself does not keep a log of visits. A web server in front of it may do so; ask the operator."]),
        "Against abuse, the game remembers IP addresses for a while, only in working memory, to limit how many rooms and reports come from one connection.",
        "Legal basis: Art. 6(1)(b) and (f) GDPR. Our legitimate interest is a service that works and is safe."],
      ["While you play", "The name you enter is shown to everybody in the match. Any name will do. Your inputs, your side and your class are processed to run the match.",
        "A running match is stored for a short time together with the names, so that it survives a restart of the server and you can return after a lost connection. When everybody has left, it is deleted." + (o.host === "cloudflare" ? " If the server restarts and nobody returns, this happens about ten minutes later." : ""),
        "Finished matches go into the statistics without names. Legal basis: Art. 6(1)(b) GDPR."],
      ["Feedback", `If you send feedback, we store your ratings, your comment, your side, the result and the time, without your name or IP address. Please do not write personal details into the comment. It is deleted after ${KEEP_DAYS} days. Legal basis: Art. 6(1)(f) GDPR; our interest is to improve the game.`, ...FORWARD.en(o)],
      ["Reports, only if you allow them", `If you allow it in the menu or switch on <em>Send bug reports automatically</em> in the settings, the game sends a report by itself when an error occurs, when the picture stutters, when the connection falters or when shots have no effect. It contains technical details (browser, graphics card, version) and what happened in the last 30 seconds: frame rate, connection, your side, class, position and health, but no names and no messages. Once per visit it sends the frame rate with the name of your graphics card. Your name and IP address are not stored with them. Error reports are deleted ${KEEP_DAYS} days after they last occurred; frame rates are kept only as an average per graphics card.`, ...ISSUES.en(o),
        "This is off unless you switch it on, and you can switch it off at any time in the same place. Legal basis: your consent, Art. 6(1)(a) GDPR and § 25(1) TDDDG."],
      ["Stored in your browser", "The game stores your settings, your name, your last side and class, and which lessons you have finished. For the running match it also stores a key that leads you back to your place; it disappears when you close the tab. None of this is used to recognise you elsewhere, and there are no cookies of ours. You can delete it in your browser. This is necessary for the functions you use (§ 25(2) no. 2 TDDDG)."],
      ["Download and source code", `The programs and the source code are on ${GITHUB}. Its own privacy statement applies there.`],
      ["Your rights", "You may ask which data we have about you, and have them corrected, deleted, restricted or handed over. You may object to processing based on legitimate interests and withdraw consent for the future. Since we store reports without names, we usually cannot tell which ones are yours. You may also complain to a data protection authority."],
    ],
  },
  de: {
    imprint: "Impressum", privacy: "Datenschutz", back: "Zum Spiel", other: "In English",
    fan: "Arrakis: Citizen Hulud ist ein inoffizielles Fanprojekt. Es steht in keiner Verbindung zu den Rechteinhabern von Dune oder Giants: Citizen Kabuto.",
    sections: (o) => [
      ["Kurz gesagt", "Du kannst ohne Konto spielen und ohne deinen echten Namen anzugeben. Es gibt keine Werbung, kein Tracking und keinen Analysedienst."],
      ["Wer verantwortlich ist", hasImprint(o) ? contact(o) : "Für diesen Server ist noch kein Kontakt eingetragen."],
      ["Wenn du das Spiel öffnest", "Dein Browser oder das Desktop-Programm überträgt deine IP-Adresse, die Uhrzeit, die aufgerufene Adresse und Angaben zu deinem Browser. Ohne diese Daten lässt sich das Spiel nicht ausliefern.",
        ...(o.host === "cloudflare" ? [`Dieser Server läuft bei ${CLOUDFLARE} (Cloudflare, Inc., 101 Townsend St., San Francisco, USA). Cloudflare verarbeitet diese Daten für uns und schützt den Dienst auch vor Angriffen. Dabei können Daten in die USA gelangen; Cloudflare nimmt am EU-U.S. Data Privacy Framework teil. Wir selbst führen kein Protokoll der Besuche. Fehlermeldungen des Servers werden nach spätestens sieben Tagen gelöscht.`]
          : ["Das Spiel selbst führt kein Protokoll der Besuche. Ein vorgeschalteter Webserver kann das tun; frag dazu den Betreiber."]),
        "Gegen Missbrauch merkt sich das Spiel IP-Adressen eine Zeit lang, nur im Arbeitsspeicher, um zu begrenzen, wie viele Räume und Berichte von einem Anschluss kommen.",
        "Rechtsgrundlage: Art. 6 Abs. 1 lit. b und f DSGVO. Unser berechtigtes Interesse ist ein funktionierender und sicherer Dienst."],
      ["Während du spielst", "Den Namen, den du eingibst, sehen alle in der Partie. Du kannst einen beliebigen wählen. Deine Eingaben, deine Seite und deine Klasse werden verarbeitet, um die Partie auszuführen.",
        "Eine laufende Partie wird mit den Namen kurzzeitig gespeichert, damit sie einen Neustart des Servers übersteht und du nach einem Verbindungsabbruch zurückkehren kannst. Haben alle die Partie verlassen, wird sie gelöscht." + (o.host === "cloudflare" ? " Startet der Server neu und niemand kehrt zurück, geschieht das etwa zehn Minuten später." : ""),
        "Beendete Partien gehen ohne Namen in die Statistik ein. Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO."],
      ["Rückmeldungen", `Wenn du eine Rückmeldung schickst, speichern wir deine Bewertungen, deinen Kommentar, deine Seite, das Ergebnis und die Uhrzeit, ohne deinen Namen und deine IP-Adresse. Bitte schreib nichts Persönliches in den Kommentar. Nach ${KEEP_DAYS} Tagen wird die Rückmeldung gelöscht. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO; unser Interesse ist, das Spiel zu verbessern.`, ...FORWARD.de(o)],
      ["Berichte, nur wenn du sie erlaubst", `Erlaubst du es im Menü oder schaltest du in den Einstellungen <em>Fehlerberichte automatisch senden</em> ein, schickt das Spiel von selbst einen Bericht, wenn ein Fehler auftritt, das Bild ruckelt, die Verbindung hakt oder Schüsse wirkungslos bleiben. Er enthält technische Angaben (Browser, Grafikkarte, Version) und den Verlauf der letzten 30 Sekunden: Bildrate, Verbindung, deine Seite, Klasse, Position und Gesundheit, aber keine Namen und keine Nachrichten. Einmal pro Besuch überträgt es die Bildrate mit dem Namen deiner Grafikkarte. Dein Name und deine IP-Adresse werden dabei nicht gespeichert. Fehlerberichte werden ${KEEP_DAYS} Tage nach dem letzten Auftreten gelöscht; Bildraten bleiben nur als Durchschnitt je Grafikkarte erhalten.`, ...ISSUES.de(o),
        "Ohne dein Zutun ist das ausgeschaltet, und du kannst es an derselben Stelle jederzeit wieder ausschalten. Rechtsgrundlage: deine Einwilligung, Art. 6 Abs. 1 lit. a DSGVO und § 25 Abs. 1 TDDDG."],
      ["Was in deinem Browser gespeichert wird", "Das Spiel speichert deine Einstellungen, deinen Namen, deine letzte Seite und Klasse und welche Einführungen du abgeschlossen hast. Für die laufende Partie kommt ein Schlüssel dazu, der dich an deinen Platz zurückbringt; er verschwindet, wenn du den Tab schließt. Nichts davon dient dazu, dich anderswo wiederzuerkennen, und eigene Cookies setzen wir nicht. Du kannst alles in deinem Browser löschen. Das ist für die Funktionen nötig, die du nutzt (§ 25 Abs. 2 Nr. 2 TDDDG)."],
      ["Download und Quelltext", `Die Programme und der Quelltext liegen auf ${GITHUB}. Dort gilt die Datenschutzerklärung von GitHub.`],
      ["Deine Rechte", "Du kannst Auskunft über deine Daten verlangen und sie berichtigen, löschen, einschränken oder dir übertragen lassen. Einer Verarbeitung aus berechtigtem Interesse kannst du widersprechen, eine Einwilligung für die Zukunft widerrufen. Weil wir Berichte ohne Namen speichern, können wir meist nicht erkennen, welche von dir stammen. Außerdem kannst du dich bei einer Datenschutzbehörde beschweren."],
    ],
  },
};

export function legalPage(page: Page, lang: Lang, o: Operator): string {
  const t = TEXTS[lang], body = page === "imprint" ? `<p>${contact(o)}</p><p>${t.fan}</p>`
    : t.sections(o).map(([title, ...text]) => `<h2>${title}</h2>${text.map((p) => `<p>${p}</p>`).join("")}`).join("");
  return `<!DOCTYPE html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${t[page]} · Arrakis: Citizen Hulud</title><style>
body{font:16px/1.6 system-ui,sans-serif;max-width:68ch;margin:0 auto;padding:32px 20px 64px;background:#1b110a;color:#f3e3c8}
h1{font-size:28px;margin:24px 0}h2{font-size:19px;margin:28px 0 6px;color:#ffb26b}p{margin:0 0 10px;overflow-wrap:anywhere}a{color:#ffcf9b}nav{display:flex;flex-wrap:wrap;gap:20px}</style>
<nav><a href="/">${t.back}</a><a href="?lang=${lang === "de" ? "en" : "de"}">${t.other}</a>${
    page === "imprint" ? `<a href="/api/privacy?lang=${lang}">${t.privacy}</a>` : hasImprint(o) ? `<a href="/api/imprint?lang=${lang}">${t.imprint}</a>` : ""}</nav>
<h1>${t[page]}</h1>${body}</html>`;
}
