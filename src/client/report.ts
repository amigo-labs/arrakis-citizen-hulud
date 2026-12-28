import type { Report } from "../shared/protocol.ts";
import { known, t } from "./lang.ts";

/** Which build and hardware a problem came from. Never contains the player's name. */
const about = { gpu: () => "unknown", state: () => "", log: () => "" };
const seen = new Set<string>();

/** Automatic reports leave the computer only if the player has allowed it. Feedback is sent by hand. */
let allowed = false;
export function allowReports(on: boolean) { allowed = on; }

export async function send(r: Report): Promise<string | null> {
  if (r.kind !== "feedback" && !allowed) return null;
  try {
    const res = await fetch("/api/report", { method: "POST", body: JSON.stringify(r), keepalive: true });
    if (res.ok) return null;
    return known(((await res.json()) as { error?: string }).error ?? "That did not work. Please try again.");
  } catch { return t("The server does not answer. Please try again."); }
}

export function reportError(message: string, stack = "") {
  message = message.slice(0, 300);
  // One broken frame repeats sixty times a second.
  if (!allowed || !message || seen.has(message) || seen.size >= 5) return;
  seen.add(message);
  const build = import.meta.url.split("/").pop();
  const facts = `${stack.slice(0, 1000)}\n${build} · ${gpu()} · ${about.state()}\n`.trimStart();
  // If it gets too long, the oldest seconds go.
  send({ kind: "error", message, detail: facts + about.log().slice(facts.length - 4000) });
}

export function watchErrors() {
  window.addEventListener("error", (e) => reportError(e.message, e.error?.stack));
  window.addEventListener("unhandledrejection", (e) => reportError(String(e.reason?.message ?? e.reason), e.reason?.stack));
}

export function describe(gl: WebGLRenderingContext | WebGL2RenderingContext, state: () => string, log: () => string) {
  about.gpu = () => {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 160);
  };
  about.state = state; about.log = log;
  gl.canvas.addEventListener("webglcontextlost", () => reportError("The graphics card dropped the picture (WebGL context lost)"));
}

/** Read only when it is needed for a report, and never without consent. */
export const gpu = () => (allowed ? about.gpu() : "unknown");

const QUESTIONS = [["fun", "How much fun was it?", "None", "A lot"], ["fair", "Did it feel fair?", "Not at all", "Very"]] as const;

/** Two ratings and a comment. The one form moves between the pause panel and the end of a match. */
export class Feedback {
  readonly form = document.createElement("form");
  constructor(private context: () => { faction: string; result: string }) {
    this.form.className = "feedback";
    this.reset();
    this.form.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(this.form), text = String(f.get("text") ?? "").trim();
      const fun = Number(f.get("fun") ?? 0), fair = Number(f.get("fair") ?? 0);
      const note = this.form.querySelector("output")!;
      if (!fun && !fair && !text) { note.textContent = t("Pick a number or write a comment first."); return; }
      const button = this.form.querySelector("button")!;
      button.disabled = true;
      const problem = await send({ kind: "feedback", fun, fair, text, ...this.context() });
      button.disabled = false;
      if (problem) note.textContent = problem;
      else { this.reset(); this.form.querySelector("output")!.textContent = t("Thank you! Your feedback has arrived."); }
    };
  }

  private reset() {
    this.form.innerHTML = QUESTIONS.map(([id, text, low, high]) =>
      `<fieldset><legend>${t(text)}</legend><span>${t(low)}</span>${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${id}" value="${n}"><b>${n}</b></label>`).join("")}<span>${t(high)}</span></fieldset>`).join("")
      + `<textarea name="text" maxlength="1000" rows="3" aria-label="${t("Comment")}" placeholder="${t("What should change? What went wrong?")}"></textarea>
         <div><button>${t("Send feedback")}</button><output></output></div>`;
  }
}
