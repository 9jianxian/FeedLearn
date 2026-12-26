import { computed,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";
import { tr } from "../i18n";

export const scopes={all:"综合回顾",due:"到期复习",weak:"薄弱卡片",fresh:"未读新卡",favorites:"收藏回顾",covers:"遮挡回顾"} as const;
export type ReviewScope=keyof typeof scopes;
type Activity={day:string;fresh?:number;cards:number;opens:number;seconds:number;ratings:[number,number,number]};
type Dashboard={days:Activity[];due:number;weak:number;next:number|null;totals:[number,number]};
export function day(now=new Date()){
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
}
export function calendar(days:Activity[],span:number,now:Date){
  const map=new Map(days.map(d=>[d.day,d] as const));
  return Array.from({length:span},(_,i):Activity=>{
    const key=day(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1-span+i,12));
    return map.get(key)??{day:key,cards:0,seconds:0,opens:0,ratings:[0,0,0]};
  });
}
export function createLearning(db:Notebook){
  const scope=signal<ReviewScope>("all"),period=signal<7|30>(7);
  const now=signal(new Date());
  const stats=signal<Dashboard>({days:[],due:0,weak:0,next:null,totals:[0,0]});
  const month=computed(()=>calendar(stats().days,30,now()).map(d=>({...d,reviews:d.ratings.reduce((a,b)=>a+b,0)})));
  const history=computed(()=>month().slice(-period()));
  const summary=computed(()=>{
    let active=0,seconds=0,opens=0,reviews=0;
    const ratings=[0,0,0];
    for(const d of history()){
      if(d.opens||d.seconds||d.reviews)active++;
      seconds+=d.seconds;opens+=d.opens;reviews+=d.reviews;
      d.ratings.forEach((v,i)=>ratings[i]+=v);
    }
    return {active,seconds,opens,reviews,ratings};
  });
  function load(){
    const at=new Date();
    stats.set(read<Dashboard>(db.dashboard(day(at))));
    now.set(at);
  }
  const answered=signal(new Map<number,number>());
  function reset(which:ReviewScope){
    scope.set(which);answered.set(new Map());
  }
  function submit(card:number,rating:number){
    const delay=read<number>(db.rateCard(card,rating,day()));
    return delay===600?tr("10 分钟后复习"):delay===86400?tr("明天复习"):tr("{0} 天后复习",delay/86400);
  }
  return {month,scope,period,stats,history,summary,load,answered,reset,submit};
}
