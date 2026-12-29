import type {MarkFilter} from "../study/Practice";
import {listPosition} from "../selection";
import {computed,signal} from "nsh";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {reason} from "../native";

export type RangeRule={name:string;files:string[];folders:string[]};
type Screen="collect"|"marks"|"history"|"";
type Layout={load:()=>string|null;save:(value:string)=>void};

// Old shelves grouped each file under one path. Materialize the old parent
// views as independent sets, without rewriting anything until an explicit save.
function decodeCollections(raw:string|null){
  const data=JSON.parse(raw??'{"paths":[],"items":[]}');
  const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==="string"&&!!x);
  if(!strings(data?.paths)||!Array.isArray(data.items)||!data.items.every((v:unknown)=>strings(v)&&v.length===2)||
    data.ranges!==undefined&&(!Array.isArray(data.ranges)||!data.ranges.every((v:RangeRule)=>v&&typeof v.name==="string"&&v.name&&strings(v.files)&&strings(v.folders))))
    throw Error(t("无法读取书架，请先检查备份","Invalid bookshelf. Check your backup."));
  const taken=new Set<string>();
  function unique(name:string){
    let label=name,i=2;
    while(taken.has(label)){label=name+" ("+i+")";i++;}
    taken.add(label);return label;
  }
  const ranges:RangeRule[]=(data.ranges??[]).map((r:RangeRule)=>({...r,name:unique(r.name)}));
  const groups=new Map<string,Set<string>>();
  for(const path of data.paths)groups.set(path,new Set());
  for(const [file,path] of data.items){
    let prefix="";
    for(const piece of path.split("/")){
      prefix=prefix?prefix+"/"+piece:piece;
      if(!groups.has(prefix))groups.set(prefix,new Set());
      groups.get(prefix)!.add(file);
    }
  }
  for(const [name,files] of groups)ranges.push({name:unique(name),files:[...files],folders:[]});
  return {...data,paths:[],items:[],ranges} as {paths:string[];items:[string,string][];ranges:RangeRule[]};
}
export function matchingSources<T extends {name:string;dismissed?:boolean}>(rule:RangeRule,items:T[]){
  const files=new Set(rule.files);
  return items.filter(c=>!c.dismissed&&(files.has(c.name)||rule.folders.some(p=>c.name.startsWith(p))));
}
function browsingState(){
  return {
    historyDays:signal(false),limit:signal(8),page:signal(0),expanded:signal(""),at:signal(0),
    shuffle:signal(false),recentOnly:signal(false),filter:signal(""),listView:signal(false),
    excerptKind:signal<MarkFilter>("all"),source:signal(""),order:signal<number[]>([]),datePage:signal(0),
    scroll:listPosition(),passage:listPosition(),dates:listPosition()
  };
}
export function paths(layout:Layout,cards:()=>Card[],updates:()=>[number,boolean][],flash:(s:string)=>void,legacy?:()=>Promise<string|null>,lookup?:()=>Map<number,Card>){
  const screen=signal<Screen>(""),error=signal(""),text=signal(""),recent=signal(false),context=signal(0);
  const rules=signal<RangeRule[]>([]);
  const current=computed(()=>{
    const map=lookup?lookup():new Map(cards().map(c=>[c.id,c]));
    let added=0;
    const list:Card[]=[];
    // This computation runs during startup, including before a library is chosen.
    // No import can match an empty shelf. Recompute when the first cards arrive.
    if(!map.size)return {list,added,edited:0};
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
    error.set("");screen.set(view);
  }
  let loaded:string|null=null,prior:string|null=null;
  const ready=signal(!legacy);
  let loading=false;
  function refresh(){
    if(!ready()&&legacy){
      if(!loading){
        loading=true;
        void legacy().then(value=>{prior=value;ready.set(true);refresh();}).catch(e=>{loading=false;error.set(reason(e));});
      }
      return;
    }
    try{
      loaded=layout.load()??prior;
      rules.set(decodeCollections(loaded).ranges);
      error.set("");
    }catch(e){rules.set([]);error.set(reason(e));}
  }
  function change(rule:RangeRule,remove=false,oldName=remove?rule.name:""){
    if(!ready())return false;
    try{
      const raw=layout.load()??prior;
      if(raw!==loaded){refresh();throw Error(t("组合已更新，请重新选择","Collections changed. Select again."));}
      const data=decodeCollections(raw);
      const at=data.ranges.findIndex(v=>v.name===oldName);
      if(oldName&&at<0)throw Error(t("组合不存在","Collection unavailable"));
      if(!remove&&data.ranges.some((v,i)=>i!==at&&v.name===rule.name))throw Error(t("已有同名组合，请换个名字","Name already used"));
      if(remove)data.ranges.splice(at,1);
      else if(at<0)data.ranges.push(rule);
      else data.ranges[at]=rule;
      const updated=JSON.stringify(data);
      layout.save(updated);
      loaded=updated;
      rules.set(data.ranges);error.set("");
      if(!remove)flash(t("已保存组合","Collection saved"));
      return true;
    }catch(e){error.set(reason(e));return false;}
  }
  return {state:()=>state,screen,error,text,recent,context,current,collected,rules,open,refresh,ready,change};
}
