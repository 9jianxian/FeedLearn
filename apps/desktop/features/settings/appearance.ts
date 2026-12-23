import { tr } from "../i18n";
import { computed, signal } from "nsh";
import type { PreferencesStore } from "./preferences";
import { palette } from "./theme";

// These display choices belong to this installation, independently of the open library.
const key = "feedlearn.appearance.v1";

const leading = [1.45, 1.75, 2];
export const defaults = { size: 17, spacing: 1, paper: 0 };
export const minSize = 14, maxSize = 24;
const options={font:0,paragraph:1,margin:1,indent:0,hide:0,haptic:1,fade:1,readGoal:10,reviewGoal:5,recall:0};
type Appearance = typeof defaults & typeof options;

function validated(value: Partial<Appearance> | null): Appearance {
  function bounded(n: unknown, low: number, high: number, fallback: number) {
    return typeof n === "number" && Number.isInteger(n) && n >= low && n <= high ? n : fallback;
  }
  const extra={...options};
  for(const field of Object.keys(options) as (keyof typeof options)[]){
    const goal=field==="readGoal"||field==="reviewGoal";
    extra[field]=bounded(value?.[field],goal?1:0,goal?999:["hide","indent","haptic","recall"].includes(field)?1:2,options[field]);
  }
  return {
    ...extra,
    size: bounded(value?.size, minSize, maxSize, defaults.size),
    spacing: bounded(value?.spacing, 0, leading.length - 1, defaults.spacing),
    paper: bounded(value?.paper, 0, 2, defaults.paper),
  };
}

export function createAppearance(storage:PreferencesStore, phone=false) {
  const value = signal(validated(null));
  const busy = signal(true);
  const error = signal("");
  async function load() {
    try {
      const saved = await storage.getItem(key);
      if (saved) value.set(validated(JSON.parse(saved)));
      else if(phone){
        const size=Number(await storage.getItem("feedlearn.mobile.font"));
        if([15,17,19,21].includes(size))value.set({...defaults,...options,size});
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
      await storage.setItem(key, JSON.stringify(next,(k,v)=>Object.prototype.hasOwnProperty.call(options,k)&&v===options[k as keyof typeof options]?undefined:v));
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
    const family=(phone?["","serif","monospace"]:["","SimSun","KaiTi"])[value().font];
    return { ...(!code&&family?{fontFamily:family}:{}), fontSize, lineHeight: Math.round(fontSize * leading[spacing]) };
  }
  const margin=()=> (value().margin-1)*(phone?8:16);
  const paragraph=(base:number)=>({marginBottom:[3,base,base+10][value().paragraph],textIndent:value().indent*value().size*2});
  return { margin,paragraph,value, busy, error, change, type, background: computed(() => palette().paper[value().paper]) };
}
