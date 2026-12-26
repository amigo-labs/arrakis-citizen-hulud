/**
 * Desktop window for the game. It loads the client from the server it plays on, so client and server always match.
 * F10 opens the server page, F11 toggles full screen. Another server: --server=192.168.0.5:3000
 */
const { app, BrowserWindow, Menu, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { OFFICIAL, serverOrigin } = require("./address.cjs");

const PAGE = path.join(__dirname, "server.html");
const ALLOWED = new Set(["pointerLock", "fullscreen", "clipboard-sanitized-write"]);
const configFile = () => path.join(app.getPath("userData"), "server.json");

function saved() {
  try { return serverOrigin(JSON.parse(fs.readFileSync(configFile(), "utf8")).server) ?? OFFICIAL; } catch { return OFFICIAL; }
}
function save(server) {
  try { fs.writeFileSync(configFile(), JSON.stringify({ server })); } catch (e) { console.warn("Could not remember the server:", e.message); }
}

// Laptops with two graphics chips should use the fast one.
app.commandLine.appendSwitch("force_high_performance_gpu");

function open() {
  const wanted = process.argv.find((a) => a.startsWith("--server="))?.slice(9);
  let server = (wanted && serverOrigin(wanted)) || saved();
  const win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 960, minHeight: 600, backgroundColor: "#140d08", title: "Arrakis: Citizen Hulud",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const web = win.webContents;
  const play = () => { win.loadURL(server).catch(() => { /* did-fail-load shows the server page */ }); };
  /** `error` is a key of the texts on the server page. */
  const choose = (error = "", host = "") => win.loadFile(PAGE, { query: { server: server === OFFICIAL ? "" : server, error, host } });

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
      // The form on the server page: it has no other way to talk to this process.
      e.preventDefault();
      const next = serverOrigin(new URL(url).searchParams.get("server"));
      if (!next) return choose("address");
      save(server = next);
      return play();
    }
    if (new URL(url).origin !== server) e.preventDefault();
  });
  web.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || new URL(url).origin === server) shell.openExternal(url);
    return { action: "deny" };
  });
  play();
}

app.whenReady().then(() => {
  // No browser shortcuts: Ctrl+W must not close a running match. macOS needs a menu for Quit and the clipboard.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }]) : null);
  session.defaultSession.setPermissionRequestHandler((_web, permission, done) => done(ALLOWED.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_web, permission) => ALLOWED.has(permission));
  open();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) open(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
