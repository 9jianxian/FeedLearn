import type { Card,Mode } from "../../reader";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";
import type { ReviewScope } from "../study/learning";
import { batch,signal } from "nsh";

export const summaryLimit=256;
export function cacheSummary(cache:Map<number,string>,id:number,value:string){
  if(cache.size>=summaryLimit&&!cache.has(id)){
    const oldest=cache.keys().next();
    if(!oldest.done)cache.delete(oldest.value);
  }
  cache.set(id,value);
}

export function countsFor(cards:Card[]){
  const counts:Partial<Record<Mode,number>>={feed:0,history:0,favorite:0,mastered:0,dismissed:0,later:0};
  for(const c of cards){
    if(!c.dismissed)counts.feed!++;
    if(c.lastRead!==null)counts.history!++;
    if(c.favorite)counts.favorite!++;
    if(c.mastered)counts.mastered!++;
    if(c.dismissed)counts.dismissed!++;
    if(c.later)counts.later!++;
  }

  return counts;
}

// Queues and chapter lists hold the same rows as the shelf. A flag edit
// need not rebuild their order. Publish changes separately from membership.
export function readerIndex(initial:Card[]){
  const structure=signal(initial),revision=signal(0),progressVersion=signal(0);
  let lookup:Map<number,Card>|undefined,totals:ReturnType<typeof countsFor>|undefined;
  let paths:Map<string,[number,number]>|undefined;
  const savedVersion=signal(0);
  let saved:Set<number>|undefined;
  function favorites(){
    savedVersion();
    const list=structure();
    if(!saved){
      saved=new Set();
      for(const c of list)if(c.favorite&&!c.dismissed)saved.add(c.id);
    }
    return saved;
  }
  function cards(){revision();return structure();}
  function counts(){const list=cards();return totals??=countsFor(list);}
  function byId(){
    const list=structure();
    if(!lookup){lookup=new Map();for(const c of list)lookup.set(c.id,c);}
    return lookup;
  }
  function addProgress(c:Card,delta:number,read:number){
    if(!paths||c.rss)return;
    let key="";
    for(const part of c.name.split("/")){
      key=key?key+"/"+part:part;
      const pair=paths.get(key)??[0,0];
      pair[0]+=read;pair[1]+=delta;
      paths.set(key,pair);
    }
  }
  function progress(){
    progressVersion();
    const list=structure();
    if(!paths){
      paths=new Map();
      for(const c of list)if(!c.dismissed)addProgress(c,1,Number(c.lastRead!==null));
    }
    return paths;
  }
  function replace(list:Card[]){
    lookup=undefined;totals=undefined;paths=undefined;saved=undefined;
    structure.set(list);
  }
  function update(id:number,key:"favorite"|"later"|"mastered"|"dismissed"|"lastRead",value:boolean|number,row?:Card){
    const c=row?.id===id?row:byId().get(id);
    if(!c||c[key]===value)return;
    batch(()=>{
      if(key==="lastRead"){
        if(c.lastRead===null){
          if(totals)totals.history!++;
          if(!c.dismissed){addProgress(c,0,1);progressVersion.set(progressVersion()+1);}
        }
        c.lastRead=Number(value);
      }else{
        const delta=value?1:-1;
        if(totals)totals[key]!+=delta;
        c[key]=!!value;
        if(saved&&(key==="favorite"||key==="dismissed")){
          if(c.favorite&&!c.dismissed)saved.add(id);else saved.delete(id);
          savedVersion.set(savedVersion()+1);
        }
        if(key==="dismissed"){
          if(totals)totals.feed!-=delta;
          addProgress(c,-delta,c.lastRead===null?0:-delta);
          // Re-key structural caches, including the local link resolver.
          structure.set(structure().slice());
        }
      }
      revision.set(revision()+1);
    });
  }
  return {cards,structure,byId,counts,progress,favorites,revision,replace,update};
}

// Map insertion order is the order returned by Rust. No second sort in the UI.
export function buildSession(db:Notebook,which:Mode,scope:ReviewScope){
  if(which==="smart")return new Map(read<[number,string][]>(db.recommendations(scope)));
  const ranked=new Map<number,string>();
  if(which==="mixed"||which==="articles"){
    for(const id of read<number[]>(db.streamIds(which==="mixed")))ranked.set(id,"");
  }
  return ranked;
}

export function queue(cards:Card[],filter:Mode,source:string,sequential:boolean,order:Map<number,number>|null,ranked:Map<number,string>,index?:Map<number,Card>){
  if(filter==="smart"||filter==="mixed"||filter==="articles"){
    const byId=index??new Map<number,Card>();
    if(!index)for(const c of cards)byId.set(c.id,c);
    const list:Card[]=[];
    for(const id of ranked.keys()){
      const c=byId.get(id);
      if(c&&!c.dismissed)list.push(c);
    }
    return list;
  }
  const list=cards.filter(c=>{
    if(filter==="notes")return !c.rss&&!c.dismissed;
    if(filter==="file")return c.name===source&&(!sequential||!c.dismissed);
    if(filter==="feed")return !c.dismissed;
    if(filter==="history")return c.lastRead!==null;
    return c[filter];
  });
  if(sequential&&filter==="file"&&/\.pdf$/i.test(source)){
    const page=(c:Card)=>Number(/^PDF · 第 (\d+)(?:–\d+)? 页/.exec(c.trail)?.[1]??Infinity);
    list.sort((a,b)=>page(a)-page(b));
  }else if(order)list.sort((a,b)=>(order.get(a.id)??0)-(order.get(b.id)??0));
  else if(filter==="history")list.sort((a,b)=>(b.lastRead??0)-(a.lastRead??0));
  return list;
}
