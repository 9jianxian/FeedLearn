import type { Card,Mode } from "../../reader";

// Use IDs only. A round stays fixed while reading, including after opening full text.
export function makeRound(list:Card[],anchor:number|null,recent:number[],now=Math.floor(Date.now()/1000),arrivals=new Map<string,number>(),quiet=new Set<string>()){
  const sizes=new Map<string,number>();
  for(const c of list)sizes.set(c.name,(sizes.get(c.name)??0)+1);
  const seen=new Map(recent.map((id,i)=>[id,i]));
  const picks=list.map(c=>{
    const rank=seen.get(c.id);
    const age=c.lastRead===null?30:Math.max(0,(now-c.lastRead)/86400);
    // Exponential sampling without replacement. Huge documents get more
    // slots, but no longer drown out small notes at the beginning of a round.
    const fresh=(arrivals.get(c.name)??0)>now-7*86400;
    const weight=(0.22+Math.min(1,age/14))*(fresh?1.35:1)*(quiet.has(c.name)?0.12:1)*
      (c.mastered?0.18:1)/(sizes.get(c.name)!**0.82);
    const score=rank===undefined?-Math.log(Math.max(1e-12,Math.random()))/weight:1e12+rank;
    return {id:c.id,name:c.name,score:c.id===anchor?-1:score};
  }).sort((a,b)=>a.score-b.score);
  let last=list.find(c=>c.id===recent[recent.length-1])?.name;
  for(let i=0;i<picks.length;i++){
    // Bounded lookahead keeps the single-source case linear after sorting.
    if(picks[i].name===last&&picks[i].id!==anchor){
      for(let j=i+1;j<Math.min(i+13,picks.length);j++){
        if(picks[j].name!==last && picks[j].id!==recent[recent.length-1]){
          [picks[i],picks[j]]=[picks[j],picks[i]];
          break;
        }
      }
    }
    last=picks[i].name;
  }
  if(!anchor&&picks.length>1&&picks[0].id===recent[recent.length-1]){
    [picks[0],picks[1]]=[picks[1],picks[0]];
  }
  return new Map(picks.map((c,i)=>[c.id,i]));
}

export function orderedCards(list:Card[],order:Map<number,number>){
  const ranked:Card[]=new Array(order.size),extra:Card[]=[];
  for(const c of list){
    const i=order.get(c.id);
    if(i===undefined)extra.push(c);else ranked[i]=c;
  }
  return ranked.filter(Boolean).concat(extra);
}

export function restoreRound(list:Card[],saved:number[]){
  const remaining=new Set(list.map(c=>c.id));
  const order=new Map<number,number>();
  for(const id of saved)if(remaining.delete(id))order.set(id,order.size);
  for(const id of remaining)order.set(id,order.size);
  return order;
}

export type Round={scoped?:boolean;mode:Mode;ordered:boolean;id:number|null;ids:number[];prior:number[]};
export function parseRound(value:string|null):Round|null{
  if(!value)return null;
  try{
    const data:Round=JSON.parse(value);
    const valid=(ids:number[])=>Array.isArray(ids)&&ids.length<=500000&&ids.every(id=>Number.isSafeInteger(id)&&id>0);
    if(!data||!(data.id===null||Number.isSafeInteger(data.id))||typeof data.ordered!=="boolean"||!valid(data.ids)||!valid(data.prior)||
      !["mixed","articles","notes","later","feed","favorite","mastered","dismissed","history","file"].includes(data.mode))return null;
    return data;
  }catch{return null;}
}

// Only strip a leading display heading if its full text matches the card title.
// Preserve indented code, front matter and any meaningful subtitle.
export function displayExcerpt(text:string,title:string){
  const match=/^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+([^\n]+)\n/.exec(text);
  if(!match)return text;
  const normalize=(s:string)=>s.trim().replace(/^[^\p{L}\p{N}]+\s+/u,"").replace(/[ \t]+#+$/,"").trim();
  if(!normalize(title)||normalize(match[1])!==normalize(title))return text;
  const rest=text.slice(match[0].length).replace(/^(?:(?: {0,3}(?:---+|___+|\*\*\*+))?[ \t]*\r?\n)+/,"");
  return rest.trim()?rest:text;
}

export function contextLabel(c:Card|undefined,short:boolean){
  if(!c)return "";
  if(c.rss)return c.name.replace(/^RSS\/\d+\s*·\s*/,"");
  const file=c.name.split(/[\\/]/).pop()??"";
  if(!c.trail||/\.pdf$/i.test(file))return file;
  const stem=file.replace(/\.[^.]+$/,"");
  const parents=c.trail.split(" / ").filter(v=>v&&v!==stem&&v!==c.title);
  if(!parents.length)return file;
  return [short&&stem.length>12?stem.slice(0,10)+"…":file,...parents.slice(short?-1:-2)].join(" › ");
}
