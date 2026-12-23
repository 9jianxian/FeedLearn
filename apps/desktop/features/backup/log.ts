import {signal,untracked} from "nsh";
import type {PreferencesStore} from "../settings/preferences";

const key="feedlearn.events.v1";
export const events=["startup","library","operation","import","folder","feeds","images","snapshot","complete","restore","export","backup","recover","switch","delta","sync","list","test","upload","download","checkUpdate","installUpdate","exportLog","save","forget","load","pdf","watch"] as const;
type EventName=typeof events[number];
const outcomes=["start","ok","cancel","failed","permission","storage","network","conflict","validation","interrupted","merged"] as const;
type Outcome=typeof outcomes[number];
type Entry={time:number;event:EventName;result:Outcome;count:number;duration:number};
function classify(e:unknown):Outcome{
  const text=String(e);
  if(/权限|授权|permission|401|403/i.test(text))return "permission";
  if(/校验|无效|损坏|摘要|signature|签名/i.test(text))return "validation";
  if(/变化|冲突|412|conflict/i.test(text))return "conflict";
  if(/空间|目录|磁盘|storage|507/i.test(text))return "storage";
  if(/连接|超时|网络|HTTP|WebDAV|GitHub/i.test(text))return "network";
  return "failed";
}
// Persist only fixed categories and numeric metrics, including when reading older log files.
function valid(n:unknown):n is number{return typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<8640000000000000;}
export function createLog(prefs:PreferencesStore,startup?:"ok"|"failed"){
  const entries=signal<Entry[]>(startup?[{time:Date.now(),event:"startup",result:startup,count:0,duration:0}]:[]);
  const failed=signal(false);
  let cleared=false;
  const loaded=prefs.getItem(key).then(raw=>{
    if(!raw||cleared)return;
    const prior=JSON.parse(raw);
    if(!Array.isArray(prior))return;
    const clean:Entry[]=[];
    for(const item of prior.slice(0,300)){
      if(!item)continue;
      const {time,event,result,duration,count}=item;
      if(valid(time)&&events.includes(event)&&outcomes.includes(result)&&valid(count)&&valid(duration))clean.push({time,event,result,count,duration});
    }
    entries.set([...entries(),...clean].slice(0,300));
  }).catch(()=>failed.set(true));
  let queue=loaded.then(()=>{});
  let pending=false;
  function save(){
    if(pending)return;
    pending=true;
    queue=queue.then(()=>{
      pending=false;
      return prefs.setItem(key,JSON.stringify(entries()));
    }).then(()=>failed.set(false)).catch(()=>{failed.set(true);});
  }
  if(startup)save();
  function add(event:EventName,result:Outcome,count=0,started=0){
    const time=Date.now(),duration=started?Math.max(0,time-started):0;
    entries.set([{time,event,result,count:valid(count)?count:0,duration},...untracked(()=>entries().slice(0,299))]);
    save();
  }
  function clear(){cleared=true;entries.set([]);save();}
  function dump(){return ["FeedLearn UTC event result count ms",...entries().map(e=>[new Date(e.time).toISOString(),e.event,e.result,e.count,e.duration].join(" "))].join("\n");}
  return {entries,failed,clear,dump,add,error:(event:EventName,e:unknown,started=0)=>add(event,classify(e),0,started),flush:()=>queue};
}
export type EventLog=ReturnType<typeof createLog>;
