import {signal} from "nsh";
import type {Notebook} from "feedlearn-native";
import type {PreferencesStore} from "../settings/preferences";
import {read,reason} from "../native";
import type {Card,Mode} from "../../reader";
import {passages} from "./passages";

export function activity(db:Notebook,prefs:PreferencesStore,scope:string,flash:(s:string)=>void,dirty:()=>void){
  const folder=signal(0),bySource=signal(false),withNotes=signal(false);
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
  function list(cards:Card[],mode:Mode,normal:Card[],notes?:Set<number>){
    if(mode==="history"&&browsing()){
      const byId=new Map(cards.map(c=>[c.id,c]));
      return visits().map(id=>byId.get(id)).filter((c):c is Card=>!!c);
    }
    if(mode!=="favorite"&&mode!=="later")return normal;
    if(!normal.length)return normal;
    const dates=new Map(read<[number,number,number][]>(db.flagDates()).map(([id,f,l])=>[id,mode==="favorite"?f:l]));
    const items=normal.filter(c=>(!filter()||c.name===filter())&&(!notes||notes.has(c.id)))
      .sort((a,b)=>(dates.get(b.id)??0)-(dates.get(a.id)??0));
    if(!bySource())return items;
    const sources=new Map<string,Card[]>();
    for(const card of items){
      const group=sources.get(card.name);
      if(group)group.push(card);else sources.set(card.name,[card]);
    }
    return [...sources.values()].flat();
  }
  const anchor=()=>read<[number,number,number]|null>(db.anchor());
  const publishedKey="feedlearn.position.sent.v1:"+scope;
  const sent=signal<string|null|undefined>(undefined);
  void prefs.getItem(publishedKey).then(value=>{if(sent()===undefined)sent.set(value);}).catch(()=>sent.set(null));
  function differentAnchor(){
    if(!share()||sent()===undefined)return null;
    const shared=anchor();
    return shared&&JSON.stringify(shared)!==sent()?shared:null;
  }
  function published(id:number,hash:number,pct:number){
    const value=JSON.stringify([id,hash,pct]);
    if(sent()===value)return;
    sent.set(value);
    pending=pending.then(()=>prefs.setItem(publishedKey,value)).catch(e=>flash(reason(e)));
  }
  let update:(()=>void)|undefined;
  function flush(){
    clearTimeout(timer);const next=update;update=undefined;
    if(share())next?.();
  }
  function record(c:Card,hash:number,pct:number){
    if(!share()||target()!==null)return;
    clearTimeout(timer);
    update=()=>{
      try{
        read(db.saveAnchor(c.id,hash,pct));dirty();
        published(c.id,hash,pct);
      }
      catch(e){flash(reason(e));}
    };
    timer=setTimeout(flush,900);
  }
  // Local positions use opaque card IDs only. Never store paths, titles or passages in preferences.
  type Point=[number,number,number,number,number];
  const cache=new Map<number,Point>();
  const localKey="feedlearn.book.last:"+scope;
  const localId=signal(0);
  let activeLocal=false;
  void prefs.getItem(localKey).then(raw=>{const id=Number(raw);if(!activeLocal&&Number.isSafeInteger(id)&&id>0)localId.set(id);}).catch(e=>flash(reason(e)));
  const slot=(id:number)=>"feedlearn.book.v1:"+scope+":"+id;
  let saveTimer:number|undefined,queued:(()=>void)|undefined;
  let queuedFirst:number|undefined;
  function flushBook(){
    clearTimeout(saveTimer);const fn=queued;queued=undefined;queuedFirst=undefined;fn?.();
  }
  function rememberBook(first:number,c:Card,hash:number,pct:number,physical:number){
    const point:Point=[c.id,hash,pct,physical,Date.now()];
    if(queued&&queuedFirst!==first)flushBook();
    queuedFirst=first;
    cache.delete(first);
    if(cache.size>=96)cache.delete(cache.keys().next().value!);
    cache.set(first,point);
    clearTimeout(saveTimer);
    queued=()=>{
      activeLocal=true;localId.set(c.id);
      pending=pending.then(async()=>{
        await prefs.setItem(slot(first),JSON.stringify(point));
        await prefs.setItem(localKey,String(c.id));
      }).catch(e=>flash(reason(e)));
      if(share()){
        try{read(db.saveProgress(c.id,hash,pct,physical));dirty();published(c.id,hash,pct);}catch(e){flash(reason(e));}
      }
    };
    saveTimer=setTimeout(flushBook,650);
  }
  async function lastBook(first:number,localOnly=false){
    let local=cache.get(first);
    try{
      if(!local){
        const v=JSON.parse((await prefs.getItem(slot(first)))||"null");
        if(Array.isArray(v)&&v.length===5&&v.every(Number.isSafeInteger)&&v[2]>=0&&v[2]<=100&&v[3]>=0)local=v as Point;
      }
      if(local&&!cache.has(first)){
        if(cache.size>=96)cache.delete(cache.keys().next().value!);
        cache.set(first,local);
      }
      // A remote update must never displace a local reading position.
      if(!local&&!localOnly&&share())return read<Point|null>(db.progressFor(first))??undefined;
    }catch(e){flash(reason(e));}
    return local;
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
  return {folder,checkpoint:()=>{flushBook();flush();return pending;},bySource,withNotes,localId,lastBook,rememberBook,flushBook,takePage,list,browsing,visits,filter,dwell,clear:()=>save([]),share,enable,anchor,differentAnchor,record,flush,resume,target};
}
