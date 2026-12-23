import { tr } from "../i18n";
import { computed, signal } from "nsh";
import type { PreferencesStore } from "./preferences";
import { palette } from "./theme";

// These display choices belong to this installation, independently of the open library.
const key = "feedlearn.appearance.v1";

const leading = [1.45, 1.75, 2];
export const defaults = { size: 17, spacing: 1, paper: 0 };
export const minSize = 14, maxSize = 24;
type Appearance = typeof defaults;

function validated(value: Partial<Appearance> | null): Appearance {
  function bounded(n: unknown, low: number, high: number, fallback: number) {
    return typeof n === "number" && Number.isInteger(n) && n >= low && n <= high ? n : fallback;
  }
  return {
    size: bounded(value?.size, minSize, maxSize, defaults.size),
    spacing: bounded(value?.spacing, 0, leading.length - 1, defaults.spacing),
    paper: bounded(value?.paper, 0, 2, defaults.paper),
  };
}

export function createAppearance(storage:PreferencesStore, phone=false) {
  const value = signal(defaults);
  const busy = signal(true);
  const error = signal("");
  async function load() {
    try {
      const saved = await storage.getItem(key);
      if (saved) value.set(validated(JSON.parse(saved)));
      else if(phone){
        const size=Number(await storage.getItem("feedlearn.mobile.font"));
        if([15,17,19,21].includes(size))value.set({...defaults,size});
      }
    } catch {
      error.set(tr("无法读取本机排版，已使用默认值。"));
    } finally {
      busy.set(false);
    }
  }
  void load();

  async function change(patch: Partial<Appearance>) {
    if (busy()) return;
    const next = validated({ ...value(), ...patch });
    busy.set(true);
    try {
      await storage.setItem(key, JSON.stringify(next));
      value.set(next);
      error.set("");
    } catch {
      error.set(tr("本机未能保存排版。请检查应用数据目录的写入权限。"));
    } finally {
      busy.set(false);
    }
  }

  function type(compact: boolean, code = false) {
    const { size, spacing } = value();
    const fontSize = Math.max(code ? 12 : 14, size - (compact ? 2 : 0) - (code ? 3 : 0));
    return { fontSize, lineHeight: Math.round(fontSize * leading[spacing]) };
  }
  return { value, busy, error, change, type, background: computed(() => palette().paper[value().paper]) };
}
