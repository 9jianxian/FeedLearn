import { language, tr } from "../i18n";
import { setColorScheme, signal } from "nsh";
import type { PreferencesStore } from "./preferences";

export type Scheme = "light" | "dark" | "system";
export type CloseAction = "ask" | "tray" | "quit";
type Preferences = { scheme: Scheme; close: CloseAction; lang?: "zh" | "en"; collapsed?: boolean; rail?: boolean };
const key = "feedlearn.desktop.v1";
const defaults: Preferences = { scheme: "light", close: "ask" };

function decode(text: string | null): Preferences {
  const saved = text ? JSON.parse(text) : null;
  return {
    ...(saved?.lang === "en" ? { lang: "en" as const } : {}),
    ...(saved?.rail===true ? {rail:true}:{}),
    ...(saved?.collapsed === true ? { collapsed: true } : {}),
    scheme: saved?.scheme === "dark" || saved?.scheme === "system" ? saved.scheme : "light",
    close: saved?.close === "tray" || saved?.close === "quit" ? saved.close : "ask",
  };
}

export function createDeviceSettings(host: { tray: () => void; quit: () => void }, storage:PreferencesStore, phone=false) {
  const value = signal(defaults);
  const prompt = signal(false);
  const remember = signal(false);
  const busy = signal(true);
  const error = signal("");
  let pendingClose = false;

  function finish() {
    busy.set(false);
    if (pendingClose) {
      pendingClose = false;
      requestClose();
    }
  }
  async function load() {
    try {
      const raw=await storage.getItem(key);
      const saved = !raw && phone ? {...defaults,scheme:"system" as const} : decode(raw);
      setColorScheme(saved.scheme);
      language.set(saved.lang ?? "zh");
      value.set(saved);
    } catch {
      setColorScheme("light");
      error.set(tr("无法读取本机设置，暂时使用浅色并在关闭时询问。"));
    } finally { finish(); }
  }
  void load();

  async function save(change: Partial<Preferences>) {
    if (busy()) return false;
    const next = { ...value(), ...change };
    busy.set(true);
    try {
      await storage.setItem(key, JSON.stringify(next));
      if (next.scheme !== value().scheme) setColorScheme(next.scheme);
      language.set(next.lang ?? "zh");
      value.set(next);
      error.set("");
      return true;
    } catch {
      error.set(tr("无法保存本机设置，请检查应用数据目录的写入权限。"));
      return false;
    } finally { finish(); }
  }

  function requestClose() {
    if (prompt()) return;
    if (busy()) { pendingClose = true; return; }
    const action = value().close;
    if (action !== "ask") return host[action]();
    remember.set(false);
    prompt.set(true);
  }
  function cancel() {
    if (!busy()) prompt.set(false);
  }
  async function decide(action: "tray" | "quit") {
    if (!prompt() || busy()) return;
    if (remember() && !(await save({ close: action }))) {
      remember.set(false);
      return;
    }
    prompt.set(false);
    host[action]();
  }
  return { value, prompt, remember, busy, error, save, requestClose, cancel, decide };
}
export type DeviceSettings = ReturnType<typeof createDeviceSettings>;
