import {signal} from "nsh";
import {listPosition} from "../selection";
import type {PreferencesStore} from "../settings/preferences";
import {reason} from "../native";

type Panel=""|"sort"|"filter"|"collections"|"actions"|"chapters"|"read"|"more";
type Sort="recent"|"arrival"|"name";

export function shelfState(prefs:PreferencesStore,scope:string,flash:(s:string)=>void){
  const panel=signal<Panel>(""),selected=signal(new Set<string>()),selecting=signal(false);
  const sort=signal<Sort>("recent"),preferShelf=signal(false),scroll=listPosition();
  const query=signal(""),collection=signal(""),status=signal(0),source=signal(0),age=signal(0),tag=signal(0);
  const special=signal<""|"updates"|"clips">("");
  const folders=signal(new Set<string>());
  let sorted=false,switched=false,writes=Promise.resolve();
  const key="feedlearn.shelf.view.v1:"+scope;
  void prefs.getItem(key).then(raw=>{
    if(!raw)return;
    const value=JSON.parse(raw);
    if(!sorted&&(value?.sort==="arrival"||value?.sort==="name"))sort.set(value.sort);
    if(!switched)preferShelf.set(value?.shelf===true);
  }).catch(e=>flash(reason(e)));
  function remember(){
    writes=writes.then(()=>prefs.setItem(key,JSON.stringify({sort:sort(),shelf:preferShelf()}))).catch(e=>flash(reason(e)));
  }
  function setView(v:boolean){switched=true;preferShelf.set(v);remember();}
  function order(v:Sort){sorted=true;sort.set(v);remember();}
  function cancel(){
    selected.set(new Set());selecting.set(false);panel.set("");
  }
  function reset(){
    special.set("");status.set(0);source.set(0);age.set(0);tag.set(0);folders.set(new Set());
  }
  function back(){
    if(panel()){panel.set("");return true;}
    if(selecting()){cancel();return true;}
    return false;
  }
  return {frozen:new Map<string,number>(),query,sort,order,preferShelf,setView,collection,status,source,age,tag,special,folders,selected,selecting,panel,scroll,reset,cancel,back};
}
