import {createNoteContext} from "../reader/noteContext";
import {cardManagement,type CardStatus} from "./cardManagement";
import type {PreferencesStore} from "../settings/preferences";
import {createFind} from "../search/find";
import { listPosition,selectionScope } from "../selection";
import { computed,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import type {FormulaTarget} from "../reader/formulas";
import { read,reason } from "../native";
import { day,createLearning } from "./learning";
import {coverPrefix,isCover,displayMemo,markKind,passageBlock,samePassage,markAnchor,type MarkFilter} from "./Practice";
import {createPassageTools} from "./passageTools";
import { tr,local as t } from "../i18n";

export function filterExcerpts(marks:Mark[],cards:Map<number,Card>,text:string,kind:MarkFilter,source=""){
  const term=text.trim().toLowerCase();
  return marks.filter(m=>{
    const card=cards.get(m.card);
    return !!card&&(!source||source===card.name)&&(kind==="all"||kind===markKind(m))&&
      (!term||[card.name,card.title,m.quote,displayMemo(m.memo)].join(" ").toLowerCase().includes(term));
  });
}
export type Mark={id:number;card:number;quote:string;memo:string;anchor:string;start:number};
import {labelIndex,type Label} from "./labelTree";
type Index={marked?:number[];arrivals:[string,number][];labels:Label[];members:[number,number][];marks:Mark[];today:[number,number,number];total:[number,number]};
type Tab="cards"|"marks"|"labels"|"stats";
const empty:Index={arrivals:[],labels:[],members:[],marks:[],today:[0,0,0],total:[0,0]};

export function createStudy(db:Notebook,cards:()=>Card[],current:()=>Card|undefined,
    jump:(card:Card)=>void,refresh:()=>void,flash:(msg:string,failed?:boolean)=>void,dirty:()=>void=()=>{},prefs?:PreferencesStore,scopeName="",phone=false,excluded:(id:number)=>boolean=()=>false,
    setExcluded:(ids:number[],value:boolean)=>void=()=>{},openFormula?:(target:FormulaTarget)=>void,noteJump=jump,plain:(raw:string)=>string=raw=>raw,
    index?:()=>Map<number,Card>,favorites?:()=>Set<number>){
  const learning=createLearning(db);
  const fromSource=signal(false),fromShelf=signal(false),opened=signal(false),tab=signal<Tab>("cards"),error=signal(""),query=signal("");
  const scroll={cards:listPosition(),marks:listPosition(),labels:listPosition(),stats:listPosition()};
  const searches={cards:"",marks:"",labels:"",stats:""};
  const data=signal<Index>(empty), entries=signal<Mark[]>([]),picked=signal(new Set<number>()),filters=signal(new Set<number>());
  const marks=computed(()=>entries().filter(m=>!isCover(m)));
  const covers=computed(()=>entries().filter(isCover));
  const tagging=signal(0),options=signal<[number,string,number][]>([]);
  const previewAnswer=signal(false),justCovered=signal(0);
  const drawer=signal(false),revision=signal(0);
  const tools=createPassageTools();
  function viewFormula(target:FormulaTarget){
    dismissPassage();
    if(binding()&&target.mark){
      const m=target.mark;
      select(m.quote,m.start,m.anchor,m.card);
      return;
    }
    openFormula?.(target);
  }
  const binding=signal<Mark|null>(null);
  const focus=signal<Mark|null>(null),editing=signal<Mark|null>(null),selection=signal<Mark|null>(null);
  const byId=index?()=>{cards();return index();}:computed(()=>new Map(cards().map(c=>[c.id,c] as const)));
  const context=createNoteContext(db,cards,byId,noteJump,flash,dirty,plain);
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
    }).catch(e=>flash(reason(e),true));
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
  }).catch(e=>flash(reason(e),true)).finally(()=>{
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
  const allExcerpts=signal<Mark[]>([]),excerptKind=signal<MarkFilter>("all"),cardStatus=signal<CardStatus>("all"),cardSource=signal("");
  function change(command:object){
    const result=read<number>(db.studyChange(JSON.stringify(command)));dirty();return result;
  }
  function run(action:()=>void){
    error.set("");
    try {action();} catch(e){error.set(reason(e));}
  }
  function reload(){
    if(tab()==="cards"||tab()==="labels"){
      data.set(read<Index>(db.managementIndex(tab()==="cards")));
      allExcerpts.set([]);
      return;
    }
    loadMarks();
  }
  function loadMarks(){
    const all=read<Index>(db.excerptIndex());
    if(active)entries.set(all.marks.filter(m=>m.card===active));
    allExcerpts.set(all.marks);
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
    catch(e){since=0;flash(reason(e),true);}
  }
  function pause(){tick();since=0;}
  function resume(){if(foreground && active && !opened()&&!tagging())since=Date.now();}
  function windowFocus(value:boolean){foreground=value;if(!value)pause();else resume();}
  function leave(){
    bookMarks().clear();
    tools.dismiss();
    hideDrawer();binding.set(null);pause();active=0;selection.set(null);focus.set(null);entries.set([]);
  }
  function enter(card:number,resuming:boolean){
    leave();active=card;
    try{
      entries.set(read<Index>(db.studyIndex(day(),card)).marks);
      if(!resuming)change({op:"read",card,day:day(),seconds:0,opened:true});
    }catch(e){flash(reason(e),true);}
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
    const status=cardStatus(),source=cardSource();
    if(!source&&status==="all"&&!q&&!groups.length)return cards();
    return cards().filter(c=>(!source||(source.endsWith("/")?c.name.startsWith(source):c.name===source))&&(status==="all"||(status==="excluded"?excluded(c.id):c[status])) && (!q||(c.title+" "+c.trail+" "+c.name).toLowerCase().includes(q))
      && groups.every(ids=>ids.some(i=>map.get(c.id)?.has(i))));
  });
  const scope=selectionScope(()=>rows().map(c=>c.id),picked);
  const manage=cardManagement({rows,byId,selected:picked,select:ids=>picked.set(ids),outside:scope.outside,
    members:selectedLabels,excluded,setExcluded,command:change,summary:id=>read<string>(db.summary(id)),
    run:action=>{
      run(action);
      if(error()&&!opened()&&!manage.panel())flash(error(),true);
    },
    refresh:()=>{revision.set(revision()+1);refresh();if(opened())reload();else{allExcerpts.set([]);data.set(empty);}}});
  function clearCards(){
    scroll.cards.reset();query.set("");cardSource.set("");filters.set(new Set());cardStatus.set("all");
  }
  function organize(){
    const card=current();
    if(!card||opened())return;
    run(()=>{manage.dismiss();manage.one.set(card.id);manage.panel.set("card");});
  }
  const excerptSource=signal("");
  const results=computed(()=>filterExcerpts(allExcerpts(),byId(),query(),excerptKind(),excerptSource()));
  function resetQuery(text:string,notes:MarkFilter,source:string){
    if(text!==query()||notes!==excerptKind()||source!==excerptSource())scroll.marks.reset();
    query.set(text);excerptKind.set(notes);excerptSource.set(source);
  }
  const labelMode=signal<Label[1]>("tag"),folded=signal(new Set<number>()),fromLabel=signal(false);
  const labelPanel=signal<""|"menu"|"edit"|"remove"|"merge"|"parent">("");
  const tree=computed(()=>labelIndex(data()));
  const savedFolders=computed(()=>{
    revision();
    const kept=favorites?favorites():new Set(cards().filter(c=>c.favorite&&!c.dismissed).map(c=>c.id));
    let index=empty;
    try{index=read<Index>(db.studyIndex(day(),-1));}catch{ return {labels:[],count:kept.size,...labelIndex(empty)}; }
    return {labels:index.labels.filter(l=>l[1]==="folder"),count:kept.size,...labelIndex(index,kept)};
  });
  function selectLabel(key:number){
    show("cards");manage.cancel();clearCards();filters.set(new Set([key]));fromLabel.set(true);
  }
  function browseLabels(type:Label[1]){
    labelMode.set(type);scroll.labels.reset();open("labels");query.set("");
  }
  function mergeTags(target:number){
    run(()=>{
      change({op:"mergeTags",id:id(),target});revision.set(revision()+1);reload();
      const next=new Set(filters());if(next.delete(id()))next.add(target);
      filters.set(next);resetLabel();
    });
  }
  function resetLabel(label?:Label){
    id.set(label?.[0]??0);name.set(label?.[2]??"");kind.set(label?.[1]??"tag");color.set(label?.[3]??0);remove.set("");
  }
  function show(page:Tab){
    labelPanel.set("");manage.dismiss();manage.forget();searches[tab()]=query();
    query.set(searches[page]);tab.set(page);error.set("");editing.set(null);remove.set("");resetLabel();
    if(page==="stats")run(learning.load);
    else run(reload);
  }
  function open(page:Tab="cards",source="",returning=false){
    hideDrawer();pause();allExcerpts.set([]);data.set(empty);show(page);
    if(!returning){
      fromSource.set(false);fromLabel.set(false);manage.cancel();fromShelf.set(false);
      if(source||cardSource()){
        if(page==="cards")clearCards();
        cardSource.set(source);
      }
    }
    opened.set(true);
  }
  function resetSession(){
    fromSource.set(false);fromLabel.set(false);labelMode.set("tag");labelPanel.set("");folded.set(new Set());manage.reset();fromShelf.set(false);cardSource.set("");drafts.set(new Map());editing.set(null);picked.set(new Set());filters.set(new Set());
    cardStatus.set("all");excerptKind.set("all");excerptSource.set("");query.set("");
    for(const key of Object.keys(scroll) as Tab[]){scroll[key].reset();searches[key]="";}
    allExcerpts.set([]);data.set(empty);revision.set(revision()+1);
  }
  function close(){labelPanel.set("");manage.dismiss();manage.forget();opened.set(false);editing.set(null);allExcerpts.set([]);data.set(empty);resume();}
  function locate(card:number,mark?:Mark){
    const target=byId().get(card);
    if(!target)return;
    close();jump(target);focus.set(mark??null);
  }
  function toggle(set:typeof picked,i:number){
    const values=new Set(set());if(values.has(i))values.delete(i);else values.add(i);set.set(values);
  }
  function prepareShelf(){run(()=>data.set(read<Index>(db.studyIndex(day(),-1))));}
  function saveLabel(parent=""){
    run(()=>{
      const label=(parent?parent+"/":"")+name().trim();
      if(kind()==="folder"){
        const old=data().labels.find(l=>l[0]===id())?.[2];
        const valid=(v:string)=>v.length<=128&&v.split("/").length<=8&&v.split("/").every(n=>n&&n===n.trim());
        if(!valid(label)||old&&data().labels.some(l=>l[1]==="folder"&&l[2].startsWith(old+"/")&&!valid(label+l[2].slice(old.length))))
          throw new Error(t("收藏夹最多 8 层，完整名称不超过 128 字","Up to 8 levels and 128 characters per path"));
      }
      if(!label||label.length>128||data().labels.some(l=>l[0]!==id()&&l[1]===kind()&&l[2].toLowerCase()===label.toLowerCase()))
        throw new Error(tr("请使用不重复的名称，最长 128 字"));
      change({op:"label",id:id(),kind:kind(),name:label,color:color()});revision.set(revision()+1);reload();resetLabel();
    });
  }
  function erase(key:string,command:object,confirmed=false){
    if(!confirmed&&remove()!==key){remove.set(key);return;}
    run(()=>{change(command);
      if(key.startsWith("m"))drafts.set(new Map([...drafts()].filter(([,d])=>"m"+d.mark.id!==key)));
      persistDrafts();remove.set("");revision.set(revision()+1);reload();filters.set(new Set());resetLabel();});
  }
  function dismissPassage(){
    const v=tools.popup();
    if(!v)return;
    tools.dismiss();
    if(!v.hover)selection.set(null);
    v.clear?.();
  }
  function select(quote:string,start:number,anchor:string,card=active||current()?.id||0){
    if((!active&&!current())||opened())return;
    selection.set(quote.trim()?{id:0,card,quote,start,anchor,memo:""}:null);
  }
  function readMarks(card:number){return read<Index>(db.studyIndex(day(),card)).marks;}
  // A continuous reader can display several cards. Address the visible
  // passage directly, without moving the reading round or counting a visit.
  function sameDocument(card:number){
    if(!active)return !!card&&card===current()?.id;
    return card===active||!!byId().get(active)&&byId().get(card)?.name===byId().get(active)?.name;
  }
  // A page can contain many Markdown fragments or PDF cells. Share the
  // read between them and the hover actions, bounded to recent chapters.
  const bookMarks=computed(()=>{revision();return new Map<number,Mark[]>();});
  function passageMarks(card:number){
    if(!active&&current()?.id===card)return currentInfo().marks;
    if(card===active)return entries();
    if(!sameDocument(card))return [];
    const cache=bookMarks(),existing=cache.get(card);
    if(existing)return existing;
    try{
      const values=readMarks(card);
      if(cache.size>=32)cache.delete(cache.keys().next().value!);
      cache.set(card,values);
      return values;
    }catch{return [];}
  }
  const currentInfo=computed(()=>{
    revision();
    const card=current()?.id;
    if(!card)return empty;
    try{return read<Index>(db.studyIndex(day(),card));}catch{return empty;}
  });
  const visibleMarks=()=>active?entries():currentInfo().marks;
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
  function matching(m:Mark|null){
    if(m)return passageMarks(m.card).find(a=>markKind(a)==="highlight"&&samePassage(a,m));
  }
  function noteAt(m:Mark|null){
    if(m?.anchor)return passageMarks(m.card).find(a=>!!a.memo&&samePassage(a,m));
  }
  const match=computed(()=>matching(selection()));
  function covering(m:Mark|null){
    if(m)return passageMarks(m.card).find(a=>isCover(a)&&samePassage(a,m));
  }
  const coverLabel=()=>covering(selection())?t("取消遮挡","Remove cover"):t("遮住答案","Hide answer");
  function toggleCover(highlight?:Mark){
    const m=selection()??highlight;
    if(!m||!sameDocument(m.card)||!m.anchor||!m.quote.trim()){flash(tr("请先选择文字"),true);return;}
    if(m.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"),true);return;}
    const old=covering(m);
    if(old){removeCover(old);return;}
    run(()=>{
      change({op:"annotate",card:m.card,id:0,quote:m.quote,memo:"",anchor:coverPrefix+passageBlock(m),start:m.start});
      changed();flash(t("已设置遮挡","Answer hidden"));justCovered.set(m.card);
    });
    if(error())flash(error(),true);
  }
  function removeCover(m:Mark){
    if(!sameDocument(m.card)||!isCover(m))return;
    run(()=>{change({op:"remove",card:m.card,id:m.id});changed();flash(t("已取消遮挡","Cover removed"));});
    if(error())flash(error(),true);
  }
  function bind(m:Mark|null){
    selection.set(null);binding.set(m);hideDrawer();
  }
  function relink(m:Mark, to:Mark|null){
    if(!active||active!==m.card||!to||to.card!==m.card||!to.anchor||!to.quote.trim())return;
    run(()=>{
      change({op:"relink",id:m.id,card:active,previous:[m.anchor,m.start,m.quote],
        anchor:markAnchor(markKind(m),passageBlock(to)),quote:to.quote,start:to.start});
      changed();binding.set(null);focus.set({...to,id:m.id});
      flash(t("已重新关联原文","Passage linked"));
    });
    if(error())flash(error(),true);
  }
  function hideDrawer(){
    previewAnswer.set(false);drawer.set(false);editing.set(null);remove.set("");error.set("");
  }
  function newMemo(){
    const m=selection();
    if(!active&&!m)return;
    if(m && m.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"),true);return;}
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
    if(!opened()&&!sameDocument(m.card))return;
    const existing=m.memo||!m.anchor?m:opened()?allExcerpts().find(a=>a.memo&&samePassage(a,m)):noteAt(m);
    editing.set(existing??{...m,id:0,anchor:passageBlock(m)});
    if(!opened())drawer.set(true);
  }
  function changed(){
    tools.dismiss();
    revision.set(revision()+1);
    selection.set(null);editing.set(null);remove.set("");focus.set(null);
    if(opened())reload();
    else if(active)entries.set(readMarks(active));
  }
  function unhighlight(m:Mark){
    if(!sameDocument(m.card)||markKind(m)!=="highlight"||!m.id)return;
    run(()=>{change({op:"unhighlight",card:m.card,id:m.id});changed();flash(tr("已取消高亮"));});
    if(error())flash(error(),true);
  }
  function annotate(highlight=false){
    const mark=selection();
    if((!active&&!mark)||(mark&&!sameDocument(mark.card)))return;
    if(!highlight){const existing=noteAt(mark);if(existing)edit(existing);else newMemo();return;}
    if(!mark?.quote){flash(tr("请先选择文字"),true);return;}
    if(mark.quote.length>4096){flash(tr("请选择不超过 4096 字的内容"),true);return;}
    run(()=>{change({op:"annotate",...mark,id:0,memo:"",anchor:markAnchor("highlight",passageBlock(mark))});changed();});
    if(error())flash(error(),true);
  }
  function applyPassage(m:Mark,action:"highlight"|"cover"|"note"){
    if(!sameDocument(m.card)||binding()||opened()||editing())return;
    const prior=matching(m);
    dismissPassage();
    select(m.quote,m.start,passageBlock(m),m.card);
    if(action==="cover")toggleCover();
    else if(action==="note")annotate();
    else if(prior)unhighlight(prior);
    else annotate(true);
    selection.set(null);
  }
  function saveMark(memo:string){
    const m=editing();if(!m||!memo.trim())return;
    run(()=>{
      // A recovered draft may still point to a legacy highlight. Keep it intact.
      const existing=m.memo?m:!m.anchor?undefined:(opened()?allExcerpts():passageMarks(m.card)).find(a=>!!a.memo&&samePassage(a,m));
      change({op:"annotate",...m,id:existing?.id??0,anchor:existing?.anchor??markAnchor("memo",passageBlock(m)),memo:memo.trim()});
      writeDraft(m,m.memo);
      changed();
    });
  }

  function insights(kind:string,page:number){
    error.set("");
    try{return read<[number,string,number][]>(db.insights(kind,page));}
    catch(e){error.set(reason(e));return [];}
  }
  return {context,fromSource,labelMode,folded,fromLabel,labelPanel,tree,savedFolders,selectLabel,browseLabels,mergeTags,phone,tools,dismissPassage,applyPassage,matching,noteAt,covering,passageMarks,visibleMarks,excerptSource,resetQuery,binding,bind,relink,previewAnswer,justCovered,readMarks,cardMarks:()=>currentInfo().marks,covers,coverLabel,toggleCover,removeCover,loadMarks:()=>run(loadMarks),foreground:()=>foreground,find:createFind(),insights,prepareShelf,readingId:()=>current()?.id??0,scroll,scope,resetSession,pruneDrafts,hasDraft,newDrafts,draftText,writeDraft,discardDraft,count,tags,tagging,openTags,closeTags,options,tag,drawer,hideDrawer,showDrawer,newMemo,edit,match,unhighlight,open,opened,close,tab,show,error,data,marks,selection,select,annotate,editing,saveMark,focus,locate,
    query,filters,picked,toggle,rows,results,allExcerpts,excerptKind,cardStatus,byId,selectedLabels,id,name,kind,color,resetLabel,saveLabel,
    viewFormula,erase,remove,manage,organize,clearCards,cardSource,fromShelf,learning,tick,windowFocus,enter,leave,pause,resume};
}
export type Study=ReturnType<typeof createStudy>;
