import {local as t} from "./i18n";

// A pause preserves the remaining time, never renews a stale undo.
export function actionTimer(expire:()=>void){
  let timer:number|undefined,deadline=0,remaining=0;
  const holds=new Set<string>();
  function stop(){clearTimeout(timer);timer=undefined;remaining=0;holds.clear();}
  function start(ms=5000){
    stop();remaining=ms;deadline=Date.now()+ms;
    timer=setTimeout(()=>{stop();expire();},ms);
  }
  function pause(source:string){
    if(!remaining)return;
    holds.add(source);
    if(timer===undefined)return;
    remaining=Math.max(1,deadline-Date.now());
    clearTimeout(timer);timer=undefined;
  }
  function resume(source:string){
    if(holds.delete(source)&&!holds.size&&remaining)start(remaining);
  }
  function release(){if(holds.size)start(remaining);}
  return {start,stop,release,enter:()=>pause("pointer"),leave:()=>resume("pointer"),
    focus:()=>pause("focus"),blur:()=>resume("focus")};
}

export function readDate(seconds:number|null,now=new Date()){
  if(!seconds)return "";
  const d=new Date(seconds*1000),yesterday=new Date(now);
  yesterday.setDate(now.getDate()-1);
  const time=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
  if(d.toDateString()===now.toDateString())return t("今天 ","Today ")+time;
  if(d.toDateString()===yesterday.toDateString())return t("昨天 ","Yesterday ")+time;
  return (d.getFullYear()===now.getFullYear()?"":d.getFullYear()+"/")+(d.getMonth()+1)+"/"+d.getDate();
}

export function shortPath(path:string,limit:number){
  const chars=Array.from(path);
  if(chars.length<=limit)return path;
  const left=Math.max(3,Math.floor(limit*.32));
  return chars.slice(0,left).join("")+"…"+chars.slice(left+1-limit).join("");
}

// Adjacent reversed paths share the longest suffix. Only duplicates get a hint.
export function distinguishingParents(names:string[]){
  const paths=[...new Set(names)].map(name=>({name,parts:name.split("/").reverse()}));
  const result=new Map<string,string>();
  paths.sort((a,b)=>{
    for(let i=0;i<Math.min(a.parts.length,b.parts.length);i++){
      if(a.parts[i]!==b.parts[i])return a.parts[i]<b.parts[i]?-1:1;
    }
    return a.parts.length-b.parts.length;
  });
  for(let i=1;i<paths.length;i++){
    const a=paths[i-1],b=paths[i];
    let same=0;
    while(same<a.parts.length&&a.parts[same]===b.parts[same])same++;
    if(!same)continue;
    for(const entry of [a,b]){
      const hint=entry.parts.slice(1,same+1).reverse().join("/")||t("根目录","Root");
      if(hint.length>(result.get(entry.name)?.length??0))result.set(entry.name,hint);
    }
  }
  return result;
}
