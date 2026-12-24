import {signal} from "nsh";
import type {Notebook} from "feedlearn-native";
import type {PreferencesStore} from "../settings/preferences";
import {read,reason} from "../native";
import type {Card,Mode} from "../../reader";
import {passages} from "./passages";

export function activity(db:Notebook,prefs:PreferencesStore,scope:string,flash:(s:string)=>void,dirty:()=>void){
  const visits=signal<number[]>([]),browsing=signal(false),filter=signal("");
  const share=signal(false),target=signal<number|null>(null);
  const key="feedlearn.visits.v1:"+scope,setting="feedlearn.sharePosition.v1:"+scope;
  let touched=false,changed=false,pending=Promise.resolve(),timer:number|undefined;
  void prefs.getItem(key).then(raw=>{
    const ids=JSON.parse(raw||"[]");
    if(!touched&&Array.isArray(ids))visits.set(ids.filter(Number.isSafeInteger).slice(0,200));
  }).catch(()=>{});
  void prefs.getItem(setting).then(v=>{if(!changed)share.set(v==="1");}).catch(()=>{});
  function enable(){
    changed=true;
    share.set(!share());
    void prefs.setItem(setting,share()?"1":"0").catch(e=>flash(reason(e)));
  }
  function save(ids:number[]){
    touched=true;
    visits.set(ids);
    pending=pending.then(()=>ids.length?prefs.setItem(key,JSON.stringify(ids)):prefs.removeItem(key)).catch(e=>flash(reason(e)));
  }
  function dwell(id:number){
    if(visits()[0]!==id)save([id,...visits().filter(v=>v!==id).slice(0,199)]);
  }
  function list(cards:Card[],mode:Mode,normal:Card[]){
    if(mode==="history"&&browsing()){
      const byId=new Map(cards.map(c=>[c.id,c]));
      return visits().map(id=>byId.get(id)).filter((c):c is Card=>!!c);
    }
    if(mode!=="favorite"&&mode!=="later")return normal;
    if(!normal.length)return normal;
    const dates=new Map(read<[number,number,number][]>(db.flagDates()).map(([id,f,l])=>[id,mode==="favorite"?f:l]));
    return normal.filter(c=>!filter()||c.name===filter()).sort((a,b)=>(dates.get(b.id)??0)-(dates.get(a.id)??0));
  }
  const anchor=()=>read<[number,number,number]|null>(db.anchor());
  let update:(()=>void)|undefined;
  function flush(){
    clearTimeout(timer);const next=update;update=undefined;
    if(share())next?.();
  }
  function record(c:Card,hash:number,pct:number){
    if(!share()||target()!==null)return;
    clearTimeout(timer);
    update=()=>{
      try{read(db.saveAnchor(c.id,hash,pct));dirty();}
      catch(e){flash(reason(e));}
    };
    timer=setTimeout(flush,900);
  }
  let page=0;
  function takePage(){const current=page;page=0;return current;}
  function resume(c:Card,body:string){
    const a=anchor();
    if(!a||a[0]!==c.id)return false;
    const spot=passages(c,body).locate(a[1],a[2]);
    page=spot.page;
    target.set(spot.pct);return true;
  }
  return {takePage,list,browsing,visits,filter,dwell,clear:()=>save([]),share,enable,anchor,record,flush,resume,target};
}
