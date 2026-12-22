import { computed,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read,reason } from "../native";
import { tr } from "../i18n";

export type Mark={id:number;card:number;quote:string;memo:string;anchor:string;start:number};
type Label=[number,"tag"|"folder",string,number];
type Index={labels:Label[];members:[number,number][];marks:Mark[];today:[number,number,number];total:[number,number]};
type Tab="cards"|"marks"|"labels"|"stats";
const empty:Index={labels:[],members:[],marks:[],today:[0,0,0],total:[0,0]};
function day(){
  const now=new Date();
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
}
export function createStudy(db:Notebook,cards:()=>Card[],current:()=>Card|undefined,
    jump:(card:Card)=>void,refresh:()=>void,flash:(msg:string)=>void){
  const opened=signal(false),tab=signal<Tab>("cards"),error=signal(""),query=signal("");
  const data=signal<Index>(empty), marks=signal<Mark[]>([]),picked=signal(new Set<number>()),filters=signal(new Set<number>());
  const focus=signal<Mark|null>(null),editing=signal<Mark|null>(null),selection=signal<Mark|null>(null);
  const id=signal(0),kind=signal<"tag"|"folder">("tag"),name=signal(""),color=signal(0),remove=signal("");
  const onlyNotes=signal(false),onlyFavorite=signal(false);
  const byId=computed(()=>new Map(cards().map(c=>[c.id,c] as const)));
  function change(command:object){
    return read<number>(db.studyChange(JSON.stringify(command)));
  }
  function run(action:()=>void){
    error.set("");
    try {action();} catch(e){error.set(reason(e));}
  }
  function reload(){
    data.set(read<Index>(db.studyIndex(day(),0)));
    if(active)marks.set(data().marks.filter(m=>m.card===active));
  }
  let active=0,since=0,foreground=true;
  function tick(){
    if(!active || !since)return;
    const now=Date.now(),seconds=Math.floor((now-since)/1000);
    if(seconds<1)return;
    since=now;
    if(seconds>60)return;
    try{change({op:"read",card:active,day:day(),seconds,opened:false});}
    catch(e){since=0;flash(reason(e));}
  }
  function pause(){tick();since=0;}
  function resume(){if(foreground && active && !opened())since=Date.now();}
  function windowFocus(value:boolean){foreground=value;if(!value)pause();else resume();}
  function leave(){
    pause();active=0;selection.set(null);focus.set(null);marks.set([]);
  }
  function enter(card:number,resuming:boolean){
    leave();active=card;
    try{
      marks.set(read<Index>(db.studyIndex(day(),card)).marks);
      if(!resuming)change({op:"read",card,day:day(),seconds:0,opened:true});
    }catch(e){flash(reason(e));}
    resume();
  }
  const selectedLabels=computed(()=>{
    const map=new Map<number,Set<number>>();
    for(const [card,label] of data().members){
      if(!map.has(card))map.set(card,new Set());
      map.get(card)!.add(label);
    }
    return map;
  });
  const rows=computed(()=>{
    const q=query().trim().toLowerCase();
    const groups=data().labels.filter(l=>filters().has(l[0])).map(l=>
      l[1]==="tag"?[l[0]]:data().labels.filter(t=>t[1]==="folder"&&(t[0]===l[0]||t[2].startsWith(l[2]+"/"))).map(t=>t[0]));
    const map=selectedLabels();
    return cards().filter(c=>(!onlyFavorite()||c.favorite) && (!q||(c.title+" "+c.trail+" "+c.name).toLowerCase().includes(q))
      && groups.every(ids=>ids.some(i=>map.get(c.id)?.has(i))));
  });
  const results=computed(()=>{
    const q=query().trim().toLowerCase(),map=byId();
    return data().marks.filter(m=>(!onlyNotes()||m.memo) && (!q || [m.memo,m.quote,map.get(m.card)?.title,map.get(m.card)?.name].join(" ").toLowerCase().includes(q)));
  });
  function resetLabel(label?:Label){
    id.set(label?.[0]??0);name.set(label?.[2]??"");kind.set(label?.[1]??"tag");color.set(label?.[3]??0);remove.set("");
  }
  function show(page:Tab){
    query.set("");tab.set(page);error.set("");editing.set(null);remove.set("");resetLabel();
  }
  function open(page:Tab="cards",preselect=false,source=""){
    pause();show(page);filters.set(new Set());onlyFavorite.set(false);onlyNotes.set(false);
    picked.set(new Set(preselect && current()?[current()!.id]:[]));
    query.set(source);data.set(empty);opened.set(true);run(reload);
  }
  function close(){opened.set(false);editing.set(null);data.set(empty);resume();}
  function locate(card:number,mark?:Mark){
    const target=byId().get(card);
    if(!target)return;
    close();jump(target);focus.set(mark??null);
  }
  function toggle(set:typeof picked,i:number){
    const values=new Set(set());if(values.has(i))values.delete(i);else values.add(i);set.set(values);
  }
  function apply(command:object){
    run(()=>{
      change(command);
      refresh();reload();picked.set(new Set());
      flash(tr("已更新"));
    });
  }
  function flag(field:string,value:boolean){apply({op:"flag",ids:[...picked()],field,value});}
  function assign(label:number,add:boolean){apply({op:"assign",ids:[...picked()],label,add});}
  function saveLabel(){
    run(()=>{
      const label=name().trim();
      if(!label||label.length>128||data().labels.some(l=>l[0]!==id()&&l[1]===kind()&&l[2].toLowerCase()===label.toLowerCase()))
        throw new Error(tr("请使用不重复的名称，最长 128 字"));
      change({op:"label",id:id(),kind:kind(),name:label,color:color()});reload();resetLabel();
    });
  }
  function erase(key:string,command:object){
    if(remove()!==key){remove.set(key);return;}
    run(()=>{change(command);remove.set("");reload();filters.set(new Set());resetLabel();});
  }
  function select(quote:string,start:number,anchor:string){
    if(!active || opened())return;
    selection.set(quote.trim()?{id:0,card:active,quote,start,anchor,memo:""}:null);
  }
  function annotate(highlight=false){
    if(!active)return;
    const mark=selection()??{id:0,card:active,quote:"",memo:"",start:0,anchor:""};
    if(mark.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"));return;}
    if(highlight && mark.quote){
      try{
        const newId=change({op:"annotate",...mark});
        marks.set([{...mark,id:newId},...marks()]);selection.set(null);
        flash(tr("已高亮"));
      }catch(e){flash(reason(e));}
    }else{open("marks");editing.set(mark);}
  }
  function saveMark(memo:string){
    const m=editing();if(!m)return;
    run(()=>{
      change({op:"annotate",...m,memo:memo.trim()});
      selection.set(null);editing.set(null);reload();
    });
  }
  function rate(rating:number){
    if(!current())return;
    try{change({op:"rate",card:current()!.id,rating});refresh();flash(tr("已记录反馈"));}
    catch(e){flash(reason(e));}
  }
  return {open,opened,close,tab,show,error,data,marks,selection,select,annotate,editing,saveMark,focus,locate,
    query,filters,picked,toggle,rows,results,onlyNotes,onlyFavorite,byId,selectedLabels,id,name,kind,color,resetLabel,saveLabel,
    erase,remove,assign,flag,rate,tick,windowFocus,enter,leave,pause,resume};
}
export type Study=ReturnType<typeof createStudy>;
