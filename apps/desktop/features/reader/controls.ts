import { signal } from "nsh";
import { Window } from "nsh/desktop";
import type {PreferencesStore} from "../settings/preferences";
import {tr} from "../i18n";
const defaults={f:"f",l:"l",m:"m",h:"h"};
export const commands=["f","l","m","h"] as const;
type Key=typeof commands[number];
export function readingControls(prefs:PreferencesStore,flash:(message:string)=>void){
  const key="feedlearn.controls.v1";
  const focus=signal(false),width=signal(960),sidebar=signal(0),keys=signal(defaults);
  let previous:"normal"|"maximized"="normal",touched=false;
  function valid(values:typeof defaults){
    return commands.every(k=>/^[a-z]$/.test(values[k])) && new Set(commands.map(k=>values[k])).size===4;
  }
  void prefs.getItem(key).then(raw=>{
    if(!raw||touched)return;
    const value=JSON.parse(raw);
    if(value.keys&&valid(value.keys))keys.set(value.keys);
    if([680,800,960,1200].includes(value.width))width.set(value.width);
    if(Number.isInteger(value.sidebar)&&value.sidebar>=190&&value.sidebar<=460)sidebar.set(value.sidebar);
  }).catch(()=>{});
  let pending=Promise.resolve();
  function save(){
    touched=true;
    const raw=JSON.stringify({keys:keys(),width:width(),sidebar:sidebar()});
    pending=pending.then(()=>prefs.setItem(key,raw)).catch(()=>flash(tr("未能保存阅读设置")));
  }
  function setKey(k:Key,letter:string){
    const next={...keys(),[k]:letter.toLowerCase()};
    if(!valid(next))return false;
    keys.set(next);save();return true;
  }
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
  return {keys,focus,sidebar,width,save,setKey,fullscreen,escape,
    reset:()=>{keys.set(defaults);save();},setWidth:(n:number)=>{width.set(n);save();}};
}
export type Controls=ReturnType<typeof readingControls>;
