import type {PreferencesStore} from "../settings/preferences";
import {createFind} from "../search/find";
import { listPosition,selectionScope } from "../selection";
import { computed,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read,reason } from "../native";
import { day,createLearning } from "./learning";
import {coverPrefix,isCover,displayMemo} from "./Practice";
import { tr,local as t } from "../i18n";

export function filterExcerpts(marks:Mark[],cards:Map<number,Card>,text:string,written:boolean,source=""){
  const term=text.trim().toLowerCase();
  return marks.filter(m=>{
    const card=cards.get(m.card);
    return !!card&&(!source||source===card.name)&&(!written||!!m.memo.trim())&&
      (!term||[card.name,card.title,m.quote,displayMemo(m.memo)].join(" ").toLowerCase().includes(term));
  });
}
export type Mark={id:number;card:number;quote:string;memo:string;anchor:string;start:number};
type Label=[number,"tag"|"folder",string,number];
type Index={arrivals:[string,number][];labels:Label[];members:[number,number][];marks:Mark[];today:[number,number,number];total:[number,number]};
type Tab="cards"|"marks"|"labels"|"stats";
const empty:Index={arrivals:[],labels:[],members:[],marks:[],today:[0,0,0],total:[0,0]};

export function createStudy(db:Notebook,cards:()=>Card[],current:()=>Card|undefined,
    jump:(card:Card)=>void,refresh:()=>void,flash:(msg:string)=>void,dirty:()=>void=()=>{},prefs?:PreferencesStore,scopeName="",phone=false){
  const learning=createLearning(db);
  const opened=signal(false),tab=signal<Tab>("cards"),error=signal(""),query=signal("");
  const scroll={cards:listPosition(),marks:listPosition(),labels:listPosition(),stats:listPosition()};
  const searches={cards:"",marks:"",labels:"",stats:""};
  const data=signal<Index>(empty), entries=signal<Mark[]>([]),picked=signal(new Set<number>()),filters=signal(new Set<number>());
  const marks=computed(()=>entries().filter(m=>!isCover(m)));
  const covers=computed(()=>entries().filter(isCover));
  const tagging=signal(0),options=signal<[number,string,number][]>([]);
  const previewAnswer=signal(false),justCovered=signal(0);
  const drawer=signal(false),revision=signal(0);
  const binding=signal<Mark|null>(null);
  const focus=signal<Mark|null>(null),editing=signal<Mark|null>(null),selection=signal<Mark|null>(null);
  const byId=computed(()=>new Map(cards().map(c=>[c.id,c] as const)));
  // Drafts never change the persisted annotation until Save succeeds. The same
  // excerpt can occur more than once, so a new draft also needs its anchor.
  const drafts=signal(new Map<string,{mark:Mark;text:string}>());
  const draftKey=(m:Mark)=>m.id?m.card+":"+m.id:JSON.stringify([m.card,m.anchor,m.start,m.quote]);
  const draftText=(m:Mark)=>drafts().get(draftKey(m))?.text??m.memo;
  const hasDraft=(m:Mark)=>drafts().has(draftKey(m));
  const newDrafts=computed(()=>[...drafts().values()].filter(d=>!d.mark.id&&byId().has(d.mark.card)));
  // Drafts live only on this device. Validate the source before offering a recovered draft.
  const draftStore="feedlearn.memo-drafts.v1:"+scopeName;
  let pendingWrites=Promise.resolve(),hydrated=false;
  const changedDrafts=new Set<string>();
  function persistDrafts(){
    if(!prefs||!hydrated)return;
    const state=drafts();
    pendingWrites=pendingWrites.then(async()=>{
      if(state!==drafts())return;
      const rows=[...state.values()].flatMap(({mark,text})=>{
        const c=byId().get(mark.card);
        return c?[[c.name,c.title,mark,text]]:[];
      });
      if(rows.length)await prefs.setItem(draftStore,JSON.stringify(rows));
      else await prefs.removeItem(draftStore);
    }).catch(e=>flash(reason(e)));
  }
  if(prefs)void prefs.getItem(draftStore).then(raw=>{
    const entries=JSON.parse(raw||"[]");
    if(!Array.isArray(entries))return;
    const next=new Map(drafts());
    for(const item of entries){
      if(!Array.isArray(item)||item.length!==4)continue;
      const [name,title,m,text]=item;
      const c=byId().get(m?.card);
      if(!c||c.name!==name||c.title!==title||!Number.isSafeInteger(m.id)||!Number.isSafeInteger(m.start)||
          ![m.quote,m.memo,m.anchor,text].every(v=>typeof v==="string"))continue;
      const key=draftKey(m);
      if(!changedDrafts.has(key))next.set(key,{mark:m,text});
    }
    drafts.set(next);
  }).catch(e=>flash(reason(e))).finally(()=>{
    hydrated=true;if(changedDrafts.size)persistDrafts();changedDrafts.clear();
  });
  function writeDraft(m:Mark,text:string){
    const next=new Map(drafts()),key=draftKey(m);
    if(text===m.memo)next.delete(key);
    else next.set(key,{mark:m,text});
    if(!hydrated)changedDrafts.add(key);
    drafts.set(next);persistDrafts();
  }
  function discardDraft(m:Mark){writeDraft(m,m.memo);editing.set(null);}
  function pruneDrafts(){
    drafts.set(new Map([...drafts()].filter(([,d])=>byId().has(d.mark.card))));persistDrafts();
  }
  const id=signal(0),kind=signal<"tag"|"folder">("tag"),name=signal(""),color=signal(0),remove=signal("");
  const onlyNotes=signal(false),onlyFavorite=signal(false);
  function change(command:object){
    const result=read<number>(db.studyChange(JSON.stringify(command)));dirty();return result;
  }
  function run(action:()=>void){
    error.set("");
    try {action();} catch(e){error.set(reason(e));}
  }
  function reload(){
    const all=read<Index>(db.studyIndex(day(),0));
    if(active)entries.set(all.marks.filter(m=>m.card===active));
    data.set({...all,marks:all.marks.filter(m=>!isCover(m))});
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
  function resume(){if(foreground && active && !opened()&&!tagging())since=Date.now();}
  function windowFocus(value:boolean){foreground=value;if(!value)pause();else resume();}
  function leave(){
    hideDrawer();binding.set(null);pause();active=0;selection.set(null);focus.set(null);entries.set([]);
  }
  function enter(card:number,resuming:boolean){
    leave();active=card;
    try{
      entries.set(read<Index>(db.studyIndex(day(),card)).marks);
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
  const scope=selectionScope(()=>rows().map(c=>c.id),picked);
  const excerptSource=signal("");
  const results=computed(()=>filterExcerpts(data().marks,byId(),query(),onlyNotes(),excerptSource()));
  function resetQuery(text:string,notes:boolean,source:string){
    if(text!==query()||notes!==onlyNotes()||source!==excerptSource())scroll.marks.reset();
    query.set(text);onlyNotes.set(notes);excerptSource.set(source);
  }
  function resetLabel(label?:Label){
    id.set(label?.[0]??0);name.set(label?.[2]??"");kind.set(label?.[1]??"tag");color.set(label?.[3]??0);remove.set("");
  }
  function show(page:Tab){
    searches[tab()]=query();
    query.set(searches[page]);tab.set(page);error.set("");editing.set(null);remove.set("");resetLabel();
    if(page==="stats")run(learning.load);
    else if(data()===empty)run(reload);
  }
  function open(page:Tab="cards",preselect=false,source=""){
    hideDrawer();pause();data.set(empty);show(page);
    if(preselect||source){
      query.set(source);filters.set(new Set());onlyFavorite.set(false);scroll.cards.reset();
    }
    picked.set(new Set(preselect && current()?[current()!.id]:[]));
    opened.set(true);
  }
  function resetSession(){
    drafts.set(new Map());editing.set(null);picked.set(new Set());filters.set(new Set());
    onlyFavorite.set(false);onlyNotes.set(false);excerptSource.set("");query.set("");
    for(const key of Object.keys(scroll) as Tab[]){scroll[key].reset();searches[key]="";}
    data.set(empty);revision.set(revision()+1);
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
    if(!picked().size||scope.outside())return;
    run(()=>{
      change(command);revision.set(revision()+1);
      refresh();reload();picked.set(new Set());
      flash(tr("已更新"));
    });
  }
  function prepareShelf(){run(()=>data.set(read<Index>(db.studyIndex(day(),-1))));}
  function flagShelf(ids:number[],field:"favorite"|"later",value:boolean){
    if(!ids.length)return;
    run(()=>{
      change({op:"flag",ids,field,value});
      revision.set(revision()+1);
      refresh();prepareShelf();flash(tr("已更新"));
    });
  }
  function flag(field:string,value:boolean){apply({op:"flag",ids:[...picked()],field,value});}
  function assign(label:number,add:boolean){apply({op:"assign",ids:[...picked()],label,add});}
  function saveLabel(){
    run(()=>{
      const label=name().trim();
      if(!label||label.length>128||data().labels.some(l=>l[0]!==id()&&l[1]===kind()&&l[2].toLowerCase()===label.toLowerCase()))
        throw new Error(tr("请使用不重复的名称，最长 128 字"));
      change({op:"label",id:id(),kind:kind(),name:label,color:color()});revision.set(revision()+1);reload();resetLabel();
    });
  }
  function erase(key:string,command:object){
    if(remove()!==key){remove.set(key);return;}
    run(()=>{change(command);
      if(key.startsWith("m"))drafts.set(new Map([...drafts()].filter(([,d])=>"m"+d.mark.id!==key)));
      persistDrafts();remove.set("");revision.set(revision()+1);reload();filters.set(new Set());resetLabel();});
  }
  function select(quote:string,start:number,anchor:string){
    if(!active || opened())return;
    selection.set(quote.trim()?{id:0,card:active,quote,start,anchor,memo:""}:null);
  }
  function readMarks(card:number){return read<Index>(db.studyIndex(day(),card)).marks;}
  const currentInfo=computed(()=>{
    revision();
    const card=current()?.id;
    if(!card)return empty;
    try{return read<Index>(db.studyIndex(day(),card));}catch{return empty;}
  });
  const count=()=>currentInfo().marks.filter(m=>!isCover(m)).length;
  const tags=()=>currentInfo().labels;
  function openTags(){
    const card=current()?.id;
    if(!card||opened())return;
    pause();resetLabel();tagging.set(card);
    options.set([]);
    run(()=>options.set(read(db.cardTags())));
  }
  function closeTags(){
    tagging.set(0);options.set([]);error.set("");resetLabel();resume();
  }
  function tag(label?:number){
    if(!tagging() || current()?.id!==tagging())return;
    run(()=>{
      const card=tagging();
      if(label){
        change({op:"assign",ids:[card],label,add:!tags().some(t=>t[0]===label)});
      }else{
        const value=name().trim();
        if(!value||value.length>128||options().some(t=>t[1].toLowerCase()===value.toLowerCase()))
          throw new Error(tr("请使用不重复的名称，最长 128 字"));
        const created=change({op:"createTag",card,name:value,color:color()});
        options.set([[created,value,color()],...options()]);
        resetLabel();
      }
      revision.set(revision()+1);
    });
  }
  const match=computed(()=>{
    const m=selection();
    if(m)return marks().find(a=>a.anchor===m.anchor && a.start===m.start && a.quote===m.quote);
  });
  function covering(m:Mark|null){
    if(m)return covers().find(a=>a.anchor===coverPrefix+m.anchor&&a.start===m.start&&a.quote===m.quote);
  }
  const coverLabel=()=>covering(selection())?t("取消遮挡","Remove cover"):t("遮住答案","Hide answer");
  function toggleCover(highlight?:Mark){
    const m=selection()??highlight;
    if(!active||!m||active!==m.card||!m.anchor||!m.quote.trim()){flash(tr("请先选择文字"));return;}
    if(m.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"));return;}
    const old=covering(m);
    if(old){removeCover(old);return;}
    run(()=>{
      change({op:"annotate",card:active,id:0,quote:m.quote,memo:"",anchor:coverPrefix+m.anchor,start:m.start});
      changed();flash(t("已设置遮挡","Answer hidden"));justCovered.set(active);
    });
    if(error())flash(error());
  }
  function removeCover(m:Mark){
    if(!active||active!==m.card||!isCover(m))return;
    run(()=>{change({op:"remove",card:m.card,id:m.id});changed();flash(t("已取消遮挡","Cover removed"));});
    if(error())flash(error());
  }
  function bind(m:Mark|null){
    selection.set(null);binding.set(m);hideDrawer();
  }
  function relink(m:Mark, to:Mark|null){
    if(!active||active!==m.card||!to||to.card!==m.card||!to.anchor||!to.quote.trim())return;
    run(()=>{
      change({op:"relink",id:m.id,card:active,previous:[m.anchor,m.start,m.quote],
        anchor:(isCover(m)?coverPrefix:"")+to.anchor,quote:to.quote,start:to.start});
      changed();binding.set(null);focus.set({...to,id:m.id});
      flash(t("已重新关联原文","Passage linked"));
    });
    if(error())flash(error());
  }
  function hideDrawer(){
    previewAnswer.set(false);drawer.set(false);editing.set(null);remove.set("");error.set("");
  }
  function newMemo(){
    if(!active)return;
    const m=selection();
    if(m && m.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"));return;}
    editing.set(m??{id:0,card:active,quote:"",memo:"",start:0,anchor:""});
    drawer.set(true);
  }
  function showDrawer(){
    if(!active)return;
    drawer.set(true);
    if(!entries().length){
      const draft=newDrafts().find(d=>d.mark.card===active);
      if(draft)editing.set(draft.mark);else newMemo();
    }
  }
  function edit(m:Mark){
    if(m.card!==active)return;
    editing.set(m);drawer.set(true);
  }
  function changed(){
    revision.set(revision()+1);
    selection.set(null);editing.set(null);remove.set("");focus.set(null);
    if(opened())reload();
    else if(active)entries.set(readMarks(active));
  }
  function unhighlight(m:Mark){
    if(!active||active!==m.card||!m.anchor)return;
    run(()=>{change({op:"unhighlight",card:m.card,id:m.id});changed();flash(tr("已取消高亮"));});
    if(error())flash(error());
  }
  function annotate(highlight=false){
    const mark=selection();
    if(!active)return;
    if(!highlight){if(match())edit(match()!);else newMemo();return;}
    if(!mark?.quote){flash(tr("请先选择文字"));return;}
    if(mark.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"));return;}
    run(()=>{change({op:"annotate",...mark});changed();flash(tr("已高亮"));});
    if(error())flash(error());
  }
  function saveMark(memo:string){
    const m=editing();if(!m)return;
    run(()=>{
      change({op:"annotate",...m,memo:memo.trim()});
      writeDraft(m,m.memo);
      changed();
    });
  }

  function insights(kind:string,page:number){
    error.set("");
    try{return read<[number,string,number][]>(db.insights(kind,page));}
    catch(e){error.set(reason(e));return [];}
  }
  return {phone,excerptSource,resetQuery,binding,bind,relink,previewAnswer,justCovered,readMarks,cardMarks:()=>currentInfo().marks,covers,coverLabel,toggleCover,removeCover,loadMarks:()=>run(reload),foreground:()=>foreground,find:createFind(),insights,prepareShelf,flagShelf,readingId:()=>current()?.id??0,scroll,scope,resetSession,pruneDrafts,hasDraft,newDrafts,draftText,writeDraft,discardDraft,count,tags,tagging,openTags,closeTags,options,tag,drawer,hideDrawer,showDrawer,newMemo,edit,match,unhighlight,open,opened,close,tab,show,error,data,marks,selection,select,annotate,editing,saveMark,focus,locate,
    query,filters,picked,toggle,rows,results,onlyNotes,onlyFavorite,byId,selectedLabels,id,name,kind,color,resetLabel,saveLabel,
    erase,remove,assign,flag,learning,tick,windowFocus,enter,leave,pause,resume};
}
export type Study=ReturnType<typeof createStudy>;
