import type { Card,Mode } from "../../reader";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";
import type { ReviewScope } from "../study/learning";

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
  counts.smart=counts.feed;
  return counts;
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

export function queue(cards:Card[],filter:Mode,source:string,sequential:boolean,order:Map<number,number>|null,ranked:Map<number,string>){
  if(filter==="smart"||filter==="mixed"||filter==="articles"){
    const byId=new Map<number,Card>();
    for(const c of cards)if(!c.dismissed)byId.set(c.id,c);
    const list:Card[]=[];
    for(const id of ranked.keys()){
      const c=byId.get(id);
      if(c)list.push(c);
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
