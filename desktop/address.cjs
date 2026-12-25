const OFFICIAL = "https://arrakis.amigo-labs.dev";

/** Turns what people type ("192.168.0.5:3000", "example.org") into an origin, or null if it is no web address. */
function serverOrigin(text) {
  let s = String(text ?? "").trim();
  if (!s) return OFFICIAL;
  if (!/^[a-z]+:\/\//i.test(s)) {
    const host = s.split(/[/:]/)[0];
    const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || !host.includes(".") || host.endsWith(".local");
    s = `${local ? "http" : "https"}://${s}`;
  }
  try {
    const url = new URL(s);
    return /^https?:$/.test(url.protocol) && url.hostname ? url.origin : null;
  } catch { return null; }
}

module.exports = { OFFICIAL, serverOrigin };
