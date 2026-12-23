import {signal,untracked} from "nsh";
import {day} from "../study/learning";
import type {PreferencesStore} from "../settings/preferences";

const key="feedlearn.events.v1";
export const events=["startup","library","operation","import","folder","feeds","images","snapshot","complete","restore","export","backup","recover","switch","delta","sync","list","test","upload","download","checkUpdate","installUpdate","exportLog","exportMarks","repair","cleanDelta","backupVault","recoverTrash","discardTrash","cacheLimit","clearImages","save","forget","load","pdf","watch"] as const;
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
export type LogStore=(op:"list"|"read"|"append"|"clear",today:string,date:string,value:string)=>string;
const encode=(e:Entry)=>[new Date(e.time).toISOString(),e.event,e.result,e.count,e.duration].join(" ");
function clean(item:Partial<Entry>|null):Entry|null{
  if(!item)return null;
  const {time,event,result,count,duration}=item;
  return valid(time)&&time>0&&event&&events.includes(event)&&result&&outcomes.includes(result)&&valid(count)&&valid(duration)?
    {time,event,result,count,duration}:null;
}
function decode(line:string){
  const [stamp,event,result,count,duration]=line.split(" ");
  return clean({time:Date.parse(stamp),event:event as EventName,result:result as Outcome,count:Number(count),duration:Number(duration)});
}
export function createLog(prefs:PreferencesStore,startup:"ok"|"failed",store?:LogStore){
  const entries=signal<Entry[]>([]),failed=signal(false),opened=signal(false);
  const dates=signal<string[]>([]),selected=signal(day());
  let last="",cleared=false;
  // In-memory hosts have no library directory. Keep their events within the session.
  const memory=new Map<string,string>();
  const files:LogStore=store??((op,today,date,value)=>{
    if(op==="clear")memory.clear();
    if(op==="append")memory.set(date,(memory.get(date)??"")+value+"\n");
    if(op==="list")return [...memory.keys()].sort().reverse().join("\n");
    return memory.get(date)??"";
  });
  function list(today:string){
    const days=files("list",today,"","").split("\n").filter(Boolean);
    last=today;
    dates.set(days);
    return days;
  }
  function select(date:string){
    try{
      const today=day();
      const rows=files("read",today,date,"").split("\n").map(decode).filter((e):e is Entry=>!!e);
      rows.sort((a,b)=>b.time-a.time);
      entries.set(rows);selected.set(date);
    }catch{entries.set([]);failed.set(true);}
  }
  function show(){
    try{const today=day();select(list(today)[0]??today);}
    catch{failed.set(true);}
    opened.set(true);
  }
  function add(event:EventName,result:Outcome,count=0,started=0){
    const time=Date.now(),today=day(new Date(time));
    const entry={time,event,result,count:valid(count)?count:0,duration:started?Math.max(0,time-started):0};
    try{
      if(last!==today)list(today);
      files("append",today,today,encode(entry));
      if(untracked(dates)[0]!==today)dates.set([today,...untracked(dates).filter(v=>v!==today)]);
      if(untracked(opened)&&untracked(selected)===today)entries.set([entry,...untracked(entries)]);
    }catch{failed.set(true);}
  }
  function clear(){
    cleared=true;
    try{
      files("clear",day(),"","");
      entries.set([]);dates.set([]);selected.set(day());failed.set(false);
    }catch{failed.set(true);}
  }
  // The v0.18 device list has no library id. Import it once into the first available library.
  const loaded=Promise.resolve().then(async()=>{
    add("startup",startup);
    if(!store)return;
    const raw=await prefs.getItem(key);
    if(!raw||cleared)return;
    const prior=JSON.parse(raw);
    if(!Array.isArray(prior))throw Error("Invalid log");
    const today=day(),now=new Date(),oldest=day(new Date(now.getFullYear(),now.getMonth(),now.getDate()-29,12));
    const batches=new Map<string,string[]>();
    for(const item of prior.slice(0,300).reverse()){
      const e=clean(item);
      if(!e)continue;
      const date=day(new Date(e.time));
      if(date<oldest||date>today)continue;
      if(!batches.has(date))batches.set(date,[]);
      batches.get(date)!.push(encode(e));
    }
    for(const [date,lines] of batches){
      const present=new Set(files("read",today,date,"").split("\n"));
      const missing=lines.filter(line=>!present.has(line));
      if(missing.length)files("append",today,date,missing.join("\n"));
    }
    list(today);
    if(opened())select(selected());
    await prefs.removeItem(key);
  }).catch(()=>{failed.set(true);});
  function dump(){return ["FeedLearn UTC event result count ms",...entries().map(encode)].join("\n");}
  return {entries,failed,dates,selected,select,show,opened,clear,dump,add,error:(event:EventName,e:unknown,started=0)=>add(event,classify(e),0,started),flush:()=>loaded};
}
export type EventLog=ReturnType<typeof createLog>;
