import { keymap, signal } from "nsh";
import { Window } from "nsh/desktop";
import type {PreferencesStore} from "../settings/preferences";
import {tr} from "../i18n";
const defaults={
  f:"f",l:"l",m:"m",h:"h",up:"up",down:"down",space:"space",enter:"enter",escape:"escape",
  left:"left",right:"right",fullscreen:"mod+enter",again:"1",unsure:"2",known:"3",
  quick:"mod+p",sidebar:"mod+b",search:"mod+k",importFile:"mod+o",settings:"mod+,",manage:"mod+shift+k",tasks:"mod+shift+t",
};
export type Command=keyof typeof defaults;
export const commands=Object.keys(defaults) as Command[];
export const labels={
  f:"收藏",l:"稍后再看",m:"掌握",h:"隐藏",up:"上一张",down:"下一张",space:"下一张（备用）",
  enter:"阅读全文",escape:"返回卡片",left:"上一章",right:"下一章",fullscreen:"切换全屏",
  again:"忘记了",unsure:"有印象",known:"已掌握",quick:"快速打开",sidebar:"切换侧栏",search:"搜索卡片",
  importFile:"导入文件",settings:"设置",manage:"知识管理",tasks:"后台任务",
} as const satisfies Record<Command,string>;
const primary=[..."abcdefghijklmnopqrstuvwxyz0123456789,./[];-=",
  "up","down","left","right","space","enter","escape","pageup","pagedown","home","end","insert","delete","backspace",
  ...Array.from({length:12},(_,i)=>"f"+(i+1))];
const available=new Set(["","mod+","alt+","shift+","mod+shift+","mod+alt+","alt+shift+","mod+alt+shift+"]
  .flatMap(prefix=>primary.map(key=>prefix+key))
  .filter(key=>!["alt+f4","mod+q","f11","mod+alt+delete"].includes(key)));
function valid(values:typeof defaults){
  return commands.every(k=>available.has(values[k]))&&new Set(commands.map(k=>values[k])).size===commands.length;
}
// Only intercept keys while the settings row is explicitly recording.
export function captureKey(onKey:(key:string)=>void){
  const handlers:Record<string,()=>void>={};
  for(const key of available)handlers[key]=()=>onKey(key);
  return keymap.bind(handlers,{when:"always",overFocused:true});
}
export function keyLabel(key:string){
  const names:Record<string,string>={mod:"Ctrl",shift:"Shift",alt:"Alt",escape:"Esc",enter:"Enter",space:"Space",up:"↑",down:"↓",left:"←",right:"→",pageup:"PgUp",pagedown:"PgDn"};
  return key.split("+").map(k=>names[k]??k.toUpperCase()).join("+");
}
export function readingControls(prefs:PreferencesStore,flash:(message:string)=>void){
  const key="feedlearn.controls.v1";
  const focus=signal(false),width=signal(960),sidebar=signal(0),keys=signal(defaults);
  let previous:"normal"|"maximized"="normal",touched=false;

  void prefs.getItem(key).then(raw=>{
    if(!raw||touched)return;
    const value=JSON.parse(raw);
    const merged={...defaults,...value.keys};
    // Preserve earlier custom bindings, even if the new shortcut was already assigned.
    if(!value.keys?.quick&&Object.values(value.keys??{}).includes(defaults.quick))
      merged.quick=["mod+shift+p","mod+alt+p",...available].find(k=>!Object.values(merged).includes(k))??defaults.quick;
    if(valid(merged))keys.set(merged);
    if([680,800,960,1200].includes(value.width))width.set(value.width);
    if(Number.isInteger(value.sidebar)&&value.sidebar>=190&&value.sidebar<=460)sidebar.set(value.sidebar);
  }).catch(()=>{});
  let pending=Promise.resolve();
  function save(){
    touched=true;
    const raw=JSON.stringify({keys:keys(),width:width(),sidebar:sidebar()});
    pending=pending.then(()=>prefs.setItem(key,raw)).catch(()=>flash(tr("未能保存阅读设置")));
  }
  function setKey(k:Command,stroke:string){
    const next={...keys(),[k]:stroke};
    if(!valid(next))return false;
    keys.set(next);save();return true;
  }
  const label=(cmd:Command)=>keyLabel(keys()[cmd]);
  function fullscreen(){
    const main=Window.get("main"),mode=main?.state()?.mode;
    if(mode==="fullScreen")main?.setMode(previous);
    else {previous=mode==="maximized"?"maximized":"normal";main?.setMode("fullScreen");}
  }
  function escape(){
    if(Window.get("main")?.state()?.mode==="fullScreen"){fullscreen();return true;}
    if(focus()){focus.set(false);return true;}
    return false;
  }
  return {keys,label,focus,sidebar,width,save,setKey,fullscreen,escape,
    reset:()=>{keys.set(defaults);save();},setWidth:(n:number)=>{width.set(n);save();}};
}
export type Controls=ReturnType<typeof readingControls>;
