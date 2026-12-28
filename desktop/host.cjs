/** The game server on this computer, in a process of its own, so that neither side can slow the other down. */
const { app, utilityProcess } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { OFFICIAL } = require("./address.cjs");

const SERVER = path.join(__dirname, "app", "server.mjs");
let child = null, ready = null;

/** Resolves with the address once the server listens; a running one is used again. */
function start(onCrash) {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    if (!fs.existsSync(SERVER)) throw new Error("No server inside: run `bun run build:desktop` first");
    const own = (child = utilityProcess.fork(SERVER, [], {
      serviceName: "Arrakis server", stdio: "inherit",
      env: { ...process.env, DATA_DIR: path.join(app.getPath("userData"), "server"), REPORT_TO: OFFICIAL, GITHUB_TOKEN: "" },
    }));
    let up = false;
    own.once("message", (m) => { up = true; resolve(`http://localhost:${m.port}`); });
    own.once("exit", (code) => {
      if (child !== own) return;
      child = ready = null;
      if (up) onCrash(); else reject(new Error(`The server ended with ${code}`));
    });
  });
  ready.catch(() => { ready = null; });
  return ready;
}

/** Running matches are saved and go on the next time. */
function stop() {
  const own = child;
  child = ready = null;
  if (!own) return Promise.resolve();
  return new Promise((done) => {
    const late = setTimeout(() => own.kill(), 3000);
    own.once("exit", () => { clearTimeout(late); done(); });
    own.postMessage("stop");
  });
}

module.exports = { start, stop, running: () => !!child };
