/**
 * Desktop window for the game. It loads the client from the server it plays on, so client and server always match.
 * That server is the official one, any other, or the one inside this program (host.cjs).
 * F10 opens the server page, F11 toggles full screen. Another server: --server=192.168.0.5:3000, the own one: --host
 */
const { app, BrowserWindow, Menu, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { OFFICIAL, serverOrigin } = require("./address.cjs");
const host = require("./host.cjs");

const PAGE = path.join(__dirname, "server.html");
const ALLOWED = new Set(["pointerLock", "fullscreen", "clipboard-sanitized-write"]);
const configFile = () => path.join(app.getPath("userData"), "server.json");

/** What was chosen last: { server } or { host: true }; null at the first start. */
function saved() {
  try {
    const c = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    return { host: c.host === true, server: serverOrigin(c.server) ?? OFFICIAL };
  } catch { return null; }
}
function save(choice) {
  try { fs.writeFileSync(configFile(), JSON.stringify(choice)); } catch (e) { console.warn("Could not remember the server:", e.message); }
}

// Laptops with two graphics chips should use the fast one.
app.commandLine.appendSwitch("force_high_performance_gpu");

function open() {
  const wanted = process.argv.find((a) => a.startsWith("--server="))?.slice(9);
  const last = wanted ? { server: serverOrigin(wanted) ?? OFFICIAL } : process.argv.includes("--host") ? { host: true } : saved();
  let server = last?.server ?? OFFICIAL, hosting = !!last?.host;
  const win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 960, minHeight: 600, backgroundColor: "#140d08", title: "Arrakis: Citizen Hulud",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const web = win.webContents;
  const play = async () => {
    if (hosting) {
      try { server = await host.start(() => { if (hosting && !win.isDestroyed()) choose("crashed"); }); } catch (e) {
        console.error(e);
        return void (win.isDestroyed() || choose("crashed"));
      }
    } else host.stop();
    if (!win.isDestroyed()) win.loadURL(server).catch(() => { /* did-fail-load shows the server page */ });
  };
  /** `error` is a key of the texts on the server page. */
  const choose = (error = "", name = "") => win.loadFile(PAGE, { query: { server: hosting || server === OFFICIAL ? "" : server, error, host: name } });

  web.on("before-input-event", (e, key) => {
    if (key.type !== "keyDown" || key.isAutoRepeat) return;
    if (key.key === "F11") win.setFullScreen(!win.isFullScreen());
    else if (key.key === "F10") choose();
    else return;
    e.preventDefault();
  });
  web.on("did-fail-load", (_e, code, _text, url, mainFrame) => {
    // -3 means that another navigation took over.
    if (!mainFrame || code === -3 || !url.startsWith("http")) return;
    // Loading the next page from within this event leaves a window that never paints again.
    setTimeout(() => { if (!win.isDestroyed()) choose("silent", new URL(url).host); }, 100);
  });
  web.on("will-navigate", (e, url) => {
    if (web.getURL().startsWith("file:")) {
      // The forms on the server page: they have no other way to talk to this process.
      e.preventDefault();
      const asked = new URL(url).searchParams, next = serverOrigin(asked.get("server"));
      if (!next) return choose("address");
      hosting = asked.has("host");
      if (!hosting) server = next;
      save(hosting ? { host: true } : { server });
      return void play();
    }
    if (new URL(url).origin !== server) e.preventDefault();
  });
  web.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || new URL(url).origin === server) shell.openExternal(url);
    return { action: "deny" };
  });
  if (last) play(); else choose();
}

app.whenReady().then(() => {
  // No browser shortcuts: Ctrl+W must not close a running match. macOS needs a menu for Quit and the clipboard.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }]) : null);
  session.defaultSession.setPermissionRequestHandler((_web, permission, done) => done(ALLOWED.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_web, permission) => ALLOWED.has(permission));
  open();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) open(); });
});
// The server saves running matches before the program ends.
app.on("before-quit", (e) => {
  if (!host.running()) return;
  e.preventDefault();
  host.stop().then(() => app.quit());
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
