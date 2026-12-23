import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type {EventLog} from "../backup/log";
import {read,reason} from "../native";

type Report={root:string;changes:number;unavailable:boolean};
export function createWatch(db:Notebook, canCheck:()=>boolean, level:()=>number,log:EventLog) {
  const enabled=signal(new Set<string>()), reports=signal<Report[]>([]), busy=signal(false),error=signal("");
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
      stop();refresh();error.set("");
      if(enabled().size)check();
    }catch(e){error.set(reason(e));}
  }
  function start(){
    timer=setTimeout(()=>{refresh();schedule(1500);},500);
    return ()=>{disposed=true;clearTimeout(timer);stop();};
  }
  function invalidate(){stop();reports.set([]);refresh();schedule(1400);}
  return {enabled,reports,pending,busy,error,toggle,check,start,refresh,invalidate,pause:()=>{stop();schedule();}};
}
