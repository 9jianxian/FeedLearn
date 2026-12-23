import { computed, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type {EventLog} from "../backup/log";
import { read, reason } from "../native";

export type Scope = "all" | "folder" | "note" | "article";
type Target = {kind:Scope;label:string;count:number};
type Progress = {total:number;done:number;reused:number;failed:number;examples:string[];finished:boolean;cancelled:boolean;audit:boolean;purge:boolean;missing:number;removed:number};
const pageSize=5;

export function createImageCache(db:Notebook,inspect:()=>void,log:EventLog) {
  const preview=signal(false), automatic=signal(false), scanning=signal(false), error=signal("");
  const targets=signal<Target[]>([]), scope=signal<Scope>("all"), page=signal(0), query=signal("");
  const progress=signal<Progress|null>(null), active=signal("");
  const busy=signal(false);
  const matches=computed(()=>{
    const search=query().trim().toLowerCase(), kind=scope();
    return targets().map((t,index)=>({...t,index})).filter(t=>t.kind===kind && t.label.toLowerCase().includes(search));
  });
  const shown=computed(()=>matches().slice(page()*pageSize,(page()+1)*pageSize));
  const pages=()=>Math.ceil(matches().length/pageSize);
  let scanTimer:number|undefined, jobTimer:number|undefined;
  let opened=false;
  function mode(value:Scope) {scope.set(value);page.set(0);query.set("");}
  function change(value:boolean,card=false) {
    try {
      if(card)preview.set(read<boolean>(db.autoImages(value?3:2)));
      else automatic.set(read<boolean>(db.autoImages(value?1:0)));
      error.set("");
    }
    catch(e){error.set(reason(e));}
  }
  function close(){
    opened=false;
    clearTimeout(scanTimer);
    db.releaseTargets();
    targets.set([]);
    scanning.set(false);
  }
  function open(){
    opened=true;
    inspect();
    error.set("");
    mode("all");
    scanning.set(true);
    function poll(){
      try {
        const result=read<Target[]|null>(db.cacheTargets());
        if(result===null){scanTimer=setTimeout(poll,90);return;}
        targets.set(result);
      } catch(e){error.set(reason(e));}
      scanning.set(false);
    }
    try {
      automatic.set(read<boolean>(db.autoImages(-1)));
      preview.set(read<boolean>(db.autoImages(-2)));
      read(db.scanCache());
      poll();
    } catch(e){error.set(reason(e));scanning.set(false);}
  }
  function pollJob(){
    try {
      const p=read<Progress>(db.pollCache());
      progress.set(p);
      if(!p.finished){jobTimer=setTimeout(pollJob,160);return;}
      log.add("images",p.cancelled?"cancel":p.failed?"failed":"ok",p.failed||p.done);
    } catch(e){log.error("images",e);error.set(reason(e));}
    busy.set(false);
    if(opened) inspect();
  }
  function start(index:number,action:"download"|"audit"|"purge"|"retry"="download"){
    if(busy() || !targets()[index])return;
    try {
      error.set("");
      read(db.startCache(index,action));
      if(action!=="retry")active.set(targets()[index].label);
      busy.set(true);
      pollJob();
    } catch(e){log.error("images",e);error.set(reason(e));}
  }
  function cancel(){clearTimeout(jobTimer);db.cancelCache();if(busy())pollJob();}
  function dispose(){close();clearTimeout(jobTimer);db.cancelCache();}
  function manage(action:"audit"|"purge"|"retry"){
    const index=targets().findIndex(t=>t.kind==="all");
    if(index>=0)start(index,action);
  }
  return {preview,automatic,change,open,close,dispose,scanning,error,scope,mode,query,page,pages,shown,manage,available:()=>targets().length>0,
    progress,active,busy,start,cancel,reset:()=>progress.set(null)};
}
