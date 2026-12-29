import {actionTimer} from "../presentation";
import {computed,signal} from "nsh";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {previewText} from "../reader/rounds";

export type Flag="favorite"|"later"|"mastered"|"dismissed"|"excluded";
export type CardStatus="all"|Flag;
type Panel=""|"filter"|"flags"|"labels"|"more"|"card";
type Edit=Flag|number;
type Inputs={
  rows:()=>Card[]; byId:()=>Map<number,Card>; selected:()=>Set<number>; select:(ids:Set<number>)=>void;
  outside:()=>number; members:()=>Map<number,Set<number>>;
  excluded:(id:number)=>boolean; setExcluded:(ids:number[],value:boolean)=>void;
  command:(action:object)=>number; refresh:()=>void; run:(action:()=>void)=>void;
  summary:(id:number)=>string;
};

function summaryLine(text:string,card:Card){
  const body=previewText(text.slice(0,2400),card.title,card.rss,/\.pdf$/i.test(card.name));
  const lines:string[]=[];
  let fence="",code=false,table=false;
  for(const raw of body.split(/\r?\n/)){
    const line=raw.trim();
    if(!line)continue;
    if(fence){
      if(line.startsWith(fence)){fence="";continue;}
      if(!lines.length)code=true;
      lines.push(line);
    }else if(/^(?:`{3,}|~{3,})/.test(line)){
      fence=line.slice(0,3);
    }else if(/^\|?\s*:?-{2,}:?\s*\|/.test(line)||/^[-*_]{3,}$/.test(line))continue;
    else {
      let value=line.replace(/^#{1,6}\s+|^>\s*|^[-+*]\s+/,"")
        .replace(/!?\[([^\]]*)\]\([^)]+\)/g,"$1").replace(/\*\*|__|`/g,"");
      if(value.includes("|")&&(/^\||\|$/.test(value)||value.split("|").length>2)){
        if(!lines.length)table=true;
        value=value.split("|").map(v=>v.trim()).filter(Boolean).join(" · ");
      }
      if(!value||!lines.length&&value===card.title.trim())continue;
      lines.push(value);
    }
    if(lines.length>=3||lines[0]?.length>120)break;
  }
  return ((code?t("代码 · ","Code · "):table?t("表格 · ","Table · "):"")+lines.join(code||table?"   /   ":" ")).replace(/\s+/g," ").slice(0,200);
}

export function cardManagement(p:Inputs){
  const picking=signal(false),panel=signal<Panel>(""),one=signal(0);
  const undo=signal<{label:string;restore:()=>void}|null>(null);
  let anchor=0;
  const timer=actionTimer(()=>undo.set(null));
  const previews=new Map<number,{card:Card;text:string}>();
  function preview(card:Card){
    const old=previews.get(card.id);
    if(old?.card===card)return old.text;
    try{
      const text=summaryLine(card.summary||p.summary(card.id),card);
      if(previews.size>=96)previews.delete(previews.keys().next().value!);
      previews.set(card.id,{card,text});
      return text;
    }catch{return "";}
  }
  function dismiss(){panel.set("");one.set(0);}
  function cancel(){dismiss();anchor=0;picking.set(false);p.select(new Set());}
  function forget(){timer.stop();undo.set(null);}
  function reset(){cancel();forget();previews.clear();}
  function back(){
    if(panel()){dismiss();return true;}
    if(picking()){cancel();return true;}
    return false;
  }
  function pick(id:number,range=false){
    one.set(0);picking.set(true);
    const next=new Set(p.selected());
    if(range&&anchor){
      const rows=p.rows(),a=rows.findIndex(c=>c.id===anchor),b=rows.findIndex(c=>c.id===id);
      if(a>=0&&b>=0){
        for(let i=Math.min(a,b);i<=Math.max(a,b);i++)next.add(rows[i].id);
        p.select(next);return;
      }
    }
    anchor=id;
    if(!next.delete(id))next.add(id);
    p.select(next);
  }
  function selectAll(all:boolean){
    anchor=0;
    p.select(new Set(all?p.rows().map(c=>c.id):[]));
  }
  const targets=computed(()=>{
    const map=p.byId();
    if(one()){const c=map.get(one());return c?[c]:[];}
    if(!picking()||p.outside())return [];
    return [...p.selected()].map(id=>map.get(id)).filter((c):c is Card=>!!c);
  });
  function has(c:Card,key:Edit){
    return typeof key==="number"?!!p.members().get(c.id)?.has(key):key==="excluded"?p.excluded(c.id):c[key];
  }
  function apply(key:Edit,value:boolean,label:string){
    const ids=targets().filter(c=>has(c,key)!==value).map(c=>c.id);
    if(!ids.length)return;
    p.run(()=>{
      const local=key==="excluded";
      const token=local?0:p.command({op:"manage",ids,field:typeof key==="number"?"label":key,
        label:typeof key==="number"?key:null,value});
      if(local)p.setExcluded(ids,value);
      forget();if(one())dismiss();else cancel();
      undo.set({label:label+" · "+ids.length+t(" 张"," cards"),restore:()=>{
        if(local)p.setExcluded(ids,!value);
        else{p.command({op:"undoManagement",token});p.refresh();}
      }});
      timer.start();
      if(!local)p.refresh();
    });
  }
  function revert(){
    const action=undo();
    if(action){forget();p.run(action.restore);}
  }
  return {picking,panel,one,undo,timer,revert,reset,forget,dismiss,cancel,back,pick,selectAll,targets,has,apply,preview};
}
