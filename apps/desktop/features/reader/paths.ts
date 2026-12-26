import {listPosition} from "../selection";
import {computed,signal} from "nsh";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {reason} from "../native";

export type RangeRule={name:string;files:string[];folders:string[]};
type Screen="ranges"|"save"|"collect"|"marks"|"history"|"";
type Layout={load:()=>string|null;save:(value:string)=>void};

function parse(raw:string|null){
  const data=JSON.parse(raw??'{"paths":[],"items":[]}');
  if(!Array.isArray(data?.paths)||!Array.isArray(data.items))throw Error(t("无法读取书架","Invalid bookshelf"));
  const ranges:RangeRule[]=Array.isArray(data.ranges)?data.ranges.filter((v:RangeRule)=>
    typeof v?.name==="string"&&[v.files,v.folders].every(a=>Array.isArray(a)&&a.every(s=>typeof s==="string"&&s.length>0))):[];
  return {...data,ranges} as {paths:string[];items:[string,string][];ranges:RangeRule[]};
}
export function matchingCards(rule:RangeRule,cards:Card[]){
  const files=new Set(rule.files);
  return cards.filter(c=>!c.dismissed&&(files.has(c.name)||rule.folders.some(p=>c.name.startsWith(p))));
}
export function browsingState(){
  return {
    historyDays:signal(false),limit:signal(8),page:signal(0),expanded:signal(""),at:signal(0),
    shuffle:signal(false),recentOnly:signal(false),filter:signal(""),listView:signal(false),
    written:signal(false),source:signal(""),order:signal<number[]>([]),datePage:signal(0),
    scroll:listPosition(),passage:listPosition(),dates:listPosition()
  };
}
export function paths(layout:Layout,cards:()=>Card[],updates:()=>[number,boolean][],flash:(s:string)=>void){
  const screen=signal<Screen>(""),error=signal(""),text=signal(""),recent=signal(false),context=signal(0);
  const rules=signal<RangeRule[]>([]),deleting=signal(""),pending=signal<RangeRule>({name:"",files:[],folders:[]});
  const current=computed(()=>{
    const map=new Map(cards().map(c=>[c.id,c]));
    let added=0;
    const list:Card[]=[];
    for(const [id,fresh] of updates()){
      const card=map.get(id);
      if(!card||card.dismissed)continue;
      if(fresh)added++;
      list.push(card);
    }
    return {list,added,edited:list.length-added};
  });
  const collected=computed(()=>cards().filter(c=>c.name.startsWith("Clips/")&&!c.dismissed));
  let state=browsingState();
  function open(view:Screen,saved?:ReturnType<typeof browsingState>){
    if(view==="history"||view==="marks")state=saved??browsingState();
    error.set("");deleting.set("");screen.set(view);
    if(view==="save"||view==="ranges"){
      try{rules.set(parse(layout.load()).ranges);}catch(e){rules.set([]);error.set(reason(e));}
    }
  }
  function change(rule:RangeRule,remove=false){
    try{
      const data=parse(layout.load());
      const keep=data.ranges.filter(v=>v.name!==rule.name);
      if(!remove&&keep.length!==data.ranges.length)throw Error(t("已有同名范围，请换一个名字","This name is in use"));
      const ranges=remove?keep:[...keep,rule];
      layout.save(JSON.stringify({...data,ranges}));
      rules.set(ranges);deleting.set("");error.set("");
      if(!remove){open("");flash(t("已存入常用范围","Reading range saved"));}
    }catch(e){error.set(reason(e));}
  }
  function start(files:string[],folders:string[]){
    if(!files.length&&!folders.length)return;
    pending.set({name:"",files:[...new Set(files)],folders});
    text.set("");open("save");
  }
  function save(){
    const name=text().trim();
    if(!name||name.length>48){error.set(t("输入 1 至 48 个字符的名称","Enter a name of up to 48 characters"));return;}
    change({...pending(),name});
  }
  function mergeFolders(value:string){
    const {paths,items}=parse(value);
    layout.save(JSON.stringify({...parse(layout.load()),paths,items}));
  }
  return {state:()=>state,screen,error,text,recent,context,current,collected,rules,deleting,pending,open,start,save,change,mergeFolders};
}
