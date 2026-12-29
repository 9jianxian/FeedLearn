import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type {EventLog} from "../backup/log";
import {read,reason} from "../native";

import type {PreferencesStore} from "../settings/preferences";

type Candidate={change:string;legacy:boolean;images:boolean;saving:boolean;
  counts:{conflicts:number;toArchive:number;restored:number;modified:number;added:number}};

// Only edit already linked text notes. One ambiguous file stops the batch.
export function safeUpdates(items:Candidate[]){
  const selected:number[]=[];
  let changed=0;
  for(const [i,item] of items.entries()){
    if(item.change==="unchanged")continue;
    const c=item.counts;
    if(item.change!=="changed"||item.images||item.saving||item.legacy||
      c.conflicts!==0||c.toArchive!==0||c.restored!==0)return [];
    changed+=c.modified+c.added;
    if(!Number.isSafeInteger(changed)||changed>100||selected.length>=10)return [];
    selected.push(i);
  }
  return selected;
}
type Report={root:string;changes:number;unavailable:boolean};
export function createWatch(db:Notebook, canCheck:()=>boolean, level:()=>number,log:EventLog,prefs:PreferencesStore,scope:string,update:(root:string)=>void) {
  const enabled=signal(new Set<string>()), reports=signal<Report[]>([]), busy=signal(false),error=signal("");
  const automatic=signal(new Set<string>());
  const key="feedlearn.autoFolders.v1:"+scope;
  let version=0,write=Promise.resolve(),cursor=0;
  function setAuto(next:Set<string>){
    version++;
    automatic.set(next);
    const value=JSON.stringify([...next]);
    write=write.then(()=>prefs.setItem(key,value)).catch(e=>{
      automatic.set(new Set());error.set(reason(e));
    });
  }
  function toggleAuto(root:string){
    if(!enabled().has(root))return;
    const next=new Set(automatic());
    if(next.has(root))next.delete(root);else next.add(root);
    setAuto(next);
  }
  const pending=()=>reports().filter(r=>r.changes || r.unavailable);
  let timer:number|undefined, pollTimer:number|undefined, disposed=false;
  function refresh(){
    try{
      const roots=new Set(read<string[]>(db.watchedRoots()));
      enabled.set(roots);
      reports.set(reports().filter(r=>roots.has(r.root)));
    }catch(e){error.set(reason(e));}
  }
  function schedule(delay=300000){
    clearTimeout(timer);
    if(!disposed && enabled().size)timer=setTimeout(()=>check(false),delay);
  }
  function stop(){
    clearTimeout(pollTimer);
    db.cancelWatch();
    busy.set(false);
  }
  function check(manual=true){
    if(disposed || busy())return;
    if(!manual && !canCheck()){schedule(30000);return;}
    clearTimeout(timer);
    error.set("");
    function poll(){
      try {
        const result=read<Report[]|null>(db.pollWatch());
        if(!result){pollTimer=setTimeout(poll,300);return;}
        reports.set(result);
        const eligible=result.filter(v=>!v.unavailable&&v.changes&&automatic().has(v.root)&&enabled().has(v.root));
        if(!manual&&eligible.length&&canCheck())update(eligible[cursor++%eligible.length].root);
        if(result.some(item=>item.unavailable))log.add("watch","storage");
        else if(manual||pending().length)log.add("watch","ok",pending().length);
      }catch(e){log.error("watch",e);error.set(reason(e));}
      busy.set(false);
      schedule();
    }
    try{
      read(db.markdownLevel(level()));
      if(!read<boolean>(db.startWatch())){refresh();reports.set([]);return;}
      busy.set(true);
      poll();
    }catch(e){busy.set(false);log.error("watch",e);error.set(reason(e));schedule();}
  }
  function toggle(root:string){
    try {
      read(db.watchRoot(root,!enabled().has(root)));
      if(enabled().has(root))setAuto(new Set([...automatic()].filter(r=>r!==root)));
      stop();refresh();error.set("");
      if(enabled().size)check();
    }catch(e){error.set(reason(e));}
  }
  function mode(root:string){
    return !enabled().has(root)?"manual":automatic().has(root)?"auto":"notify";
  }
  function configure(root:string,value:"manual"|"notify"|"auto"){
    if(enabled().has(root)!==(value!=="manual"))toggle(root);
    if(enabled().has(root)&&!error()&&automatic().has(root)!==(value==="auto"))toggleAuto(root);
  }
  function start(){
    void prefs.getItem(key).then(raw=>{
      if(disposed||version||!raw)return;
      const roots=JSON.parse(raw);
      if(Array.isArray(roots)&&roots.every(v=>typeof v==="string"))automatic.set(new Set(roots));
    }).catch(()=>{});
    timer=setTimeout(()=>{refresh();schedule(1500);},500);
    return ()=>{disposed=true;clearTimeout(timer);stop();};
  }
  function invalidate(){stop();reports.set([]);refresh();schedule(1400);}
  return {mode,configure,automatic,toggleAuto,forgetAuto:(root:string)=>setAuto(new Set([...automatic()].filter(v=>v!==root))),enabled,reports,pending,busy,error,toggle,check,start,refresh,invalidate,pause:()=>{stop();schedule();}};
}
