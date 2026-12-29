import {archiveBrowser} from "./features/notes/archiveBrowser";
import {sourceView,type SourceView,type SourceText} from "./features/reader/sourceView";
import {actionTimer} from "./features/presentation";
import {bookMedia} from "./features/reader/bookMedia";
import {adjacentNote,thinExcerpt,leadFrom,needsLead,previewText,quickPasses,recentWindow,activeDelays,type Hint} from "./features/reader/rounds";
import {activity as createActivity} from "./features/reader/activity";
import {local as t} from "./features/i18n";
import {orderedCards,makeRound,restoreRound,parseRound} from "./features/reader/rounds";
import { buildSession,cacheSummary,queue,readerIndex } from "./features/reader/queue";
import { readerResources } from "./features/reader/resources";
import type { ReviewScope } from "./features/study/learning";
import { createSelection,listPosition } from "./features/selection";
import {incomingFile,sharedName,unsupported} from "./features/import/incoming";
import { tr, nativeMessage } from "./features/i18n";
import { createAppearance } from "./features/settings/appearance";
import { imageImport } from "./features/import/images";
import { createPictures, richMarkdown } from "./features/reader/pictures";
import type { HorizontalEdges } from "./features/reader/HorizontalBlock";
import { TextView } from "nsh/base";
import {linkTargets} from "./features/reader/noteContext";
import { webTarget,noteDocument } from "./features/reader/NoteText";
import { pdfReadingTitle, pdfSection, pdfPages, pdfCardAt } from "./features/reader/pdfFlow";
import {passages,relocate} from "./features/reader/passages";
import { canCheckTextLink, createOriginal } from "./features/reader/original";
import { createPosition, fingerprint } from "./features/reader/position";
import { createStudy } from "./features/study/study";
import { readingControls } from "./features/reader/controls";
import { createPdf, pdfLimit, type PdfReport } from "./features/import/pdf";
import { createTask } from "./features/task";
import { createNotes } from "./features/notes/notes";
import { createSearch } from "./features/search/search";
import { createLog } from "./features/backup/log";
import { createTransfer } from "./features/backup/transfer";
import { createStorage } from "./features/backup/storage";
import {createWatch,safeUpdates} from "./features/notes/watch";
import {shelfState} from "./features/notes/shelfState";
import { readShelf, type Shelf } from "./features/reader/shelf";
import {related,type Candidates} from "./features/reader/suggestions";
import {prompts as buildPrompts,selectionBlocks} from "./features/study/Answers";
import {paths as createPaths} from "./features/reader/paths";
import { read, reason } from "./features/native";
import { Clipboard,batch, computed, signal, Picker, openUrl } from "nsh";
import { preferences } from "./features/settings/preferences";
import process from "process";
import { Notebook } from "feedlearn-native";
import { showMenu,type MenuAction } from "./features/ActionMenu";

import type { Card, ReviewCounts } from "../shared/library";
export type { Card } from "../shared/library";

export type ReviewItem = {
  length?:number;
  index: number;
  title: string;
  trail: string;
  change: "added" | "modified" | "unchanged" | "restored" | "conflict";
  oldId: number | null;
  moved: boolean;
  resolved: boolean;
  inheritId: number | null;
  group: number | null;
};
type Candidate = {
  id: number;
  title: string;
  trail: string;
  favorite: boolean;
  mastered: boolean;
  dismissed: boolean;
  lastRead: number | null;
  archived: boolean;
};
export type Review = {
  titles: string[];
  revision: number;
  counts: ReviewCounts;
  items: ReviewItem[];
  pendingArchives: (Candidate & { tentative: boolean })[];
  groups: { reason: string; candidates: Candidate[] }[];
};
type OldCardView = Candidate & { body: string };
type ReviewDetail = {
  new: { title: string; trail: string; body: string };
  old: OldCardView | null;
};
type FolderRules={pages:string;length:number;sentences:boolean};
type FolderEntry = {
  empty?:number[];failed?:number[];
  rules?:FolderRules;pages?:number;samples?:string[];
  images: boolean; saving: boolean;
  relative: string;
  change: "added" | "changed" | "moved" | "unchanged" | "skipped" | "missing";
  reason: string;
  legacy: boolean;
  counts: ReviewCounts;
};
type FolderScan = { repairing?: string; root: string; items: FolderEntry[] };
type Draft = { pdf?: PdfReport; name: string; text: string; revision: number; titles: string[] };
type FeedRules = { title: string; summary: string; content: string; length: number };
type Subscription = {
  rules: FeedRules | null;
  id: number; name: string; title: string; host: string; checked: number | null;
  enabled: boolean; error: string | null; count: number;
};
type Refresh = { total: number; completed: number; added: number; failed: number };
// Resolve links against the library index only. Never pass relative paths to the OS.
export function internalTarget(from:Card,raw:string,all:Card[]){
  const matches=linkTargets(from,raw,all);
  return matches.length===1?matches[0]:undefined;
}
export type Mode = "mixed" | "articles" | "notes" | "smart" | "later" | "feed" | "favorite" | "mastered" | "dismissed" | "history" | "file";
type Flag = "later" | "favorite" | "mastered" | "dismissed";

export function createReader(directory = process.dataDir ?? "", phone?: { library?:()=>boolean;restoreLibrary?:()=>void;reading?:()=>boolean; restored:(path:string,open:boolean)=>Promise<void>; scope:string; feedback?:()=>void; selected:(mode:Mode)=>void }) {
  const db = new Notebook(directory);
  const prefs=preferences(db);
  const markdownLevel = signal(0);
  let folderLevel=0;
  const levelKey = "feedlearn.markdown.level";
  let levelChosen = false;
  void prefs.getItem(levelKey).then(value => {
    if (!levelChosen && value && /^[0-6]$/.test(value)) markdownLevel.set(folderLevel=Number(value));
  }).catch(() => {});
  function selectLevel(value:number) {
    if (imports.busy()) return;
    const data = draft();
    guard(() => {
      levelChosen = true;
      read(db.markdownLevel(value));
      if (data && overlay() === "preview" && folderItem() === null) {
        showPreview(data.name,data.text,read<Review>(db.preview(data.name,data.text)));
      }
      markdownLevel.set(value);
      if(!data){
        folderLevel=value;
        void prefs.setItem(levelKey,String(value)).catch(e => warn(reason(e)));
      }
    });
  }
  const readIndex = () => readShelf(db);
  let initial: Shelf;
  let initialArchiveCount = 0;
  let initialInterval = 0;
  let failure = "";
  try {
    initial = readIndex();
    const first =
      initial.cards.find((card) => card.id === initial.current && !card.dismissed) ??
      initial.cards.find((card) => !card.dismissed);
    if (first) first.summary = read<string>(db.summary(first.id));
    initialArchiveCount = read<number>(db.archiveCount());
    initialInterval = read<number>(db.refreshInterval());
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
    initial = { cards: [], current: null };
  }
  const log=createLog(prefs,failure?"failed":"ok",db.storagePath()?
    (op,today,date,value)=>read<string>(db.dailyLog(op,today,date,value)):undefined);
  const shelfIndex=readerIndex(initial.cards);
  const resources=readerResources(db,!!phone);
  const {cards,structure}=shelfIndex;
  // Summaries for visited cards stay outside the index. Updating the card
  // array here would re-filter all 10,000 cards on every page turn.
  // Publish a new wrapper to notify the current card without copying every entry.
  let prefetchTimer:number|undefined,activeReader=false;
  function prefetch(){
    clearTimeout(prefetchTimer);
    if(!activeReader)return;
    prefetchTimer=setTimeout(()=>{
      if(overlay()||study.opened())return;
      const list=visible(),at=index(),cache=summaries().byId;
      const neighbors=resources.budget().neighbors;
      let loaded=0;
      for(const card of [list[at+1],list[at-1]]){
        if(!card)continue;
        // Warm local text only after the reader has paused. Never trigger
        // image loading, external access or reading events for a neighbor.
        if(!card.rss&&loaded<neighbors){
          try{resources.text(card.id);loaded++;}catch{ /* Retry when opened. */ }
        }
        if(card.summary||cache.has(card.id))continue;
        try{cacheSummary(cache,card.id,read<string>(db.summary(card.id)));}
        catch{ /* A stale card is handled on explicit navigation. */ }
      }
    },140);
  }
  const excerpt={id:0,y:0};
  const summaries = signal({ byId: new Map<number, string>() });
  const mode = signal<Mode>("feed");
  const source = signal("");
  const selected = signal<number | null>(initial.current);
  const message = signal("");
  const sequential = signal(false);
  const appearance = createAppearance(prefs,!!phone);
  const settingsPage = signal<"general" | "reading" | "mix" | "images" | "space" | "data" | "keys" | "about">("general");
  const quota = signal(3);
  const overlay = signal<
    "notes" | "feeds" | "folder" | "pdf" | "pdfOptions" | "settings" | "preview" | "detail" | "search" | "message" | "archive" | "archiveDetail" | ""
  >("");
  const notes = createNotes(db, {
    phone:!!phone,
    folder:(root,repair)=>{openFolders(true);if(!scan()&&!scanning())scanFolder(repair?"":root,repair?root:undefined);},
    launch:(name,relink)=>{if(phone)guard(()=>localFile("openDocument",name));else openNote(relink,name);},
    repair:repairOriginal,
    originalFor: name => original.supply(name),
    refreshImages: () => { const c=current(); if(c) previewPictures(c); },
    overlay, guard, afterRemoval, choose, close, openArchives,
    pick:async name=>{if(name)refreshNote(name);else await pick();},
    show: () => { notice.set(""); watch.refresh();overlay.set("notes"); },
  });
  const removing = signal<Subscription | null>(null);
  const keepArticles=signal(true);
  const keepCount=computed(()=>removing()?read<number>(db.keptArticles(removing()!.id)):0);
  const scheduleOpen = signal(false);
  const interval = signal(initialInterval);
  let autoTimer: number | undefined;
  let background = false;
  const subscriptions = signal<Subscription[]>([]);
  const editing = signal<Subscription | null>(null);
  const manual = signal(false);
  const titleField = signal("");
  const summaryField = signal("");
  const contentField = signal("");
  const excerptLength = signal("320");
  const settingsError = signal("");
  const address = signal("");
  const refreshStatus = signal("");
  const refreshing = signal(false);
  const article = signal<string | null>(null);
  let refreshTimer: number | undefined;
  const folderPath = signal("");
  const roots = signal<string[]>([]);
  const progress = signal<{ completed: number; total: number } | null>(null);
  const scan = signal<FolderScan | null>(null);
  const selectedFiles = signal(new Set<number>());
  const links = signal(new Set<number>());
  const folderItem = signal<number | null>(null);
  const reviewed = signal(new Map<number, { choices: Map<number, number | null>; retained: Set<number>; counts: ReviewCounts }>());
  const lookup = createSearch(db,prefs, () => overlay() === "search", scope=>{
    if(scope==="folder"||scope==="range")return "set:"+JSON.stringify((scope==="folder"?nearby("folder"):visible()).map(c=>c.id));
    return scope;
  },guard);
  const session = signal(new Map<number,string>());
  const draft = signal<Draft | null>(null);
  const body = signal("");
  const shuffled = signal<Map<number, number> | null>(null);
  const horizontal:HorizontalEdges|undefined=phone?{positions:new Map(),key:()=>String(current()?.id??0)+":"+overlay()}:undefined;
  const libraryScope=phone?.scope??db.storagePath();
  const activity=createActivity(db,prefs,libraryScope,warn,()=>transfer.dav.changed());
  const layout={
    load:()=>read<string|null>(db.shelfLayout()),
    save:(value:string)=>{read(db.saveLayout(value));transfer.dav.changed();}
  };
  const shelf=shelfState(prefs,libraryScope,flash);
  const paths=createPaths(layout,structure,()=>read<[number,boolean][]>(db.importChanges()),flash,
    async()=>layout.load()===null?prefs.getItem("feedlearn.shelves.v1:"+transfer.directory):null,shelfIndex.byId);
  function openPaths(view:"marks"|"collect"|"history",value=""){
    if(view==="collect")paths.text.set(value);
    if(view==="marks")study.loadMarks();
    paths.open(view);
    if(view==="history"&&mode()==="history"&&activity.browsing())paths.state().recentOnly.set(true);
  }
  function browseMarks(){
    const text=study.query(),kind=study.excerptKind(),source=study.excerptSource();
    study.close();openPaths("marks");
    const state=paths.state();
    state.filter.set(text);state.excerptKind.set(kind);state.source.set(source);
  }
  function collectText(){
    try{
      const value=paths.text();
      if(!value.trim()||value.length>32768){paths.error.set(t("请填写 1 至 32768 个字符","Enter up to 32768 characters"));return;}
      const active=current()?.id;
      read(db.collectText(value));
      paths.open("");paths.text.set("");
      batch(()=>{resetCards(readIndex().cards);if(active)selected.set(active);});
      if(current())ensureSummary(current()!);
      flash(t("已存入随手收集","Saved in Clips"));
    }catch(e){paths.error.set(reason(e));}
  }
  const readingIds=signal(new Set<number>()),muted=signal(new Set<string>()),skipped=signal(new Set<string>());
  const scoped=()=>mode()==="feed"&&source()==="@selection";
  const canTune=()=>["feed","mixed","articles","notes"].includes(mode());
  const delayKey="feedlearn.snooze.v1:"+libraryScope;
  const delays=signal(new Map<number,number>());
  // Reading preferences stay with this device and never alter the stored card.
  const referenceKey="feedlearn.reference-only.v1:"+libraryScope;
  const referenceOnly=signal(new Set<number>());
  let referenceTouched=false;
  function inRandomPool(list:Card[]){
    if(!referenceOnly().size)return list;
    return list.filter(c=>!referenceOnly().has(c.id));
  }
  function showReferences(){
    const list=cards().filter(c=>referenceOnly().has(c.id)&&!c.dismissed);
    if(!list.length){study.error.set(t("当前没有可显示的卡片","No active cards"));return;}
    study.close();
    paths.open("");readSet(list,false);
  }
  function toggleReference(id=current()?.id){
    if(!id)return;
    setExcluded([id],!referenceOnly().has(id),true);
  }
  function setExcluded(ids:number[],exclude:boolean,announce=false){
    const next=new Set(referenceOnly());
    for(const key of ids)if(exclude)next.add(key);else next.delete(key);
    const id=current()?.id,restore=!exclude;
    const candidates=visible().filter(c=>!next.has(c.id));
    const filtered=!!shuffled()&&canTune();
    const focus=filtered&&id!==undefined&&next.has(id)&&!restore?candidates.find(c=>positions().get(c.id)!>index())??candidates[0]:current();
    if(filtered&&!candidates.length)shuffle();
    referenceTouched=true;
    batch(()=>{
      referenceOnly.set(next);places.clear();
      selected.set(focus?.id??id??null);
    });
    const value=JSON.stringify([...next]);
    shuffleWrite=shuffleWrite.then(()=>prefs.setItem(referenceKey,value)).catch(e=>warn(reason(e)));
    const card=current();
    if(card){ensureSummary(card);read(db.mark(card.id,"resume",true));}
    saveRound();
    if(announce){study.manage.forget();flash(restore?t("已恢复随机阅读","Restored to shuffle"):t("已从本机随机阅读中移除，顺序阅读和搜索仍可见","Skipped in shuffle on this device. Still searchable."));}
  }
  const normalKey="feedlearn.unfiltered.v1:"+libraryScope;
  const normal=signal(false);
  let delayTimer:number|undefined,delayTouched=false;
  let hints:Map<number,Hint>|undefined,preparing=false,hintEpoch=0;
  const hintBatch=1024;
  function hintPage(target:Map<number,Hint>,after:number){
    const rows=read<[number,number,number,boolean,boolean][]>(db.readingHints(after,hintBatch));
    for(const row of rows)target.set(row[0],[row[1],row[2],row[3],row[4]]);
    const tail=rows[rows.length-1]?.[0];
    if(rows.length===hintBatch&&tail<=after)throw new Error(t("读取卡片时发生错误","Cannot advance through the library"));
    return rows.length===hintBatch?tail:0;
  }
  async function prepareHints(){
    const epoch=++hintEpoch;
    const target=new Map<number,Hint>();
    let cursor=0;
    try{
      do{
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        if(epoch!==hintEpoch)return false;
        cursor=hintPage(target,cursor);
      }while(cursor);
      hints=target;
      return true;
    }catch(e){if(epoch===hintEpoch)warn(reason(e));return false;}
  }
  function setDelays(next:Map<number,number>,save=true){
    clearTimeout(delayTimer);
    delays.set(next);
    if(next.size){
      let earliest=Infinity;
      for(const until of next.values())earliest=Math.min(earliest,until);
      delayTimer=setTimeout(()=>setDelays(activeDelays(JSON.stringify([...delays()]))),Math.max(50,Math.min(2147483647,earliest-Date.now()+10)));
    }
    if(save){
      delayTouched=true;
      const json=JSON.stringify([...next]);
      shuffleWrite=shuffleWrite.then(()=>prefs.setItem(delayKey,json)).catch(e=>warn(reason(e)));
    }
  }
  function subset(list:Card[]){
    if(!canTune())return list;
    const ids=scoped()?readingIds():null,skip=skipped(),delay=delays();
    if(!ids&&!skip.size&&!delay.size)return list;
    return list.filter(c=>(!ids||ids.has(c.id))&&!skip.has(c.name)&&!delay.has(c.id));
  }
  function snooze(days:number){
    const card=current(),list=visible();
    if(days&&(!card||!canTune()||list.length<2))return;
    const next=days?list[(index()+1)%list.length]:card;
    if(overlay()==="detail")close();
    const end=new Date();
    if(days===1){end.setDate(end.getDate()+1);end.setHours(0,0,0,0);}
    else if(days===30){
      const day=end.getDate();end.setDate(1);end.setMonth(end.getMonth()+1);
      end.setDate(Math.min(day,new Date(end.getFullYear(),end.getMonth()+1,0).getDate()));
    }else end.setDate(end.getDate()+days);
    batch(()=>{
      setDelays(days?new Map(delays()).set(card!.id,end.getTime()):new Map());
      places.clear();selected.set(next?.id??null);
    });
    if(next){ensureSummary(next);read(db.mark(next.id,"resume",true));}
    saveRound();
    flash(days?t("已推迟，"+end.toLocaleDateString()+" 起恢复","Returns "+end.toLocaleDateString()):t("已恢复所有推迟的卡片","Restored snoozed cards"));
  }
  function toggleQuality(){
    const value=!normal();
    normal.set(value);
    void prefs.setItem(normalKey,value?"1":"0").catch(e=>warn(reason(e)));
    startRound(undefined,current()?.id??null);saveRound();
  }
  const passes=quickPasses();
  function randomOrder(list:Card[],anchor:number|null){
    const limit=recentWindow(list.length);
    const seen=Array.from(new Set([...recent].reverse().concat(activity.visits().slice(0,limit)))).slice(0,limit).reverse();
    if(!normal()&&!hints){
      if(cards().length>hintBatch*8){
        // A restored or changed scope may need an order immediately. Keep
        // that round stable and use the fetched hints from the next one.
        if(!preparing)void prepareHints();
      }else{
        const target=new Map<number,Hint>();
        let cursor=0;
        do{cursor=hintPage(target,cursor);}while(cursor);
        hints=target;
      }
    }
    return makeRound(list,anchor,seen,Math.floor(Date.now()/1000),new Map(study.data().arrivals),muted(),undefined,
      normal()?new Map():hints,new Set(study.data().marks.map(m=>m.card)),normal()?new Set():passes.active());
  }
  function tune(kind:"skip"|"less"|"reset"){
    const name=current()?.name;
    if(kind==="skip"&&!visible().some(c=>c.name!==name)){flash(t("当前范围只有这份资料","Only one source in this scope"));return;}
    if(overlay()==="detail")close();
    const id=kind==="skip"?null:current()?.id??null;
    batch(()=>{
      if(kind==="reset"){muted.set(new Set());skipped.set(new Set());}
      else if(name){const s=kind==="less"?muted:skipped;s.set(new Set(s()).add(name));}
      places.clear();selected.set(id);startRound(undefined,id);
    });
    if(current())ensureSummary(current()!);
    saveRound();
    flash(kind==="reset"?t("已恢复全部来源","Restored all sources"):kind==="skip"?t("本轮跳过该来源","Source skipped"):t("随机阅读时减少该来源","Less frequent in shuffle"));
  }
  let beforeSelection:{place:Place;random:boolean;quiet:Set<string>;skip:Set<string>}|undefined;
  function exitSelection(){
    const saved=beforeSelection;
    beforeSelection=undefined;
    readingIds.set(new Set());
    if(!saved){choose("feed");return;}
    const p=saved.place;
    randomEnabled=saved.random;

    if(p.id===null||!cards().some(c=>c.id===p.id)){choose("feed");return;}
    places.set(scopeKey(p.mode,p.name,p.ordered),p);
    skipped.set(saved.skip);muted.set(saved.quiet);
    loadingRound=true;
    try{choose(p.mode,p.name,p.id,p.ordered);}finally{loadingRound=false;}
    saveRound();
  }
  const folderPrefix=()=>{const c=current();return !c||c.rss?"":c.name.slice(0,c.name.lastIndexOf("/")+1);};
  function nearby(kind:"chapter"|"folder"){
    const c=current();if(!c)return [];
    if(kind==="folder")return folderPrefix()?cards().filter(v=>!v.rss&&v.name.startsWith(folderPrefix())&&!v.dismissed):[];
    const trail=c.trail;
    if(!trail||c.rss||/\.pdf$/i.test(c.name))return [];
    return chapterList().filter(v=>v.trail===trail||v.trail.startsWith(trail+" / "));
  }
  function localRanges(){
    const c=current();
    if(!c||c.rss||c.dismissed||mode()==="smart")return [];
    const chapter=nearby("chapter");
    const options=[];
    if(chapter.length>1&&chapter.length<chapterList().length)
      options.push({kind:"chapter",label:t("只读本章","This chapter only"),run:()=>readSet(chapter,false,c.id)});
    if(folderPrefix())
      options.push({kind:"folder",label:t("只读此文件夹","This folder only"),run:()=>readSet(nearby("folder"),false,c.id)});
    return options;
  }
  function skipFolder(){
    const names=new Set(nearby("folder").map(v=>v.name));
    if(!visible().some(c=>!names.has(c.name))){flash(t("当前范围只有这个文件夹","Only this folder in scope"));return;}
    if(overlay()==="detail")close();
    skipped.set(new Set([...skipped(),...names]));places.clear();selected.set(null);startRound(undefined,null);
    if(current())ensureSummary(current()!);saveRound();
  }
  function readSet(list:Card[],random:boolean,start:number|null=null){
    const ids=new Set(list.filter(c=>!c.dismissed&&!delays().has(c.id)).map(c=>c.id));
    if(!ids.size){flash(t("没有可阅读的卡片","No matching cards"));return;}
    if(!beforeSelection)parkRound();
    if(!beforeSelection)beforeSelection={place:mode()==="smart"&&beforeReview?beforeReview:capture(),random:randomEnabled,quiet:muted(),skip:skipped()};
    if(random&&!study.data().arrivals.length)study.prepareShelf();
    places.clear();skipped.set(new Set());muted.set(new Set());
    readingIds.set(ids);randomEnabled=random;shuffleTouched=true;

    choose("feed","@selection",start);
  }
  function openShelf(returning=false){
    if(overlay())close();
    if(!returning)shelf.frozen.clear();
    if(!phone)overlay.set("notes");
    study.prepareShelf();paths.refresh();bookshelf.set(true);
  }
  const roundKey="feedlearn.round.v2:"+libraryScope;
  const shuffleKey=phone?"feedlearn.android.shuffle.v1":"feedlearn.desktop.shuffle.v1:"+libraryScope;
  let shuffleTouched=false,randomEnabled=false,shuffleWrite=Promise.resolve();
  let prior:number[]=[],forward:number[]=[];
  type Place={mode:Mode;name:string;ordered:boolean;id:number|null;ids:number[];prior:number[];forward:number[]};
  const places=new Map<string,Place>();
  const scopeKey=(m:Mode,name:string,ordered:boolean)=>JSON.stringify([m,name,ordered]);
  let beforeReview:Place|undefined;
  function capture():Place{
    return {mode:mode(),name:source(),ordered:sequential(),id:current()?.id??null,
      ids:Array.from(shuffled()?.keys()??[]),prior,forward};
  }
  function keepPlace(){
    if(mode()==="smart")return;
    const place=capture(),key=scopeKey(place.mode,place.name,place.ordered);
    places.delete(key);
    if(places.size>=8)places.delete(places.keys().next().value!);
    places.set(key,place);
    beforeReview=place;
  }
  // Only store an extra card id when temporarily leaving the feed. Normal
  // flips use the database resume id and never serialize a large round again.
  const returnKey=roundKey+":return";
  let parked=false;
  function parkRound(){
    const id=current()?.id;
    if(!id||beforeSelection||mode()==="smart"||(!shuffled()&&(mode()!=="feed"||scoped())))return;
    const anchor=shuffled()?String(id):"feed:"+id;
    parked=true;
    shuffleWrite=shuffleWrite.then(()=>prefs.setItem(returnKey,anchor)).catch(e=>warn(reason(e)));
  }
  function releaseRound(){
    if(!parked)return;
    parked=false;
    shuffleWrite=shuffleWrite.then(()=>prefs.removeItem(returnKey)).catch(e=>warn(reason(e)));
  }
  function saveRound(){
    // A temporary selection must not replace the saved order of the normal feed.
    if(beforeSelection||scoped()||mode()==="smart")return;
    if(!origin)releaseRound();
    if(!randomEnabled||!shuffled()||origin)return;
    const place=capture();
    // No source paths or note contents in the device's round snapshot.
    const representatives=(names:Set<string>)=>{
      if(!names.size)return undefined;
      const ids:number[]=[],left=new Set(names);
      for(const c of cards())if(left.delete(c.name))ids.push(c.id);
      return ids;
    };
    const value=JSON.stringify({scoped:scoped(),mode:place.mode,ordered:place.ordered,ids:place.ids,prior,id:place.id,
      forward:forward.length?forward:undefined,members:scoped()&&(skipped().size||delays().size)?[...readingIds()]:undefined,
      quiet:representatives(muted()),skip:representatives(skipped())});
    shuffleWrite=shuffleWrite.then(()=>prefs.setItem(roundKey,value)).catch(e=>warn(reason(e)));
  }
  function returnToReading(){
    const p=beforeReview;
    if(p&&p.id!==null&&cards().some(c=>c.id===p.id))choose(p.mode,p.name,p.id,p.ordered);
    else choose("feed");
  }
  function startRound(saved:Place|undefined,id:number|null){
    prior=saved?.prior??[];
    forward=saved?.forward??[];
    if(!randomEnabled||mode()==="smart"||mode()==="history"||(!phone&&sequential())){
      shuffled.set(null);
      return;
    }
    const pool=subset(queue(cards(),mode(),source(),sequential(),null,session()));
    const list=canTune()?inRandomPool(pool):pool;
    if(!list.length&&pool.length){shuffled.set(null);flash(t("此范围均不参与随机，已切到顺序阅读","All cards excluded. Reading in order."));return;}
    shuffled.set(saved?.ids.length?restoreRound(list,saved.ids):randomOrder(list,id));
  }
  let loadingRound=false;
  async function loadRound(){
    try{
      const [flag,value,delayed,raw,back,reference]=await Promise.all([prefs.getItem(shuffleKey),prefs.getItem(roundKey),prefs.getItem(delayKey),prefs.getItem(normalKey),prefs.getItem(returnKey),prefs.getItem(referenceKey)]);
      if(activeReader&&!referenceTouched&&reference){
        let ids:unknown;
        try{ids=JSON.parse(reference);}catch{ids=null;}
        if(Array.isArray(ids))referenceOnly.set(new Set<number>(ids.filter(Number.isSafeInteger)));
      }
      if(!activeReader)return;
      if(!delayTouched)setDelays(activeDelays(delayed),false);
      normal.set(raw==="1");
      if(current())ensureSummary(current()!);
      if(shuffleTouched||overlay()||!activeReader)return;
      if(flag!=="1"){
        if(back?.startsWith("feed:")){
          parked=true;
          const id=Number(back.slice(5));
          if(mode()==="feed"&&visible().some(c=>c.id===id))choose("feed","",id);
          else releaseRound();
        }
        return;
      }
      if(!study.data().arrivals.length)study.prepareShelf();
      randomEnabled=true;
      const saved=parseRound(value);
      parked=!!back;
      const anchor=parked&&saved?.ids.includes(Number(back))?Number(back):initial.current??null;
      const id=saved&&anchor!==null&&saved.ids.includes(anchor)?anchor:saved?.id??anchor;
      const c=cards().find(v=>v.id===id);
      if(saved&&c&&saved.ids.includes(c.id)&&(!c.dismissed||saved.mode==="dismissed")){
        const name=saved.mode==="file"?c.name:saved.mode==="feed"&&saved.scoped?"@selection":"";
        const names=(ids:number[]|undefined)=>{
          const keys=new Set(ids);
          return new Set(ids?cards().filter(item=>keys.has(item.id)).map(item=>item.name):[]);
        };
        if(name==="@selection")readingIds.set(new Set(saved.members??saved.ids));
        muted.set(names(saved.quiet));
        skipped.set(names(saved.skip));
        places.set(scopeKey(saved.mode,name,saved.ordered),{...saved,name,id:c.id,forward:saved.forward??[]});
        loadingRound=true;
        try{choose(saved.mode,name,c.id,saved.ordered);}finally{loadingRound=false;}
      }else{
        startRound(undefined,current()?.id??null);
        saveRound();
      }
    }catch(e){log.error("operation",e);}
  }
  const review = signal<Review | null>(null);
  const decisions = signal<Map<number, number | null>>(new Map());
  const unresolved = computed(() => review()?.items.filter(item => !item.resolved) ?? []);
  const conflictIds = computed(() => unresolved().map(item => item.index));
  const conflicts = createSelection(conflictIds);
  const conflictsOnly = signal(false);
  const retained = signal(new Set<number>());
  const archiveTotal = computed(() => (review()?.pendingArchives.length ?? 0) - retained().size);
  const undoChoices = signal<Map<number, number | null> | null>(null);
  const reviewError = signal("");
  function clearReviewSelection() {
    conflicts.clear();
    conflictsOnly.set(false);
    retained.set(new Set());
    undoChoices.set(null);
    reviewError.set("");
  }
  function togglePending(id?: number) {
    if (id === undefined) {
      retained.set(archiveTotal() ? new Set(review()?.pendingArchives.map(c => c.id)) : new Set());
      return;
    }
    const next = new Set(retained());
    if (next.has(id)) next.delete(id); else next.add(id);
    retained.set(next);
  }
  const expandedReview = signal<number | null>(null);
  const reviewDetail = signal<ReviewDetail | null>(null);
  const pendingOpen = signal(false);
  const candidateQuery = signal("");
  const candidatePage = signal(0);
  const inspected = signal<OldCardView | null>(null);
  const notice = signal("");
  const archive = archiveBrowser(db,initialArchiveCount);
  const {count:archiveCount,error:restoreError}=archive;
  const previewScroll=listPosition();
  const scanError=signal("");
  const archiveSelected = signal<Card | null>(null);
  const archiveBody = signal("");
  const noticeWarning=signal(false);
  const noticeTimer=actionTimer(()=>{notice.set("");reversal.set(null);});
  const recentlyOpened=signal(0),returnTimer=actionTimer(()=>recentlyOpened.set(0));
  const sources = computed(() => {
    const counts = new Map<string, number>();
    for (const card of structure()) if (!card.rss) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count }));
  });
  const annotatedFavorites=signal(new Set<number>());
  function collectionOptions(kind:"source"|"notes"|"search"){
    if(kind==="search"){
      if(overlay())return;
      returnedSearch.set(false);overlay.set("search");
      lookup.view.filterSource("range");return;
    }
    if(kind==="source"){
      activity.bySource.set(!!shuffled()||!activity.bySource());
      if(shuffled())shuffle();
    }else{
      if(!activity.withNotes()){
        try{annotatedFavorites.set(new Set(read<number[]>(db.favoritesWithMemos())));}
        catch(e){warn(reason(e));return;}
      }
      activity.withNotes.set(!activity.withNotes());
    }
    selectActivity(false,activity.filter());
  }
  const visible = computed(()=>{
    const order=shuffled();
    const notes=mode()==="favorite"&&activity.withNotes()?annotatedFavorites():undefined;
    const memberIds=mode()==="favorite"&&activity.folder()?study.savedFolders().members.get(activity.folder()):undefined;
    const which=mode();
    const rows=which==="history"||which==="favorite"||which==="mastered"||which==="later"?cards():structure();
    const ranked=which==="smart"||which==="mixed"||which==="articles";
    const ordered=activity.list(rows,which,queue(rows,which,source(),sequential(),null,session(),ranked?shelfIndex.byId():undefined),notes);
    const list=subset(memberIds?ordered.filter(c=>memberIds.has(c.id)):ordered);
    if(order&&mode()!=="smart")return orderedCards(canTune()?inRandomPool(list):list,order);
    if(scoped()){
      const found=new Map(list.map(c=>[c.id,c]));
      return [...readingIds()].flatMap(id=>{const card=found.get(id);return card?[card]:[];});
    }
    return list;
  });
  const positions=computed(()=>{
    const list=visible(),order=shuffled();
    // A full round already maps id to position. Subsets and changed
    // membership need their own compact positions.
    if(order&&order.size===list.length&&list.every((c,i)=>order.get(c.id)===i))return order;
    const map=new Map<number,number>();
    for(let i=0;i<list.length;i++)map.set(list[i].id,i);
    return map;
  });
  const index = computed(() => positions().get(selected() ?? -1) ?? 0);
  const current = computed<Card | undefined>(() => {
    const card = visible()[index()];
    if(!card)return undefined;
    shelfIndex.revision();
    // Keep a snapshot for undo even when the shared row changes in place.
    return {...card,summary:card.summary||summaries().byId.get(card.id)||""};
  });
  const hidden=signal(false),revealed=signal(false),bookshelf=signal(false),duplicates=signal(false);
  const barsHidden=()=>hidden()&&!study.binding()&&!study.drawer()&&!study.selection()&&!study.tagging()&&!original.url();
  const recalling=()=>mode()==="smart"&&!revealed()&&(!!appearance.value().recall||prompts().count>0);
  function feedback(){if(appearance.value().haptic)phone?.feedback?.();}
  const documents=computed(()=>{
    const groups=new Map<string,Card[]>();
    for(const card of structure()){
      if(card.dismissed)continue;
      let group=groups.get(card.name);
      if(!group){group=[];groups.set(card.name,group);}
      group.push(card);
    }
    return groups;
  });
  const chapterList=computed(()=>documents().get(current()?.name??"")??[]);
  // A shuffled stream frequently crosses sources. Index a chapter list only
  // when a detail view needs it. Replacing the shelf releases the old keys.
  const chapterPositions=new WeakMap<Card[],Map<number,number>>();
  function chapterIndex(){
    const list=chapterList();
    let positions=chapterPositions.get(list);
    if(!positions){
      positions=new Map();
      for(let i=0;i<list.length;i++)positions.set(list[i].id,i);
      chapterPositions.set(list,positions);
    }
    return positions.get(current()?.id??-1)??-1;
  }
  const readingTitle = computed(() => {
    const card = current();
    if(card?.name.startsWith("Clips/"))return t("随手收集","Clips");
    if (!card?.summary || card.rss || !/\.pdf$/i.test(card.name)) return card?.title ?? "";
    return pdfReadingTitle(chapterList(), card, resources.text,chapterIndex());
  });
  const pdfDetail = signal<ReturnType<typeof pdfSection> | null>(null);
  const pdfReading=()=>!!current()&&!current()!.rss&&/\.pdf$/i.test(current()!.name);
  const pdfRange = (section: ReturnType<typeof pdfSection> | null) =>
    section?.first && section.last && section.first !== section.last
      ? tr("PDF · 第 {0}–{1} 页", section.first, section.last) : "";
  const pdfSummary = computed(() => {
    const card = current();
    if (!card?.summary || card.rss || !/\.pdf$/i.test(card.name)) return null;
    return pdfSection(chapterList(),card,card.summary,id=>read<string>(db.summary(id)),800,chapterIndex());
  });
  const position=createPosition(prefs,phone?.scope??db.storagePath(),()=>warn(tr("未能保存阅读位置")));
  const controls=readingControls(prefs,flash);
  const study=createStudy(db,cards,current,c=>{
    const library=phone?.library?.();
    visit(c,"study",true);
    if(origin?.kind==="study"){
      if(library)origin.restore=()=>phone?.restoreLibrary?.();
      if(study.tab()==="cards")origin.label=t("返回卡片管理","Back to cards");
    }
  },()=>{
    const old=current()?.id;
    reversal.set(null);
    resources.clear();
    shelfIndex.replace(readIndex().cards);
    if(old!==current()?.id && overlay()==="detail")close();
    if(!overlay() && current())ensureSummary(current()!);
  },(text,failed)=>failed?warn(text):flash(text),()=>transfer.dav.changed(),prefs,libraryScope,!!phone,id=>referenceOnly().has(id),setExcluded,
    target=>pictures.viewer.openFormula(target),target=>{
      if((!overlay()||overlay()==="detail")&&(target.id!==current()?.id||continuous()||!overlay()))visit(target,"chapter",true);
    },raw=>TextView.plainText(noteDocument(raw)),shelfIndex.byId,shelfIndex.favorites);
  function manageBook(name:string){
    close();study.open("cards",name);study.fromShelf.set(true);
  }
  function sourceCards(name:string){
    close();study.open("cards",name);study.fromSource.set(true);
  }
  function readSource(name:string,pdf=false){
    const card=cards().find(c=>c.name===name);
    if(!card)return;
    close();visit(card,"chapter",true);
    if(origin&&overlay()==="detail"){
      origin.label=t("返回本地来源","Back to sources");origin.restore=()=>{phone?.restoreLibrary?.();notes.open();};
      if(pdf)paperView();
    }
  }
  function leaveManagement(){
    if(study.tab()==="cards"&&study.manage.back())return;
    if(study.tab()==="labels"&&study.labelPanel()){study.labelPanel.set("");study.error.set("");return;}
    if(study.tab()==="cards"&&study.fromLabel()){study.fromLabel.set(false);study.show("labels");return;}
    const shelf=study.fromShelf(),fromSource=study.fromSource();
    study.close();study.fromSource.set(false);
    if(fromSource){notes.open();return;}
    if(shelf){openShelf(true);phone?.restoreLibrary?.();}
  }
  const noteBlocks=computed(()=>{
    const editing=study.editing();
    const card=editing?study.byId().get(editing.card):current();
    if(card&&study.drawer())try{return selectionBlocks(db,cards(),card,card.id===current()?.id?readingTitle():card.title);}catch{return null;}
    return null;
  });
  const prompts=computed(()=>{
    const card=current();
    if(card){
      try{return buildPrompts(db,cards(),card,readingTitle(),study.cardMarks());}
      catch(e){log.error("operation",e);}
    }
    return {count:0,rows:[],missing:new Set<number>()};
  });
  const coverFeedback=()=>overlay()==="detail"&&study.justCovered()===current()?.id&&!study.drawer();
  const hasCovers=signal(false);
  function checkCovers(){
    guard(()=>hasCovers.set(buildSession(db,"smart","covers").size>0));
  }
  const masked=(title:string,shown=!recalling())=>{
    if(!shown)for(const row of prompts().rows)for(const part of row){
      if(part.answer!==undefined&&part.text.trim())title=title.split(part.text).join("…");
    }
    return title;
  };
  const questionTitle=(shown:boolean)=>masked(readingTitle(),shown);
  function suggestions(card:Card,text:string){
    if(card.dismissed||cards().length<2)return [];
    try{
      const marks=card.id===current()?.id?study.cardMarks():study.readMarks(card.id);
      return related(card,text,study.byId(),marks,
        href=>study.context.unique(card,href),terms=>read<Candidates>(db.relatedCards(card.id,JSON.stringify(terms))));
    }catch(e){log.error("operation",e);return [];}
  }
  const previewBody=computed(()=>{
    const c=current();
    return c?previewText(c.summary,c.title,c.rss):"";
  });
  const previewPdf=computed(()=>{
    let value=pdfSummary()?.text??"";
    const c=current();
    if(c&&value&&/\.pdf$/i.test(c.name)){
      const other=chapterList()[chapterIndex()-1]??chapterList()[chapterIndex()+1];
      if(other&&!other.dismissed&&other.name===c.name){
        const lines=value.trimEnd().split("\n");
        const nearby=other.summary||summaries().byId.get(other.id);
        if(nearby&&lines.length>3){
          const adjacent=nearby.trimEnd().split("\n");
          const decoration=(s:string)=>s.length<80&&!/[|`{}\t。！？]/.test(s)&&s.trim().length>=3;
          if(lines[0]===adjacent[0]&&decoration(lines[0])&&lines[0]!==c.title)lines.shift();
          if(lines[lines.length-1]===adjacent[adjacent.length-1]&&decoration(lines[lines.length-1]))lines.pop();
          value=lines.join("\n");
        }
      }
    }
    return previewText(value,"",false,true);
  });
  function neighborText(c:Card,delta:number){
    const i=chapterIndex(),next=chapterList()[i+delta];
    if(i<0||!next||next.dismissed||next.name!==c.name||next.trail!==c.trail||referenceOnly().has(next.id))return;
    const cache=summaries().byId;
    try{
      let text=next.summary||cache.get(next.id);
      if(text===undefined){text=read<string>(db.summary(next.id));cacheSummary(cache,next.id,text);}
      return {card:next,text};
    }
    catch{return;}
  }
  const dependent=computed(()=>{
    const c=current();
    return c&&!c.rss&&mode()!=="smart"&&paths.context()!==c.id&&c.summary&&needsLead(c.title,c.summary)?c:undefined;
  });
  const lead=computed(()=>{
    const c=dependent();if(!c)return "";
    const prev=neighborText(c,-1);
    const hint=prev&&leadFrom(prev.card,prev.text);
    if(hint)return hint;
    const parent=c.trail.split(" / ").filter(v=>v&&v!==c.title&&!v.startsWith("PDF · ")).pop();
    return parent?t("所属章节 · ","Chapter · ")+parent:"";
  });
  const continuation=computed(()=>{
    const c=dependent();
    if(!c||c.summary.length>240||((!shuffled()||normal())&&!thinExcerpt(c.title,c.summary)))return "";
    const next=neighborText(c,1);
    return next?adjacentNote(c.title,c.summary,next.card,next.text):"";
  });
  const contextual=()=>!!current()&&paths.context()===current()?.id;
  function context(){
    paths.context.set(contextual()?0:current()?.id??0);
  }
  function chapter(delta:number){
    if(overlay()!=="detail"||study.opened()||chapterIndex()<0)return;
    const next=chapterList()[chapterIndex()+delta];
    if(!next)return;
    visit(next,"chapter");
  }
  const original = createOriginal(db, current,prefs,position,page=>{
    const card=current();
    if(card&&activity.share())activity.record(card,passages(card,body()).hash(0,page),0);
  },message=>flash(message),resources.budget);
  async function openWeb(raw:string) {
    const url=webTarget(raw);
    if (!url) {
      const card=current();
      if(!card||card.rss||!(overlay()===""||overlay()==="detail"))return false;
      const target=study.context.unique(card,raw);
      if(!target)return false;
      if(target.id===card.id)return true;
      visit(target,"chapter",true);return true;
    }
    try {
      const activated=await db.activateWebLink(url);
      return activated ?? (await openUrl(url)).opened;
    } catch { return false; }
  }
  const pictures = createPictures(db, original.link, openWeb,!!phone,resources.budget);
  const imports = imageImport(db);
  const cacheFeed = signal(false);
  function previewPictures(card: Card) {
    const text = card.summary || summaries().byId.get(card.id) || "";
    // Feed picture offsets belong to the full article, not its independent summary.
    if (card.rss || /\.pdf$/i.test(card.name) || richMarkdown(card.name, text)) {
      pictures.prepare(card.id, card.name, text, true, card.rss);
    } else if (pictures.blocks().length) pictures.clear();
  }
  let pickedPdf: File | null = null;
  let droppedPdf = "";
  let temporaryPdf = false;
  const recommendation = computed(() => nativeMessage(session().get(current()?.id ?? -1) ?? ""));
  function resetInspection() {
    inspected.set(null);
    candidatePage.set(0);
    candidateQuery.set("");
    pendingOpen.set(false);
  }
  function inspect(card: Candidate) {
    const data = draft();
    if (!data) return;
    if (inspected()?.id === card.id) {
      inspected.set(null);
      return;
    }
    guard(() => {
      const body = read<string>(db.reviewBody(data.name, data.revision, card.id));
      inspected.set({ ...card, body });
    });
  }
  const fromSearch=signal(false),returnedSearch=signal(false);
  type Origin={openedId:number;fromShelf?:boolean;restore?:()=>void;label?:string;place:Place;rank:Map<number,string>;kind:"study"|"chapter"|"search";detail:boolean;filter:string;visits:boolean;excerptY:number;revealed:boolean;previous?:Origin;bookCursor?:{id:number;pct:number};book?:boolean;y?:number;focused?:boolean};
  let future:Card[]=[];
  function navigateLink(button:string){
    if(study.opened()||paths.screen()||pictures.viewer.photo())return;
    if(study.tools.popup()){if(button==="back")study.dismissPassage();return;}
    if(study.drawer()){if(button==="back")study.hideDrawer();return;}
    if(button==="back"&&overlay()==="detail")back();
    else if(button==="forward"&&(!overlay()||overlay()==="detail")){
      const target=future.pop();
      if(target&&cards().some(c=>c.id===target.id&&c.name===target.name))visit(target,"chapter",true,true);
    }
  }
  let origin:Origin|undefined;
  const hit=signal<import("./features/search/search").SearchRow|null>(null);
  function focusHit(){
    const row=hit(),field=row?.field,query=lookup.view.query().trim();
    const note=field==="memo"||field==="quote";
    study.find.start(note||field==="tag"?"":query,lookup.view.allWords(),field==="code");
    if(note&&row?.annotation){
      const m=study.marks().find(x=>x.id===row.annotation);
      if(m)study.focus.set(m);
    }
  }
  function openHit(c:import("./features/search/search").SearchRow){
    hit.set(c);visit(c,"search");
  }
  function visit(c:{name:string;id:number},kind:Origin["kind"],linked=false,replay=false){
    const focused=controls.focus();
    const pdfJump=kind==="chapter"&&!linked&&overlay()==="detail"&&pdfReading()&&c.name===current()?.name;
    const sameDocument=!pdfJump&&kind==="chapter"&&mode()==="file"&&source()===c.name&&!shuffled();
    if(!replay)future=[];
    if(!origin&&!sameDocument&&!beforeSelection)parkRound();
    if(linked||(!origin&&!sameDocument))origin={openedId:c.id,previous:origin,revealed:revealed(),bookCursor:continuous()?study.context.book.cursor:undefined,book:continuous(),focused,y:position.y(),place:capture(),rank:session(),kind,detail:!pdfJump&&overlay()==="detail",filter:activity.filter(),visits:activity.browsing(),excerptY:excerpt.id===current()?.id?excerpt.y:0};
    const query=lookup.view.query().trim();
    if(kind==="search"&&query)lookup.view.historySearch(query);
    fromSearch.set(origin?.kind==="search");
    choose("file",c.name,c.id,kind==="chapter"&&sequential()&&c.name===source(),"all",true);
    if(current()?.id===c.id){
      showDetail(false,false);controls.focus.set(focused);
      if(fromSearch())focusHit();
    }
  }
  function openFromTools(card:Card,screen?:"history"|"marks"){
    if(!screen){visit(card,"chapter",true);return;}
    const state=paths.state(),shelf=bookshelf(),library=!!phone?.library?.();
    const overlayBefore=overlay();
    const savedMark=screen==="marks"?study.data().marks.filter(m=>m.card===card.id).map(m=>m.id):[];
    const studyTab=!phone&&study.opened()?study.tab():null;
    if(studyTab)study.close();
    paths.open("");
    visit(card,"chapter",true);
    if(!origin||overlay()!=="detail")return;
    origin.label=screen==="marks"?t("返回摘录","Back to excerpts"):t("返回历史","Back to history");
    origin.restore=()=>{
      if(studyTab)study.open(studyTab);
      if(overlayBefore==="notes"){if(shelf)openShelf();else notes.open();}
      if(library)phone?.restoreLibrary?.();
      if(screen==="marks"){
        study.loadMarks();
        const liveMarks=new Set(study.data().marks.filter(m=>m.card===card.id).map(m=>m.id));
        if(savedMark.some(id=>!liveMarks.has(id))){
          state.shuffle.set(false);state.at.set(0);
        }
      }
      paths.open(screen,state);
    };
  }
  const backLabel=()=>origin?.label??(fromSearch()?t("返回搜索结果","Back to results"):origin?.detail?t("返回上文","Previous passage"):
    pdfReading()&&(origin?.place.mode??mode())==="feed"?t("返回首页","Home"):tr("返回卡片"));
  function back(){
    const saved=origin;
    if(!saved||overlay()!=="detail"){close();return;}
    const p=saved.place;
    const leaving=current();
    if(leaving&&saved.kind==="chapter"){future.push(leaving);if(future.length>32)future.shift();}
    origin=saved.previous;
    batch(()=>{
      close();
      fromSearch.set(origin?.kind==="search");
      source.set(p.name);mode.set(p.mode);phone?.selected(p.mode);revealed.set(saved.revealed);
      sequential.set(p.ordered);session.set(saved.rank);selected.set(p.id);
      activity.filter.set(saved.filter);activity.browsing.set(saved.visits);
      prior=p.prior;forward=p.forward;
      shuffled.set(p.ids.length?new Map(p.ids.map((id,i)=>[id,i])):null);
      const c=current();
      if(c){ensureSummary(c);read(db.mark(c.id,"resume",true));excerpt.id=c.id;excerpt.y=saved.excerptY;}
      if(!origin)saveRound();
      if(saved.kind==="search"){returnedSearch.set(true);overlay.set("search");}
      else if(saved.kind==="chapter"&&saved.detail&&c){
        showDetail(true,false);
        if(saved.y)position.scroll(saved.y);
        if(saved.book){study.context.book.restore=saved.bookCursor;openBook();}
        if(saved.focused)controls.focus.set(true);
        if(fromSearch())focusHit();
      }
      else if(saved.kind==="study"){
        if(saved.detail)showDetail(true);
        study.open(study.tab(),"",true);
      }
      saved.restore?.();
      recentlyOpened.set(saved.openedId);returnTimer.start(2200);
    });
  }
  const continuous=signal(false);
  const sourceDoc=signal<SourceView|null>(null);
  const hasSource=()=>!!current()&&!current()!.rss&&!current()!.sample&&!current()!.name.startsWith("Clips/")&&/\.(pdf|txt|md|markdown)$/i.test(current()!.name);
  const sourcePosition=()=>viewKey()+":source";
  function showSource(){
    if(!hasSource()||sourceDoc()||original.url())return;
    if(pdfReading()){paperView();return;}
    const rows=chapterList();
    const cursor=continuous()?study.context.book.cursor:undefined;
    const index=cursor?rows.findIndex(v=>v.id===cursor.id):chapterIndex();
    const target=rows[index]??current();
    if(!target)return;
    const token=++viewToken;
    const poll=(first:boolean)=>{
      if(token!==viewToken||overlay()!=="detail")return;
      try{
      const raw=read<SourceText|null|false>(db.noteSource(first?"originalView":"pollOriginal",String(target.id),target.name));
      if(raw===null){setTimeout(()=>poll(false),32);return;}
      if(!raw)throw new Error(t("原件不可用，也没有导入快照。请检查原件关联。","Source unavailable and no imported copy. Check the file link."));
      const doc=sourceView(raw,rows,index);
      doc.pct=cursor?.pct??0;
      const key=sourcePosition();
      const open=(value:string|null)=>{
        if(token!==viewToken||overlay()!=="detail")return;
        if(value)try{
          const saved=JSON.parse(value);
          if(saved.revision===doc.revision&&doc.parts[saved.index]?.owner===index&&Number.isFinite(saved.pct)){
            doc.initial=saved.index;doc.pct=Math.min(100,Math.max(0,saved.pct));
          }
        }catch{}
        paperFrom={index,full:continuous(),cursor,resume:false};
        study.dismissPassage();study.hideDrawer();study.selection.set(null);
        batch(()=>{sourceDoc.set(doc);continuous.set(true);setView("paper");});
        if(raw.offline)flash(t("无法读取原件，正在显示导入快照","Original unavailable. Showing the imported copy."));
        else if(raw.changed)flash(t("原件已更新，阅读卡片仍保留导入时的内容","Original changed. Cards still show the imported version."));
      };
      void prefs.getItem(key).then(open,()=>open(null));
      }catch(e){flash(reason(e));}
    };
    poll(true);
  }
  function leaveSource(index:number,full:boolean,pct:number){
    const before=paperFrom;
    const target=chapterList()[index]??chapterList()[before?.index??chapterIndex()];
    if(!target)return;
    paperFrom=undefined;
    const useBook=full&&chapterList().length>1;
    if(useBook)study.context.book.restore={id:target.id,pct};
    setView(useBook?"document":"section");
    batch(()=>{continuous.set(useBook);sourceDoc.set(null);});
    if(!useBook&&target.id!==current()?.id)visit(target,"chapter");
  }
  type ReadingView="section"|"document"|"paper";
  let viewToken=0;
  const viewKey=()=>"feedlearn.reading.view.v1:"+libraryScope+":"+(chapterList()[0]?.id??current()?.id);
  function setView(view:ReadingView){
    viewToken++;
    const key=viewKey();
    shuffleWrite=shuffleWrite.then(()=>prefs.setItem(key,view)).catch(e=>warn(reason(e)));
  }
  function sectionView(){
    setView("section");
    continuous.set(false);
    original.clear();
  }
  function canExpandSection(){
    return overlay()==="detail"&&!continuous()&&!current()?.rss&&chapterList().length>1&&
      !original.url()&&!original.busy()&&!study.selection()&&!study.drawer()&&!study.binding()&&
      !study.opened()&&!study.tagging()&&!pictures.viewer.photo()&&!paths.screen();
  }
  function expandSection(){
    if(canExpandSection())openBook();
  }
  let paperFrom:{index:number;cursor?:{id:number;pct:number};full:boolean;resume:boolean}|undefined;
  let paperOffset:{id:number;page:number}|undefined;
  function openPaper(silent:boolean,associate=false,resume=false){
    if(!pdfReading()||original.busy())return;
    const id=current()?.id,full=continuous()&&!original.url();
    const cursor=full?study.context.book.cursor:undefined;
    const index=cursor?chapterList().findIndex(c=>c.id===cursor.id):chapterIndex();
    const target=chapterList()[index]??current();
    if(!target)return;
    const phrase=fromSearch()&&hit()?.field==="body"&&target.id===hit()?.id?lookup.view.query().trim():"";
    const offset=paperOffset?.id===target.id?paperOffset.page:(resume||silent?position.lastPage():0);
    const previous={index,full,cursor,resume};
    study.dismissPassage();study.hideDrawer();study.selection.set(null);
    void original.open(associate,phrase&&!offset?0:offset,silent,()=>{
      if(overlay()!=="detail"||current()?.id!==id)return;
      paperFrom=previous;
      setView("paper");continuous.set(true);
    },offset?"":phrase,target);
  }
  function paperView(associate=false){openPaper(false,associate);}
  function textView(page:number,preferred:number,toFull?:boolean){
    if(!original.url())return;
    const before=paperFrom,rows=chapterList();
    const match=pdfCardAt(rows,page,preferred);
    const target=rows[match];
    const offset=target?page-(pdfPages(target.trail)?.first??page):0;
    const full=(toFull??before?.full??false)&&rows.length>1;
    activity.flushBook();
    if(full){
      const cursor=before?.cursor;
      study.context.book.restore=target&&target.id!==cursor?.id?{id:target.id,pct:0}:cursor??{id:rows[before?.index??chapterIndex()].id,pct:0};
    }
    paperFrom=undefined;
    setView(full?"document":"section");
    continuous.set(full);
    original.clear();
    if(target){
      if(!full&&target.id!==current()?.id)visit(target,"chapter");
      paperOffset={id:target.id,page:offset};
      if(current()?.id===target.id)position.page(offset);
      if(rows.length&&!fromSearch()){
        const pct=full&&before?.cursor?.id===target.id?before.cursor.pct:0;
        const text=resources.text(target.id);
        activity.rememberBook(rows[0].id,target,passages(target,text).hash(pct,offset),pct,0);
      }
    }else flash(t("本页没有对应文字，已返回之前的位置","No imported text for this page. Returned to your place."));
  }
  function restoreView(c:Card,isPdf:boolean,resuming:boolean){
    const token=++viewToken;
    // Full text belongs to an open reading session, never to every card in the file.
    if(!resuming||c.rss||fromSearch()||mode()==="smart"||continuous()||origin||study.drawer())return;
    void prefs.getItem(viewKey()).then(view=>{
      if(token!==viewToken||overlay()!=="detail"||current()?.id!==c.id||study.drawer()||original.busy()||original.url())return;
      if(view==="paper"&&isPdf)openPaper(true,false,true);
      if(view==="paper"&&!isPdf)showSource();
      if(resuming&&view==="document"&&chapterList().length>1){bookFromCard=false;continuous.set(true);}
    }).catch(()=>{});
  }
  let bookFromCard=false;
  function bookOrigin(){
    let entry=origin;
    while(entry?.kind==="chapter"&&entry.detail&&!entry.restore&&entry.previous)entry=entry.previous;
    return entry;
  }
  function bookBackLabel(){
    const entry=bookOrigin();
    return entry?.label??(entry?.kind==="search"?t("返回搜索结果","Back to results"):
      entry?.kind==="study"?t("返回知识库","Library"):t("返回首页","Home"));
  }
  function closeBook(){
    if(!continuous())return;
    activity.flushBook();
    const source=!!sourceDoc();
    if(!source&&!original.url()&&!pdfReading())setView("section");
    batch(()=>{continuous.set(false);sourceDoc.set(null);});
    const exit=bookFromCard;
    bookFromCard=false;
    if(overlay()!=="detail")return;
    if(pdfReading()||source){
      back();
    }else if(!original.url()&&(!phone||bookOrigin()?.fromShelf)){
      // Leave continuous reading in one step. Skip only intermediate chapter
      // hops, keeping a search result, excerpt or history entry as the origin.
      origin=bookOrigin();
      if(origin?.kind==="chapter"&&origin.detail&&!origin.restore)origin={...origin,detail:false};
      back();
    }else if(exit)close();
  }
  function openBook(){
    bookFromCard=!overlay();
    if(bookFromCard)openDetail();
    if(overlay()==="detail"){
      study.dismissPassage();study.hideDrawer();study.selection.set(null);
      setView(original.url()?"paper":"document");continuous.set(true);
    }
  }
  function close() {
    viewToken++;continuous.set(false);sourceDoc.set(null);
    paperFrom=undefined;paperOffset=undefined;
    hidden.set(false);
    const fromShelfManager=!!phone?.library?.()&&overlay()==="notes"&&bookshelf();
    if(bookshelf())shelf.cancel();
    if(!fromShelfManager)bookshelf.set(false);
    duplicates.set(false);
    if (overlay() === "settings") {
      storage.reset();
      if(settingsPage()==="images") imageCache.close();
      const c=current();
      if(c) previewPictures(c);
    }
    if (overlay() === "detail") { activity.flushBook();activity.flush();activity.target.set(null);study.find.start("",false); study.leave();controls.focus.set(false);position.leave(); original.clear(); pictures.clear(); const c = current(); if (c) previewPictures(c); }
    if(phone&&selectedLocal){localFile("cancel");selectedLocal=false;}
    imports.reset();
    if (overlay() === "pdf" || overlay() === "pdfOptions" || draft()?.pdf) {
      pdf.clear();
      pickedPdf = null;
      droppedPdf = "";
      temporaryPdf = false;
    }
    if (overlay() === "feeds" && refreshing()) background=true;
    if (overlay() === "notes") {discardRepair();notes.clear();imageCache.dismissFolder();}
    transfer.clear();
    removing.set(null);
    scheduleOpen.set(false);
    editing.set(null);
    article.set(null);
    if (overlay() === "search"&&!fromSearch()) lookup.clear();
    // Scanning and the pending read-only preview belong to the reader, not the tab.
    if(folderItem()!==null)folderItem.set(null);
    if (draft()) {db.discardPreview();markdownLevel.set(folderLevel);}
    resetInspection();
    overlay.set("");
    draft.set(null);
    body.set("");
    pdfDetail.set(null);
    review.set(null);
    decisions.set(new Map());
    clearReviewSelection();
    expandedReview.set(null);
    reviewDetail.set(null);
    if(archive.items().length||archive.busy()||archive.sources().length)archive.close();
    archiveSelected.set(null);
    archiveBody.set("");
  }
  function notify(text: string) {
    close();
    message.set(text);
    overlay.set("message");
  }
  function guard(action: () => void) {
    try {
      action();
    } catch (e) {
      log.error("operation",e);
      notify(reason(e));
    }
  }
  type Reversal={id:number;key:Flag;value:boolean;mode:Mode;after:number|null};
  type GradeUndo={id:number;key:"rating";value:boolean;seen:Map<number,number>;shown:boolean;mode:Mode;after:number|null};
  const reversal=signal<Reversal|GradeUndo|null>(null);
  const nextDelays=computed(()=>{
    const c=current();
    study.learning.answered();
    return c&&mode()==="smart"?read<number[]>(db.reviewDelays(c.id)):[];
  });
  function reviewInterval(i:number){
    const seconds=nextDelays()[i];
    return !seconds?"":seconds<86400?t("10 分钟后","10 min"):seconds===86400?t("明天","Tomorrow"):t((seconds/86400)+" 天后",(seconds/86400)+" days");
  }
  function undoFlag(){
    const edit=reversal();
    if(!edit)return;
    reversal.set(null);
    guard(()=>{
      if(edit.key==="rating"){
        read(db.undoReview(edit.id));
        batch(()=>{
          shelfIndex.update(edit.id,"mastered",edit.value);
          if(mode()==="smart"&&edit.mode==="smart")study.learning.answered.set(edit.seen);
          if(!overlay()&&mode()===edit.mode&&positions().has(edit.id)){
            selected.set(edit.id);revealed.set(edit.shown);ensureSummary(current()!);
            read(db.mark(edit.id,"resume",true));
          }
          transfer.dav.changed();notice.set("");
        });
        return;
      }
      read(db.editFlag(edit.id,edit.key,edit.value,true));
      shelfIndex.update(edit.id,edit.key,edit.value);
      if(!overlay()&&edit.mode===mode()&&(edit.after===null||selected()===edit.after)&&positions().has(edit.id)){
        selected.set(edit.id);ensureSummary(current()!);read(db.mark(edit.id,"resume",true));
      }
      transfer.dav.changed();notice.set("");
    });
  }
  function warn(text:string){flash(text,false,true);}
  function flash(text: string,updated=false,warning=false) {
    if(text===notice()&&!reversal()&&!updated&&!paths.recent()&&warning===noticeWarning())return;
    noticeWarning.set(warning);
    paths.recent.set(updated);study.justCovered.set(0);
    reversal.set(null);
    notice.set(text);
    noticeTimer.start(warning?7000:5000);
  }
  function choiceJson(choices: Map<number, number | null>) {
    return JSON.stringify(
      Array.from(choices, ([index, oldId]) => ({ index, oldId })),
    );
  }
  function resetCards(list: Card[]) {
    hintEpoch++;preparing=false;hints=undefined;
    reversal.set(null);
    batch(() => {
      const order=shuffled();
      excerpt.id=0;
      resources.clear();
      shelfIndex.replace(list);
      if(order){
        const pool=queue(list,mode(),source(),sequential(),null,session());
        shuffled.set(restoreRound(pool,Array.from(order.keys())));
        saveRound();
      }
      transfer.dav.changed();
      horizontal?.positions?.clear();
      summaries.set({ byId: new Map() });
    });
  }
  function ensureSummary(card: Card, preview=true) {
    if(preview)prefetch();
    const { byId } = summaries();
    if (card.summary || byId.has(card.id)) { if(preview)previewPictures(card); return; }
    cacheSummary(byId,card.id,read<string>(db.summary(card.id)));
    summaries.set({ byId });
    if(preview)previewPictures(card);
  }
  function search() {
    if (overlay()) return;
    returnedSearch.set(false);
    overlay.set("search");
    lookup.view.setQuery("");
  }
  let fromImages=false;
  function backSettings(){
    const d=transfer.dav;
    if(d.log.opened())d.log.opened.set(false);
    else if(d.confirm())d.confirm.set("");
    else if(d.preview())d.discard();
    else if(d.visible())d.clear();
    else if(settingsPage()==="space"&&fromImages)openSettings("images");
    else close();
  }
  function openSettings(page: ReturnType<typeof settingsPage> = "general", shortcut=false) {
    if (overlay() && (overlay() !== "settings" || settingsPage() === page)) return;
    guard(() => {
      if (settingsPage() === "data") storage.reset();
      if (["space","data","about"].includes(settingsPage())) transfer.clear();
      if (page === "mix") quota.set(read<number>(db.articleQuota()));
      notice.set("");
      if (settingsPage() === "images") imageCache.close();
      if (page === "images") imageCache.open();
      if (page === "space") transfer.inspectStorage();
      if (page === "data" && !phone) storage.discover();
      fromImages=shortcut&&page==="space"&&settingsPage()==="images";
      settingsPage.set(page);
      overlay.set("settings");
    });
  }
  function editQuota() {
    openSettings("mix");
  }
  function saveQuota() {
    guard(() => {
      read(db.setArticleQuota(quota()));
      if (mode() === "mixed") {const id=current()?.id;places.delete(scopeKey("mixed","",false));choose("mixed","",id??null);}
      else close();
    });
  }
  function startReview(scope:ReviewScope){
    if(study.opened())study.close();
    choose("smart","",null,false,scope);
  }
  function choose(which: Mode, name = "", id: number | null = null, ordered = false,scope:ReviewScope="all",visiting=false) {

    if(!visiting){
      reversal.set(null);
      if(fromSearch())lookup.clear();
      fromSearch.set(false);origin=undefined;future=[];paths.context.set(0);
      activity.folder.set(0);activity.filter.set("");activity.browsing.set(false);activity.bySource.set(false);activity.withNotes.set(false);
    }
    if(!loadingRound)position.interrupt();
    shuffleTouched=true;
    let ranked:Map<number,string>;
    try {ranked=buildSession(db,which,scope);}
    catch(e){notify(reason(e));return;}
    if(!loadingRound&&!visiting)keepPlace();
    if(beforeSelection&&!visiting&&which!=="smart"&&name!=="@selection"){
      const {place,random,quiet,skip}=beforeSelection;
      places.set(scopeKey(place.mode,place.name,place.ordered),place);
      randomEnabled=random;muted.set(quiet);skipped.set(skip);
      beforeSelection=undefined;readingIds.set(new Set());
    }
    if(!loadingRound&&which==="feed"&&!name&&!visiting&&(skipped().size||muted().size)){
      skipped.set(new Set());muted.set(new Set());places.clear();
    }
    if(which==="smart"&&mode()!=="smart"){saveRound();parkRound();}
    const saved=places.get(scopeKey(which,name,ordered));
    if(id===null&&randomEnabled&&saved&&which!=="smart"&&mode()!==which)id=saved.id;
    batch(() => {
      close();
      revealed.set(false);
      if(!visiting)study.learning.reset(scope);
      session.set(ranked);
      source.set(name);
      sequential.set(ordered);
      mode.set(which);
      phone?.selected(which);
      selected.set(id);
      startRound(saved,id);
    });
    if(!visiting)saveRound();
    const c = current();
    if (c) {
      guard(() => {
        ensureSummary(c);
        read(db.mark(c.id, "resume", true));
      });
    }
  }
  // The visible card is recreated on navigation. Keep throttling in the session.
  let lastWheel = 0;
  const recent:number[]=[];
  function remember(id:number){
    const pos=recent.indexOf(id);
    if(pos>=0)recent.splice(pos,1);
    recent.push(id);
    if(recent.length>80)recent.shift();
  }
  function wheel(delta: number) {
    const now = Date.now();
    if (Math.abs(delta) > 0.3 && now - lastWheel > 340) {
      lastWheel = now;
      move(delta > 0 ? 1 : -1);
    }
  }
  function move(step: number) {
    paths.context.set(0);

    if (overlay() || study.opened()) return;
    position.interrupt();
    const n = visible().length;
    shuffleTouched=true;
    if (sequential() && !shuffled() && (index() + step < 0 || index() + step >= n)) {
      flash(step > 0 ? tr("已读到本篇末尾") : tr("已到本篇开头"));
      return;
    }
    if(n===1&&canTune()&&skipped().size){tune("reset");move(step);return;}
    if (n < 2) return;
    if(!shuffled()&&canTune()&&step===1&&index()===n-1&&skipped().size){
      tune("reset");
      selected.set(visible()[0]?.id??null);
      if(current())ensureSummary(current()!);
      return;
    }
    passes.flip(current()!.id,step===1&&!!shuffled()&&canTune());
    let target=(index()+step+n)%n;
    if(shuffled()&&mode()!=="smart"){
      if(step===1&&index()===n-1){
        const last=current()!.id;
        remember(last);
        prior=visible().map(c=>c.id);
        if(!forward.length&&canTune()){skipped.set(new Set());muted.set(new Set());}
        shuffled.set(forward.length?restoreRound(visible(),forward):randomOrder(visible(),null));
        forward=[];
        target=0;
        saveRound();
      }else if(step===-1&&index()===0&&prior.length){
        forward=visible().map(c=>c.id);
        shuffled.set(restoreRound(visible(),prior));
        target=Math.max(0,visible().findIndex(card=>card.id===prior[prior.length-1]));
        prior=[];
        saveRound();
      }
    }
    const next = visible()[target];
    guard(() => {
      batch(() => {
        ensureSummary(next);
        read(db.mark(next.id, "resume", true));
        revealed.set(false);
        feedback();
        if(mode()!=="smart")remember(next.id);
        selected.set(next.id);
      });
    });
  }
  function toggle(key: Flag) {
    study.manage.forget();
    const c = current();
    if (!c || (overlay() && overlay()!=="detail")) return;
    position.interrupt();
    guard(() => {
      const pos = index();
      const folders=read<number>(db.editFlag(c.id,key,!c[key],false));
      if(reversal()){reversal.set(null);notice.set("");}
      transfer.dav.changed();
      feedback();
      shelfIndex.update(c.id,key,!c[key],visible()[pos]);
      const left = visible();
      if (!positions().has(c.id)) {
        const replacement = left[Math.min(pos, left.length - 1)];
        if (replacement) ensureSummary(replacement);
        selected.set(replacement?.id ?? null);
        if(overlay()==="detail")close();
        const id = replacement?.id ?? null;
        if (id !== null) read(db.mark(id, "resume", true));
      }
      if(key==="dismissed"||key==="mastered"||c[key]){
        flash(folders?t("已取消收藏，同时移出 ","Also removed from ")+folders+t(" 个收藏夹"," folders"):key==="favorite"?t("已取消收藏","Removed from favorites"):key==="later"?t("已移出稍后再看","Removed from Later"):
          key==="mastered"?(c.mastered?t("已取消掌握","Unmarked as mastered"):tr("已掌握")):(c.dismissed?t("已恢复显示","Restored"):t("已隐藏","Hidden")));
        reversal.set({id:c.id,key,value:c[key],mode:mode(),after:selected()});
      }
    });
  }
  function rate(rating:number){
    reversal.set(null);
    if(recalling())return;
    const c=current();
    if(!c||c.dismissed||study.opened())return;
    guard(()=>{
      const snapshot:GradeUndo={id:c.id,key:"rating",value:c.mastered,mode:mode(),seen:study.learning.answered(),shown:revealed(),after:null};
      const nextReview=study.learning.submit(c.id,rating);
      transfer.dav.changed();
      if(rating===2&&visible().length===1)feedback();
      const smart=mode()==="smart";
      batch(()=>{
        if(c.mastered!==(rating===2)){
          shelfIndex.update(c.id,"mastered",rating===2,visible()[index()]);
        }
        if(!smart){
          if(current()?.id!==c.id){
            if(overlay()==="detail")close();
            const target=current();
            if(target)ensureSummary(target);
          }
          flash(nextReview);
          return;
        }
        const answered=new Map(study.learning.answered()).set(c.id,rating);
        study.learning.answered.set(answered);
        let step=1;
        const list=visible(),at=index();
        while(step<list.length && answered.has(list[(at+step)%list.length].id))step++;
        if(step<list.length){
          if(!overlay())move(step);
          flash(nextReview);
        }else flash(tr("本轮已完成")+" · "+nextReview);
      });
      reversal.set(snapshot);
    });
  }
  const actions={
    f:()=>toggle("favorite"),
    l:()=>toggle("later"),
    m:()=>toggle("mastered"),
    h:()=>toggle("dismissed"),
    down:()=>move(1),
    up:()=>move(-1),
    enter:openDetail,
    escape:()=>{if(study.binding()){study.bind(null);return;}if(paths.screen()){paths.open("");return;}if(contextual()&&!overlay()){context();return;}if(!controls.escape() && overlay()==="detail")back();},
  };
  function canOpenNote(){
    const c=current();
    return !!c&&!phone&&!c.rss&&!c.sample&&canCheckTextLink(c.name,false);
  }
  const launching=signal(false),changedNote=signal(""),missingNote=signal(""),accessIssue=signal({name:"",message:""});
  const localFile=<T,>(op:string,input="",text="")=>read<T>(db.noteSource(op,input,text));
  let selectedLocal=false,lastOpened="",returnCard:number|undefined;
  function checkOriginal(){
    if(!phone&&lastOpened&&!launching()){
      try{
        const changed=localFile<boolean>("changed",lastOpened);
        if(changed&&changedNote()!==lastOpened&&overlay()!=="detail")flash(t("原件已修改，可在阅读菜单预览更新","Original changed. Review from the reading menu."));
        changedNote.set(changed?lastOpened:"");
      }
      catch{lastOpened="";}
    }
  }
  function refreshNote(name:string,id?:number){
    if(picking||!name)return;
    if(overlay())close();
    returnCard=id;
    guard(()=>void pick(name,undefined,(phone?/^[^/\\]+\.(md|markdown|txt|pdf)$/i:/\.(md|markdown|txt)$/i).test(name)&&localFile<boolean>("known",name)));
  }
  async function localPick(reload:string){
    if(!localFile<boolean>(reload?"reload":"pick",reload))return undefined;
    for(;;){
      await new Promise<void>(ok=>setTimeout(ok,90));
      const name=localFile<string|null>("poll");
      if(name===null)continue;
      if(!name)return null;
      const file=new File([db.takeDocument()],name);
      selectedLocal=true;
      return {file,name,size:file.size};
    }
  }
  let stagedRepair=false;
  function discardRepair(){
    if(!stagedRepair)return;
    stagedRepair=false;
    db.cancelPdf();db.discardPreview();read(db.markdownLevel(markdownLevel()));
  }
  // Reuse the OS picker's single-file grant. A successful comparison changes only the local link.
  async function repairOriginal(name:string,revision:number,valid:()=>boolean){
    if(picking||!(overlay()==="notes"||phone&&overlay()==="detail"))throw Error(t("请先结束当前操作","Finish the current operation"));
    picking=true;
    try{
      const picked=await localPick("");
      if(!picked||!valid())return false;
      if(picked.name!==name)throw Error(tr("请重新选择同名原件 {0}",name));
      if(phone&&!localFile<boolean>("persistent"))throw Error(t("未取得长期授权，请从系统文件选择器重新选择","A persistent grant is required"));
      const bytes=await picked.file.arrayBuffer();
      if(!valid())return false;
      let plan:Review|null=null;
      if(/\.pdf$/i.test(name)){
        read(db.startPdf(name,new Uint8Array(bytes)));
        stagedRepair=true;
        while(valid()){
          await new Promise<void>(ok=>setTimeout(ok,95));
          if(!valid())return false;
          const status=read<{preview?:Review|null}>(db.pollPdf());
          if("preview" in status){plan=status.preview??null;break;}
        }
      }else{
        const value=await prefs.getItem(levelKey+":"+libraryScope+":"+name);
        if(!valid())return false;
        stagedRepair=true;
        read(db.markdownLevel(value&&/^[0-6]$/.test(value)?Number(value):folderLevel));
        plan=read<Review>(db.preview(name,new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
      }
      if(!valid())return false;
      if(!plan||plan.revision!==revision||plan.pendingArchives.length||plan.groups.length||!plan.items.length||
        plan.items.some(v=>v.change!=="unchanged"||v.moved))throw Error(t("内容有差异，请单独预览更新。没有改变关联。","Contents differ. Review the update separately."));
      if(!localFile<boolean>("bind",name))throw Error(t("无法保存原件关联","Unable to save this link"));
      return true;
    }finally{
      try{
        discardRepair();
        if(phone&&selectedLocal)localFile("cancel");
      }finally{selectedLocal=false;picking=false;}
    }
  }
  function checkLinkState(name:string){
    // A denied read or a missing default editor does not invalidate an address.
    accessIssue.set({name:"",message:""});
    if(!canCheckTextLink(name,!!phone)){missingNote.set("");return;}
    try{missingNote.set(localFile<boolean>("known",name)?"":name);}
    catch(e){missingNote.set("");accessIssue.set({name,message:reason(e)});}
  }
  function missingPhoneNote(){
    const c=current();
    return !!phone&&!!c&&!c.rss&&!c.sample&&missingNote()===c.name&&canCheckTextLink(c.name,true);
  }
  async function repairPhoneNote(){
    const c=current();
    if(!c||!missingPhoneNote()||launching())return;
    const generation=viewToken;
    const different=()=>generation!==viewToken||overlay()!=="detail"||current()?.id!==c.id;
    launching.set(true);
    try{
      const note=notes.standalone(c.name);
      if(note&&await repairOriginal(c.name,note.revision,()=>!different())&&!different()){
        checkLinkState(c.name);
        flash(t("已关联本机原件，阅读记录未变","Original linked. Reading history kept."));
      }
    }catch(e){if(!different())warn(reason(e));}
    finally{launching.set(false);}
  }
  function openNote(locate=false,name=current()?.name??"",folder=false){
    if(!name||phone||launching())return;
    try{
      if(!(folder?localFile<boolean>("folder",name):read<boolean>(db.openNote(name,locate))))return;
      launching.set(true);
      const poll=()=>{
        try{
          const done=read<boolean|null>(db.pollNote());
          if(done===null){setTimeout(poll,120);return;}
          launching.set(false);
          if(done){lastOpened=name;missingNote.set("");accessIssue.set({name:"",message:""});checkOriginal();}
        }catch(e){
          launching.set(false);
          checkLinkState(name);
          warn(reason(e));
        }
      };
      poll();
    }catch(e){warn(reason(e));}
  }
  async function copyCard(){
    const c=current();
    if(!c)return;
    try{
      const value=resources.text(c.id);
      if(await Clipboard.writeText(value)==="failed")warn(tr("复制失败"));else flash(tr("已复制"));
    }catch{warn(tr("复制失败"));}
  }
  function selectActivity(browsing:boolean,filter=""){
    activity.browsing.set(browsing);activity.filter.set(filter);
    const first=visible()[0];
    selected.set(first?.id??null);
    if(first)ensureSummary(first);
  }
  function shelfReturn(){
    if(!origin||overlay()!=="detail")return;
    origin.fromShelf=true;
    origin.label=t("返回书架","Back to shelf");
    origin.restore=()=>{openShelf(true);phone?.restoreLibrary?.();};
  }
  function visitShelf(card:Card){
    visit(card,"chapter",true);
    shelfReturn();
  }
  async function resumeDocument(last:Card,localOnly=false){
    const first=documents().get(last.name)?.[0];
    const was=overlay(),active=current()?.id,onShelf=bookshelf();
    const point=first&&!last.rss?await activity.lastBook(first.id,localOnly):undefined;
    if(overlay()!==was||current()?.id!==active||onShelf&&(!bookshelf()||phone&&!phone.library?.()))return;
    const target=point?documents().get(last.name)?.find(c=>c.id===point[0]):undefined;
    if(localOnly&&target&&point&&!onShelf){
      visit(target,"chapter",true);
      if(origin)origin.label=t("返回阅读","Back to reading");
    }else if(onShelf)visitShelf(target??last);
    else choose("file",last.name,target?.id??last.id,!last.rss);
    if(target&&point&&current()?.id===target.id){
      if(overlay()!=="detail")showDetail(false,false);
      if(point[3]){
        const start=pdfPages(target.trail)?.first??1;
        paperOffset={id:target.id,page:Math.max(0,point[3]-start)};
        openPaper(true,false,true);
      }
      else if(chapterList().length>1){
        const view=pdfReading()?await prefs.getItem(viewKey()).catch(()=>null):null;
        if(overlay()!=="detail"||current()?.id!==target.id||continuous())return;
        if(view!=="section")openBook();
      }
    }
  }
  function resumeShared(c:Card){
    if(!activity.resume(c,resources.text(c.id))){
      activity.target.set(0);
      flash(t("正文已变化，从开头阅读","Text changed. Starting at the top."));
    }
    const shelf=bookshelf(),library=!!phone?.library?.();
    visit(c,"chapter",true);
    if(shelf)shelfReturn();
    else if(origin&&library){
      origin.label=t("返回书架","Back to shelf");
      origin.restore=()=>phone?.restoreLibrary?.();
    }
  }
  function readingMenu(at?:{x:number;y:number}) {
    const c=current(), detail=overlay()==="detail";
    if(!c || (overlay() && !detail) || pictures.viewer.photo())return;
    const item=(shortcut:keyof typeof actions,glyph:MenuAction["glyph"],label:string,disabled=false):MenuAction=>({
      group:shortcut==="h"?"visibility":"learn",glyph,label,disabled,shortcut:controls.keys()[shortcut],when:"notEditing",onSelect:actions[shortcut],
    });
    const originalAvailable=canOpenNote()&&missingNote()!==c.name;
    const toolbar=detail&&!at&&!phone;
    showMenu([
      toolbar&&{group:"view",glyph:"focus",label:controls.focus()?tr("退出专注"):tr("专注"),onSelect:()=>controls.focus.set(!controls.focus())},
      toolbar&&{group:"view",glyph:"fullScreen",label:tr("切换全屏"),shortcut:controls.keys().fullscreen,onSelect:controls.fullscreen},
      !detail&&!c.rss&&chapterList().length>1&&{group:"read",glyph:"file",label:t("阅读整篇","Read document"),onSelect:openBook},
      !detail&&!c.rss&&chapterList().length>1&&{group:"read",glyph:"contents",label:contextual()?t("收起上下文","Hide context"):t("查看上下文","Show context"),onSelect:context},
      item("f","bookmark",c.favorite?tr("取消收藏"):tr("收藏")),
      item("l","clock",c.later&&mode()==="later"?t("读完并移出","Done · remove"):c.later?tr("移出稍后再看"):tr("稍后再看")),
      item("m","check",c.mastered?tr("取消掌握"):tr("掌握")),
      !c.dismissed&&mode()!=="smart"&&{group:"learn",glyph:"review",label:tr("学习反馈"),submenu:[tr("忘记了"),tr("有印象"),tr("已掌握")].map((label,i)=>({label,onSelect:()=>rate(i)}))},
      {group:"learn",glyph:"tag",label:t("整理与标记","Organize"),submenu:[
        detail&&!phone&&{glyph:"tag",label:tr("本卡标签"),onSelect:()=>study.openTags()},
        {glyph:"stream",label:tr("整理此卡"),onSelect:study.organize},
        item("h",c.dismissed?"restore":"hide",c.dismissed?tr("恢复显示"):tr("不感兴趣")),
      ]},
      {group:"source",glyph:"clipboard",label:t("复制卡片正文","Copy card text"),onSelect:()=>void copyCard()},
      {group:"source",glyph:"clipboard",label:t("复制并附带出处","Copy with source"),submenu:[
        {label:t("纯文本","Plain text"),onSelect:()=>void study.context.copy(c.id,false)},
        {label:"Markdown",onSelect:()=>void study.context.copy(c.id,true)},
      ]},
      {group:"source",glyph:"file",label:t("来源详情","Source details"),onSelect:()=>study.context.source(c.id)},
      canOpenNote()&&{group:"source",glyph:"external",label:t("原始笔记","Original note"),submenu:[
        originalAvailable&&{glyph:"external",label:t("打开原始笔记","Open original note"),onSelect:()=>openNote()},
        originalAvailable&&{glyph:"folder",label:t("打开所在文件夹","Show folder"),onSelect:()=>openNote(false,c.name,true)},
        changedNote()===c.name&&{glyph:"review",label:t("预览原件更新","Review changes"),onSelect:()=>refreshNote(c.name,c.id)},
        !originalAvailable&&{glyph:"restore",label:t("重新关联原件…","Relink original…"),onSelect:()=>openNote(true)},
      ]},
      canTune()&&visible().length>1&&{group:"queue",glyph:"history",label:t("推迟这张卡片","Snooze card"),submenu:[
        {label:t("今天不再看","Until tomorrow"),onSelect:()=>snooze(1)},
        {label:t("一周后","In a week"),onSelect:()=>snooze(7)},
        {label:t("一个月后","In a month"),onSelect:()=>snooze(30)}]},
      !!delays().size&&{group:"queue",glyph:"restore",label:t("恢复推迟的卡片","Restore snoozed cards"),onSelect:()=>snooze(0)},
      !detail&&mode()!=="smart"&&{group:"queue",glyph:"settings",label:t("阅读顺序","Reading order"),submenu:[
        ...localRanges().map(v=>({group:"scope",glyph:v.kind==="chapter"?"book" as const:"folder" as const,label:v.label,onSelect:v.run})),
        {glyph:"shuffle",label:referenceOnly().has(c.id)?t("恢复参与随机阅读","Include in shuffle"):t("不参与随机阅读","Skip in shuffle"),onSelect:()=>toggleReference(c.id)},
        !!shuffled()&&{glyph:"shuffle",label:normal()?t("减少目录和相似内容","Reduce repetitive cards"):t("恢复普通随机","Normal shuffle"),onSelect:toggleQuality},
        canTune()&&!!folderPrefix()&&{glyph:"folder",label:t("本轮跳过文件夹","Skip this folder"),onSelect:skipFolder},
        canTune()&&visible().some(v=>v.name!==c.name)&&{glyph:"file",label:t("本轮跳过这份资料","Skip this source"),onSelect:()=>tune("skip")},
        canTune()&&!!shuffled()&&{glyph:"down",label:t("少看这份资料","Show less"),onSelect:()=>tune("less")},
        !!(skipped().size||muted().size)&&{group:"restore",glyph:"restore",label:t("恢复全部来源","Restore sources"),onSelect:()=>tune("reset")},
      ]},
    ],at);
  }
  function openDetail() {
    if(recalling()){revealed.set(true);return;}
    showDetail(false);
  }
  function showDetail(resuming:boolean,rememberMode=true) {
    const c = current();
    if (!c || overlay()) return;
    guard(() => {
      ensureSummary(c,false);
      const text = resources.text(c.id);
      const isPdf = !c.rss && /\.pdf$/i.test(c.name);
      if(!c.rss&&!c.sample&&!isPdf)checkLinkState(c.name);
      body.set(text);
      if (isPdf) {
        const section = pdfSection(chapterList(), c, text, resources.text,32000,chapterIndex());
        pdfDetail.set(section.text === text ? null : section);
      }
      article.set(c.rss ? read<string | null>(db.articleLink(c.id)) : null);
      if(!resuming) {
        read(db.mark(c.id, "resume", true));
        read(db.mark(c.id, "read", true));
        shelfIndex.update(c.id,"lastRead",Math.floor(Date.now()/1000),visible()[index()]);
      }
      position.enter(c,text,mode()==="file",sequential());
      if(isPdf&&activity.target()!==null)position.page(activity.takePage());
      if(activity.share()&&!fromSearch()&&!resuming&&activity.target()===null&&!position.y())activity.record(c,passages(c,text).hash(0,position.lastPage()),0);
      if(!resuming&&phone&&!isPdf&&!c.rss&&excerpt.id===c.id&&excerpt.y>0&&!position.y())position.scroll(excerpt.y);
      passes.read(c.id);
      study.enter(c.id,resuming);
      remember(c.id);
      selected.set(c.id);
      if (c.rss || /\.(md|markdown|pdf)$/i.test(c.name)) pictures.prepare(c.id, c.name, body(),false,c.rss);
      overlay.set("detail");
      if (isPdf) void original.checkLink();
      if(rememberMode)restoreView(c,isPdf,resuming);
    });
  }
  const pdf = createPdf(db, guard, (name, preview, report) => {
    if (preview) showPreview(name, "", preview, report);
    else {
      draft.set(null);
      review.set(null);
      overlay.set("pdfOptions");
    }
  }, () => overlay.set("pdf"));
  function editPdf() {
    const info = pdf.info();
    if (!info) return;
    pdf.reset(info.rules);
    overlay.set("pdfOptions");
  }
  function returnPdf() {
    if (draft()) overlay.set("preview");
    else close();
  }
  let picking = false;
  async function pick(expected?: string, incoming?:{path:string}|{subject:string;text:string},reload=false) {
    if (overlay() || picking) return;
    picking = true;
    selectedLocal=false;
    if(!expected)returnCard=undefined;
    try {
      if(incoming&&"text" in incoming){
        if(!incoming.text.trim())throw new Error(unsupported());
        if(new TextEncoder().encode(incoming.text).length>5*1024*1024)throw new Error(tr("文件过大，请选择不超过 5 MiB 的笔记"));
        previewNote(sharedName(incoming.subject),incoming.text);
        return;
      }
      const native=!incoming?await localPick(reload?expected??"":""):undefined;
      const picked = incoming?await incomingFile(incoming.path,!!phone):native!==undefined?native:(await Picker.pickFiles({
        multiple: false,
        maxSize: pdfLimit,
        filters: [{ name: tr("笔记与 PDF"), extensions: ["md", "markdown", "txt", "pdf"] }],
      }))[0];
      if(overlay()||study.opened())return;
      if(!picked&&incoming&&!phone&&"path" in incoming){
        openFolders();
        if(overlay()==="folder")folderPath.set(incoming.path);
        return;
      }
      if (!picked) return;
      if (typeof expected === "string" && !reload && picked.name !== expected) throw new Error(tr("请重新选择同名原件 {0}",expected));
      if (picked.name.toLowerCase().endsWith(".pdf")) {
        if (!picked.file || picked.size > pdfLimit) throw new Error(tr("PDF 文件超过 128 MiB，请分卷导入"));
        const bytes = new Uint8Array(await picked.file.arrayBuffer());
        if (overlay()) return;
        overlay.set("pdf");
        pickedPdf = picked.file;
        droppedPdf = incoming && !phone ? incoming.path : "";
        temporaryPdf=!!phone&&(!!incoming||selectedLocal&&!localFile<boolean>("persistent"));
        pdf.start(picked.name, bytes);
        return;
      }
      if (!picked.file || picked.size > 5 * 1024 * 1024) throw new Error(tr("文件过大，请选择不超过 5 MiB 的笔记"));
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(await picked.file.arrayBuffer());
      } catch {
        throw new Error(phone?tr("请使用 UTF-8 编码保存笔记"):tr("无法读取文本，请确认文件使用 UTF-8 编码"));
      }
      if(incoming&&!phone)selectedLocal=localFile<boolean>("drop",incoming.path,text);
      const name=reload?expected!:picked.name;
      const value=await prefs.getItem(levelKey+":"+libraryScope+":"+name).catch(()=>null);
      markdownLevel.set(value&&/^[0-6]$/.test(value)?Number(value):folderLevel);
      previewNote(name,text);
    } catch (e) {
      notify(reason(e));
    } finally {
      if(phone&&selectedLocal&&!(overlay()==="pdf"||overlay()==="preview"||overlay()==="pdfOptions")){
        localFile("cancel");selectedLocal=false;
      }
      picking = false;
    }
  }
  function previewNote(name: string, text: string) {
    if (overlay()) return;
    guard(() => {
      read(db.markdownLevel(markdownLevel()));
      showPreview(name, text, read<Review>(db.preview(name, text)));
    });
  }
  const changesOnly=signal(false),equivalent=signal<string[]>([]),annotated=signal(new Set<number>());
  const previewItems=computed(()=>review()?.items.filter(v=>!changesOnly()||v.change!=="unchanged"||v.moved)??[]);
  function updateRisk(id:number|null){
    if(id===null)return "";
    const saved=study.byId().get(id)?.favorite,marks=annotated().has(id);
    return marks&&saved?t("收藏 · 有摘录或遮盖","Saved · annotations or masks"):
      marks?t("有摘录或遮盖","Annotations or masks"):saved?t("已收藏","Saved"):"";
  }
  const impact=computed(()=>{
    const plan=review();
    if(!plan||!draft()?.revision)return "";
    const touched=new Set<number>();
    for(const v of plan.items)if(v.change!=="unchanged"||v.moved){
      const id=v.inheritId??v.oldId;
      if(id!==null)touched.add(id);
    }
    for(const c of plan.pendingArchives)if(!retained().has(c.id))touched.add(c.id);
    for(const group of plan.groups)for(const c of group.candidates)touched.add(c.id);
    const byId=study.byId();
    let notes=0,saved=0;
    for(const id of touched){
      if(annotated().has(id))notes++;
      if(byId.get(id)?.favorite)saved++;
    }
    return saved||notes?t("变更涉及 "+saved+" 张收藏、"+notes+" 张带高亮、批注或遮盖的卡片","Affected cards · "+saved+" saved, "+notes+" annotated"):"";
  });
  function prepareComparison(name:string,plan:Review,folder=false){
    changesOnly.set(!!plan.counts.unchanged&&plan.items.some(v=>v.change!=="unchanged"||v.moved));
    equivalent.set([]);annotated.set(new Set());
    try{
      if(!folder)equivalent.set(read<string[]>(db.equivalentSources()));
      if(plan.revision)annotated.set(new Set(read<number[]>(db.annotatedIds(name))));
    }catch(e){log.error("import",e);}
  }
  function showPreview(name: string, text: string, preview: Review, pdf?: PdfReport) {
    batch(() => {
      omitted.set(new Set());
      prepareComparison(name,preview);
      imports.preview(name);
      if(pdf&&temporaryPdf){imports.temporary.set(true);imports.change(true);}
      draft.set({ name, text, pdf, titles: preview.titles, revision: preview.revision });
      review.set(preview);
      decisions.set(new Map());
      clearReviewSelection();
      expandedReview.set(null);
      reviewDetail.set(null);
      overlay.set("preview");
    });
  }
  function updateChoices(next: Map<number, number | null>, undo: Map<number, number | null> | null) {
    const data = draft();
    if (!data) return;
    try {
      const updated = read<Review>(db.review(data.name, data.text, choiceJson(next)));
      if (updated.revision !== data.revision) throw new Error(tr("笔记已发生变化，请重新预览。"));
      batch(() => {
        resetInspection();
        decisions.set(next);
        review.set(updated);
        const pending = new Set(updated.pendingArchives.map(c => c.id));
        retained.set(new Set([...retained()].filter(id => pending.has(id))));
        conflicts.checked.set(new Set([...conflicts.checked()].filter(i => !updated.items[i]?.resolved)));
        if (!updated.counts.conflicts) conflictsOnly.set(false);
        undoChoices.set(undo);
        reviewError.set("");
        expandedReview.set(null);
        reviewDetail.set(null);
      });
    } catch (error) { reviewError.set(reason(error)); }
  }
  function decide(index: number, oldId: number | null) {
    updateChoices(new Map(decisions()).set(index, oldId), null);
  }
  function batchNew() {
    if (!conflicts.checked().size) return;
    const next = new Map(decisions());
    for (const index of conflicts.checked()) {
      if (!review()?.items[index]?.resolved) next.set(index, null);
    }
    updateChoices(next, decisions());
  }
  function undoBatch() {
    const previous = undoChoices();
    if (previous) updateChoices(previous, null);
  }
  function openReviewDetail(index: number) {
    const data = draft();
    if (!data) return;
    if (expandedReview() === index) {
      closeReviewDetail();
      return;
    }
    guard(() => {
      const detail = read<ReviewDetail>(
        db.reviewDetail(data.name, data.text, index, choiceJson(decisions())),
      );
      batch(() => {
        reviewDetail.set(detail);
        expandedReview.set(index);
      });
    });
  }
  function closeReviewDetail() {
    resetInspection();
    expandedReview.set(null);
    reviewDetail.set(null);
  }
  const omitted=signal(new Set<number>());
  function omit(index:number){
    const next=new Set(omitted());
    if(next.has(index))next.delete(index);else next.add(index);
    omitted.set(next);
  }
  function save() {
    if (folderItem() !== null) {commit();return;}
    const data=draft();
    if(!data)return;
    if(!data.pdf&&!data.revision&&omitted().size){
      try{
        const next=read<Review>(db.previewSubset(data.name,data.text,JSON.stringify([...omitted()])));
        const copy=imports.copy(),remote=imports.network();
        showPreview(data.name,data.text,next);
        imports.change(copy,remote);
      }catch(e){reviewError.set(reason(e));return;}
    }
    imports.prepare(commit);
  }
  function commit() {
    const data = draft();
    if (!data) return;
    const before = review();
    const counts = before ? { ...before.counts, toArchive: archiveTotal() } : null;
    try {
      if (!counts || counts.conflicts > 0) throw new Error(tr("请先处理所有待确认章节"));
      const file = folderItem();
      if (file !== null) {
        const next = new Map(reviewed());
        next.set(file, { choices: decisions(), retained: retained(), counts });
        reviewed.set(next);
        selectedFiles.set(new Set(selectedFiles()).add(file));
        leaveFile();
        return;
      }
      const id = read<number>(
        db.saveSelected(data.name, data.text, data.revision, choiceJson(decisions()), JSON.stringify([...retained()])),
      );
      let unlinked=false;
      if(temporaryPdf){
        try{localFile("pdfUnlink",data.name);}catch{unlinked=true;}
        unlinked=unlinked||!imports.copy();
      }else if(selectedLocal||droppedPdf){
        try{unlinked=!localFile<boolean>("bind",data.name,data.pdf?droppedPdf:"");}
        catch{unlinked=true;}
      }
      if(!data.pdf){
        if(/\.md$|\.markdown$/i.test(data.name))void prefs.setItem(levelKey+":"+libraryScope+":"+data.name,String(markdownLevel())).catch(e=>warn(reason(e)));
        if(changedNote()===data.name)changedNote.set("");
      }
      log.add(data.pdf?"pdf":"import","ok",counts.added+counts.modified);
      if (data.pdf && pickedPdf) original.imported(data.name, pickedPdf, !temporaryPdf&&(selectedLocal||!!droppedPdf)&&!unlinked);
      // Capture before resetting the queue. A matched section keeps its id.
      const previous=returnCard??current()?.id;
      const shelf = readIndex();
      resetCards(shelf.cards);
      archiveCount.set(read<number>(db.archiveCount()));
      const resume=data.revision?shelf.cards.find(card=>card.id===previous&&card.name===data.name&&!card.dismissed):undefined;
      const c=resume??shelf.cards.find(card=>card.id===id);
      returnCard=undefined;
      choose("file", c?.name ?? data.name, c?.id??id, !!phone);
      const restored = counts.restored ? tr("、恢复 {0}", counts.restored) : "";
      flash(
        unlinked?t("导入成功，本机未能保存原件关联","Imported. Local link unavailable."):data.revision
          ? tr("已更新“{0}”：新增 {1}、修改 {2}、归档 {3}{4}", data.name, counts.added, counts.modified, counts.toArchive, restored)
          : tr("已导入“{0}”的 {1} 张卡片", data.name, counts.added),!!data.revision&&paths.current().list.length>0,!!unlinked,
      );
    } catch (e) {
      log.error(data.pdf?"pdf":"import",e);
      const text = reason(e);
      notify(
        String(e).includes("请刷新后再试")
          ? tr("笔记已在预览后发生变化，请重新预览。")
          : text,
      );
    }
  }
  let automaticRoot="";
  const pdfFile=signal<number|null>(null),ruleError=signal("");
  let updatingPdf=false;
  function resetFolder() {
    updatingPdf=false;pdfFile.set(null);ruleError.set("");
    automaticRoot="";
    if (overlay()==="folder") imports.reset();
    scanError.set("");
    previewScroll.reset();
    folderCopies.set(new Set());
    scanTask.cancel();
    progress.set(null);
    scan.set(null);
    folderItem.set(null);
    reviewed.set(new Map());
    selectedFiles.set(new Set());
    links.set(new Set());
  }
  function canUpdate(){
    return !overlay()&&!study.opened()&&!refreshing()&&!scanning()&&!scan()&&!imageCache.busy()&&!imports.busy()&&!transfer.busy();
  }
  const watch=createWatch(db,canUpdate,markdownLevel,log,prefs,libraryScope,root=>{
    automaticRoot=root;
    scanTask.run(()=>{read(db.markdownLevel(markdownLevel()));read(db.scanFolder(root));});
  });
  function finishAuto(result:FolderScan|false){
    const root=automaticRoot;
    automaticRoot="";
    try{
      if(!result||result.root!==root||!canUpdate()||!watch.enabled().has(root)||!watch.automatic().has(root))return;
      const indices=safeUpdates(result.items);
      if(!indices.length)return;
      const id=current()?.id;
      read(db.applyFolder(JSON.stringify(indices.map(index=>({index,save:false,link:false,decisions:[],retained:[]})))));
      const shelf=readIndex();
      batch(()=>{
        resetCards(shelf.cards);
        if(id!==undefined&&positions().has(id)){
          selected.set(id);
          read(db.mark(id,"resume",true));
        }
        const card=current();
        if(card)ensureSummary(card);
      });
      watch.reports.set(watch.reports().filter(v=>v.root!==root));
      log.add("import","ok",indices.length);
    }finally{db.cancelFolder();}
  }
  let folderFromSources=false;
  function backFromFolder(){
    if(scan()||scanError())resetFolder();
    close();if(folderFromSources)notes.open();
  }
  function openFolders(fromSources=false) {
    if (overlay()) return;
    guard(() => {
      folderFromSources=fromSources;
      roots.set(read<string[]>(db.folders()));
      watch.refresh();
      if(!scan()&&!scanning())folderPath.set("");
      overlay.set("folder");
    });
  }
  const folderCopies = signal(new Set<number>());
  function folderCopy(index?:number) {
    const next=new Set(folderCopies());
    const selected=new Set(selectedFiles());
    const items=scan()?.items ?? [];
    const all=items.every((v,i)=>!v.images || next.has(i));
    items.forEach((entry,i)=>{
      if (!entry.images || (index!==undefined && i!==index)) return;
      if (index===undefined ? all : next.has(i)) next.delete(i); else next.add(i);
      if (entry.change==="unchanged") {
        if(next.has(i)!==entry.saving) selected.add(i); else selected.delete(i);
      }
    });
    folderCopies.set(next);
    selectedFiles.set(selected);
  }
  const available = computed(() => (scan()?.items ?? []).flatMap((item, index) =>
    item.change === "added" || item.change === "moved" ||
    (item.change==="unchanged" && item.images && folderCopies().has(index)!==item.saving) ||
    (item.change === "changed" && (!item.counts.conflicts || reviewed().has(index))) ? [index] : []));
  const changeTotal = computed(() => (scan()?.items ?? []).filter((item) =>
    ["added", "changed", "moved"].includes(item.change)).length);
  const scanTask = createTask<FolderScan | false>({
    interval: 80,
    guard(action){
      try{action();}catch(e){
        log.error("folder",e);
        resetFolder();scanError.set(reason(e));
        if(overlay()!=="folder")warn(tr("文件夹扫描失败"));
      }
    },
    cancel: () => db.cancelFolder(),
    poll() {
      let data;
      try{data=read<FolderScan | false | null | { completed: number; total: number }>(db.pollFolder());}
      catch(e){if(!updatingPdf)throw e;ruleError.set(reason(e));return false;}
      if (data && "completed" in data) {
        progress.set(data);
        return null;
      }
      return data;
    },
    done(result) {
      progress.set(null);
      if(updatingPdf){
        updatingPdf=false;
        const i=pdfFile();
        if(result&&i!==null){
          const confirmed=new Map(reviewed());confirmed.delete(i);
          const selected=new Set(selectedFiles()),joined=new Set(links());
          joined.delete(i);
          if(result.items[i].counts.conflicts||result.items[i].legacy||incomplete(result.items[i]))selected.delete(i);else selected.add(i);
          batch(()=>{reviewed.set(confirmed);links.set(joined);selectedFiles.set(selected);scan.set(result);});
        }
        return;
      }
      if(automaticRoot)return finishAuto(result);
      if (!result) return;
      log.add("folder","ok",result.items.length);
      folderPath.set(result.root);
      folderCopies.set(new Set(result.items.flatMap((v,i)=>v.images && v.saving?[i]:[])));
      scan.set(result);
      selectedFiles.set(new Set(defaultFiles()));
      if(overlay()!=="folder")flash(t("扫描完成，请到本地来源查看变更","Review changes in Local sources"));
    },
  });
  const scanning = scanTask.busy;
  function scanFolder(path: string,repair?:string) {
    if (overlay() !== "folder") return;
    watch.pause();
    resetFolder();
    scanTask.run(() => {
      read(db.markdownLevel(markdownLevel()));
      return read(repair?db.relocateFolder(repair):db.scanFolder(path));
    });
  }
  function incomplete(item:FolderEntry){return !!(item.empty?.length||item.failed?.length);}
  function defaultFiles(){return available().filter(i=>!scan()?.items[i].legacy&&!incomplete(scan()!.items[i]));}
  function legacyChoice(index:number,kind:"keep"|"join"|"new"){
    const picked=new Set(selectedFiles()),joined=new Set(links());
    picked.delete(index);joined.delete(index);
    if(kind==="join"){
      const name=(i:number)=>scan()?.items[i].relative.split("/").pop()?.toLowerCase();
      for(const i of joined)if(name(i)===name(index)){joined.delete(i);picked.delete(i);}
      joined.add(index);
    }
    if(kind!=="keep")picked.add(index);
    batch(()=>{selectedFiles.set(picked);links.set(joined);});
  }
  function toggleFile(index: number, link = false) {
    const target = link ? links : selectedFiles;
    const next = new Set(target());
    if (next.has(index)) next.delete(index);
    else {
      if (link) {
        const name = scan()?.items[index].relative.split("/").pop()?.toLowerCase();
        for (const i of next) {
          if (scan()?.items[i].relative.split("/").pop()?.toLowerCase() === name) next.delete(i);
        }
        selectedFiles.set(new Set(selectedFiles()).add(index));
      }
      next.add(index);
    }
    target.set(next);
  }
  function reviewFile(index: number) {
    guard(() => {
      const file = read<{ name: string; text: string; preview: Review }>(db.folderDraft(index));
      const choices = reviewed().get(index)?.choices ?? new Map<number, number | null>();
      const preview = choices.size
        ? read<Review>(db.review(file.name, file.text, choiceJson(choices))) : file.preview;
      if (preview.revision !== file.preview.revision) throw new Error(tr("请重新扫描"));
      batch(() => {
        folderItem.set(index);
        draft.set({ name: file.name, text: file.text, titles: preview.titles, revision: preview.revision });
        prepareComparison(file.name,preview,true);
        review.set(preview);
        clearReviewSelection();
        retained.set(reviewed().get(index)?.retained ?? new Set());
        decisions.set(choices);
        overlay.set("preview");
      });
    });
  }
  function leaveFile() {
    db.discardPreview();
    batch(() => {
      resetInspection();
      draft.set(null);
      review.set(null);
      decisions.set(new Map());
      clearReviewSelection();
      expandedReview.set(null);
      reviewDetail.set(null);
      folderItem.set(null);
      overlay.set("folder");
    });
  }
  function applyFolder() {
    if (!selectedFiles().size || !scan()) return;
    guard(() => {
      const choices = Array.from(selectedFiles(), (index) => ({
        index, save:folderCopies().has(index), link: links().has(index), retained: [...(reviewed().get(index)?.retained ?? [])],
        decisions: Array.from(reviewed().get(index)?.choices ?? [], ([index, oldId]) => ({ index, oldId })),
      }));
      const commitFiles=()=>{
        const repair=scan()?.repairing;
        const resumeId=current()?.id;
        const id = read<number>(db.applyFolder(JSON.stringify(choices)));
        log.add("import","ok",choices.length);
        resetFolder();
        watch.invalidate();
        const shelf = readIndex();
        batch(()=>{
          if(repair&&mode()==="file"){
            const renamed=shelf.cards.find(c=>c.id===resumeId);
            if(renamed)source.set(renamed.name);
          }
          resetCards(shelf.cards);
        });
        archiveCount.set(read<number>(db.archiveCount()));
        if(repair){
          const active=current();
          if(active)ensureSummary(active);
          roots.set(read<string[]>(db.folders()));
          if(!roots().includes(repair)&&watch.automatic().has(repair))watch.forgetAuto(repair);
          flash(t("已修复 "+choices.length+" 份笔记的原件位置","Reconnected "+choices.length+" notes"));
          return;
        }
        const previous=shelf.cards.find(c=>c.id===resumeId&&!c.dismissed&&!c.sample);
        if(previous&&mode()!=="smart"&&visible().some(c=>c.id===previous.id)){
          close();selected.set(previous.id);ensureSummary(previous);read(db.mark(previous.id,"resume",true));saveRound();
        }else choose("feed", "", id);
        flash(t("已更新 "+choices.length+" 个文件，原件保持不变","Updated "+choices.length+" files. Originals unchanged."),paths.current().list.length>0);
      };
      const copies=choices.filter(v=>v.save).map(v=>v.index);
      if(copies.length) imports.prepare(commitFiles,copies);
      else commitFiles();
    });
  }
  function changeFolderPdf(rules:FolderRules){
    const i=pdfFile();
    if(i===null||!scan()?.items[i]?.rules||scanning())return;
    ruleError.set("");updatingPdf=true;
    scanTask.run(()=>read(db.noteSource("folderPdf",String(i),JSON.stringify(rules))));
  }
  const folder = {
    pdfFile,ruleError,changeFolderPdf,
    watch,scanError,scroll:listPosition(),previewScroll,
    imports,
    back:backFromFolder,fromSources:()=>openFolders(true),open:()=>openFolders(), path: folderPath, roots, scanning, progress, scan, start: scanFolder, markdownLevel, selectLevel,
    reset: resetFolder, available, changeTotal, selected: selectedFiles, links, reviewed,
    folderCopy, folderCopies, toggle: toggleFile, review: reviewFile, apply: applyFolder,
    legacyChoice,defaultFiles,
    allPicked:()=>defaultFiles().every(i=>selectedFiles().has(i)),
    selectAll: () => {
      const standard=defaultFiles(),next=new Set(selectedFiles()),all=standard.every(i=>next.has(i));
      for(const i of standard)if(all)next.delete(i);else next.add(i);
      selectedFiles.set(next);
    },
  };
  function loadFeeds() {
    subscriptions.set(read<Subscription[]>(db.subscriptions()));
  }
  function openFeeds() {
    if (overlay()) return;
    guard(() => {
      loadFeeds();
      address.set("");
      // Show the result even if a manual refresh finished on a different page.
      notice.set("");
      overlay.set("feeds");
    });
  }
  function feedAction(action: () => void) {
    if (refreshing()) return;
    try {
      action();
      loadFeeds();
    } catch (e) {
      refreshStatus.set(reason(e));
    }
  }
  function addFeed() {
    if (!address().trim()) return;
    feedAction(() => {
      read(db.subscribe(address().trim()));
      address.set("");
      refreshStatus.set(interval() ? tr("已添加，将自动获取内容") : tr("已添加，点击刷新获取内容"));
      if (interval()) schedule(800);
    });
  }
  function editRules(item: Subscription) {
    if (refreshing()) return;
    const rules = item.rules;
    batch(() => {
      manual.set(rules !== null);
      titleField.set(rules?.title ?? "");
      summaryField.set(rules?.summary ?? "");
      contentField.set(rules?.content ?? "");
      excerptLength.set(String(rules?.length ?? 320));
      settingsError.set("");
      cacheFeed.set(read<boolean>(db.cachePolicy(item.id,-1)));
      editing.set(item);
    });
  }
  function saveRules(fetch: boolean) {
    const source = editing();
    if (!source || refreshing() || (fetch && !source.enabled)) return;
    const length = Number(excerptLength().trim());
    if (manual() && (!/^\d+$/.test(excerptLength().trim()) || length < 1 || length > 800)) {
      settingsError.set(tr("截取长度须为 1 到 800 的整数"));
      return;
    }
    const rules = manual() ? {
      title: titleField().trim(), summary: summaryField().trim(), content: contentField().trim(), length,
    } : null;
    try {
      read(db.setFeedRules(source.id, JSON.stringify(rules)));
      read(db.cachePolicy(source.id,cacheFeed() ? 1 : 0));
      loadFeeds();
      editing.set(null);
      refreshStatus.set(tr("解析设置已保存，下次刷新此订阅时生效"));
      if (fetch) refresh(source.id);
    } catch (e) {
      settingsError.set(reason(e));
    }
  }
  function enableFeed(source: Subscription) {
    feedAction(() => {
      read(db.setSubscription(source.id, !source.enabled));
      refreshStatus.set(source.enabled ? tr("已暂停，保留本地内容和标记") : tr("已恢复订阅"));
      if (!source.enabled && interval()) schedule(800);
    });
  }
  function afterRemoval(names: Set<string>) {
    if(overlay()==="notes"&&(scanning()||scan()))resetFolder();
    watch.invalidate();
    if(overlay()==="notes"&&watch.automatic().size){
      const kept=new Set(notes.imports().filter(n=>!names.has(n.name)).map(n=>n.root));
      for(const n of notes.imports()){
        if(n.root&&!kept.has(n.root)&&watch.automatic().has(n.root))watch.forgetAuto(n.root);
      }
    }
    original.forget(names);
    const previous = current()?.id;
    const shelf = readIndex();
    const remaining = new Set(shelf.cards.map(c => c.id));
    batch(() => {
      resetCards(shelf.cards);
      study.pruneDrafts();
      session.set(new Map(Array.from(session()).filter(([id]) => remaining.has(id))));

      if (mode() === "file" && names.has(source())) {
        sequential.set(false);
        mode.set("feed");
        source.set("");
      }
      selected.set(previous && remaining.has(previous) ? previous : shelf.current);
      archiveCount.set(read<number>(db.archiveCount()));
    });
    const c = current();
    if (c) ensureSummary(c);
    notice.set("");
  }
  function removeFeed() {
    const item = removing();
    if (!item || refreshing()) return;
    removing.set(null);
    feedAction(() => {
      const kept=keepArticles()?read<number>(db.keptArticles(item.id)):0;
      read(db.unsubscribe(item.id,keepArticles()));
      afterRemoval(new Set([item.name]));
      refreshStatus.set(kept?t("已退订，"+kept+" 篇文章已存入本地笔记","Saved "+kept+" marked articles to local notes"):tr("已退订，已清除该来源的文章、标记和解析设置"));
    });
  }
  function schedule(delay = 60000, minutes = interval()) {
    clearTimeout(autoTimer);
    if (!minutes) return;
    autoTimer = setTimeout(() => {
      const panel = overlay();
      if (!refreshing() && !editing() && !removing() && !scheduleOpen() &&
          (panel === "" || panel === "feeds" || panel === "detail")) refresh(-1);
      schedule();
    }, delay);
  }
  function startSchedule() {
    const stopBackup=transfer.dav.schedule(()=>!!failure||refreshing()||scanning()||imports.busy()||imageCache.busy()||!!overlay()&&overlay()!=="detail");
    activeReader=true;
    if(!failure)guard(loadFeeds);
    const restored=loadRound();
    const readingClock=setInterval(study.tick,15000);
    let last=0,since=0;
    const dwell=setInterval(()=>{
      const id=study.foreground()&&(!phone?.reading||phone.reading())&&!study.opened()&&(!overlay()||overlay()==="detail")&&mode()!=="history"&&mode()!=="smart"?current()?.id??0:0;
      if(last!==id){last=id;since=Date.now();}
      else if(id&&Date.now()-since>=2200)activity.dwell(id);
    },450);
    const stopWatch=watch.start();
    void restored.then(()=>position.load((entry,file,ordered)=>{
      if(overlay() || initial.current!==entry.id)return;
      const c=initial.cards.find(item=>item.id===entry.id);
      if(!c||c.dismissed)return;
      const text=resources.text(c.id);
      const changed=fingerprint(c,text)!==entry.fingerprint;
      const relocated=changed?relocate(c,text,entry):null;
      if(changed&&relocated===null)return;
      if(file&&mode()!=="file")choose("file",c.name,c.id,ordered);
      if(current()?.id===c.id){
        if(relocated!==null)activity.target.set(relocated);
        showDetail(true);
      }
    }));
    // Do not subscribe the Reader component to the timer's reactive settings.
    // Do not read or mutate the reactive card list while mounting a reader.
    const firstImage = setTimeout(() => {
      prefetch();
      const card = current();
      if (card && !overlay()) previewPictures(card);
    }, 0);
    if (initialInterval) schedule(1500, initialInterval);
    return () => {
      resources.clear();
      activeReader=false;hintEpoch++;preparing=false;
      clearTimeout(delayTimer);
      clearTimeout(prefetchTimer);
      stopBackup();
      clearTimeout(firstImage);
      clearInterval(readingClock);clearInterval(dwell);activity.flushBook();activity.flush();
      study.pause();
      position.interrupt();
      position.flush();
      stopWatch();
      if(scanning()||scan())scanTask.cancel();
      notes.cancel();notes.copies.clear();imageCache.dispose();
      clearTimeout(autoTimer);
      clearTimeout(refreshTimer);
      db.stopRefresh();
    };
  }
  function changeInterval(minutes: number) {
    scheduleOpen.set(false);
    feedAction(() => {
      read(db.setRefreshInterval(minutes));
      interval.set(minutes);
      schedule(800);
      refreshStatus.set(minutes ? tr("已开启自动刷新，每 ") + minutes + tr(" 分钟更新") : tr("已关闭自动刷新"));
    });
  }
  function reloadFeeds() {
    const old = current();
    const shelf = readIndex();
    batch(() => {
      resetCards(shelf.cards);
      if (old && mode() === "file" && old.rss) {
        source.set(shelf.cards.find(c => c.id === old.id)?.name ?? old.name);
      }
      if (old) selected.set(old.id);
    });
    const c = current();
    if (c) ensureSummary(c);
    loadFeeds();
  }
  function finishRefresh(status: string) {
    clearTimeout(refreshTimer);
    db.stopRefresh();
    refreshing.set(false);
    background = false;
    refreshStatus.set(status);
    try { reloadFeeds(); } catch (e) { refreshStatus.set(reason(e)); }
  }
  function stopRefresh() {
    if(refreshing())log.add("feeds","cancel");
    finishRefresh(tr("已停止，已完成的更新保留"));
  }
  function pollRefresh() {
    if (!refreshing()) return;
    try {
      const p = read<Refresh>(db.pollRefresh());
      if (p.completed === p.total) {
        if (background && p.added && !overlay()) flash(tr("订阅新增 ") + p.added + tr(" 篇 · 在订阅中查看"));
        log.add("feeds",p.failed?"failed":"ok",p.failed||p.added);
        finishRefresh(tr("刷新完成 · 新增 ") + p.added + tr(" 篇 · 失败 ") + p.failed + tr(" 个源"));
        return;
      }
      refreshStatus.set(tr("正在刷新 · 已完成 ") + p.completed + " / " + p.total);
      refreshTimer = setTimeout(pollRefresh, 100);
    } catch (e) {
      log.error("feeds",e);
      finishRefresh(reason(e));
    }
  }
  function refresh(id = 0) {
    if (refreshing()) return;
    try {
      if (!read<boolean>(db.startRefresh(id))) return;
      log.add("feeds","start");
      background = id === -1;
      refreshing.set(true);
      pollRefresh();
    } catch (e) {
      log.error("feeds",e);
      refreshStatus.set(reason(e));
    }
  }
  async function openArticle() {
    const url = article();
    if (!url || overlay() !== "detail") return;
    if (!(await openWeb(url))) notify(tr("未能打开原文，可在详情中复制链接"));
  }
  const feeds = {
    scroll:listPosition(),startSchedule, interval, scheduleOpen, changeInterval, removing, keepArticles,keepCount,removeFeed,
    available:computed(()=>subscriptions().length>0||structure().some(c=>c.rss)),open: openFeeds, subscriptions, address, status: refreshStatus, refreshing, add: addFeed,
    enable: enableFeed, refresh, stop: stopRefresh, article, openArticle,
    cacheFeed, editing, editRules, saveRules, manual, titleField, summaryField, contentField, excerptLength, settingsError,
    source: (name: string) => choose("file", name),
  };
  function restoreBatch() {
    if (overlay()!=="archive"||archive.busy()||!archive.checked().size) return;
    if (!archive.prompt()) { archive.prompt.set(true); return; }
    try {
      // Preserve the original list order, including off-page selections.
      const picked=archive.checked();
      const ids=archive.orderedSelection();
      if(ids.length!==picked.size)throw Error(tr("该归档卡片已恢复或不存在"));
      const count = read<number>(db.restoreMany(JSON.stringify(ids)));
      resetCards(readIndex().cards);
      archive.open(undefined,undefined,true);
      restoreError.set(tr("已恢复 {0} 张卡片", count));
    } catch (error) {
      archive.prompt.set(false);
      restoreError.set(reason(error));
    }
  }
  function openArchives(filter?:string,text?:string) {
    if (overlay()) return;
    guard(() => batch(() => {
      archive.open(filter,text);
      archiveSelected.set(null);
      archiveBody.set("");
      overlay.set("archive");
    }));
  }
  function openArchived(id: number) {
    const card = archive.items().find((item) => item.id === id);
    if (!card) return;
    guard(() => {
      const original = read<string>(db.archiveDetail(id));
      batch(() => {
        restoreError.set("");
        archiveSelected.set(card);
        archiveBody.set(original);
        overlay.set("archiveDetail");
      });
    });
  }
  function backToArchives() {
    restoreError.set("");
    archiveSelected.set(null);
    archiveBody.set("");
    overlay.set("archive");
  }
  function restoreArchived() {
    const card = archiveSelected();
    if (!card) return;
    let id:number;
    try {
      id=read<number>(db.restore(card.id));
    } catch (error) {
      // Keep the archived text and list position available when recovery is rejected.
      log.error("operation",error);
      restoreError.set(reason(error));
      return;
    }
    guard(() => {
      const shelf = readIndex();
      resetCards(shelf.cards);
      archiveCount.set(read<number>(db.archiveCount()));
      close();
      choose("file", card.name, id);
      flash(tr("已恢复“{0}”到“{1}”", card.title, card.name));
    });
  }
  const storage = createStorage(db);
  if(failure)storage.discover();
  const transfer = createTransfer(db,prefs,log, {refreshing, flash:(text,warning)=>flash(text,false,warning), recovered:()=>{resetCards(readIndex().cards);if(current())ensureSummary(current()!);study.prepareShelf();}},phone?.restored);
  const imageCache = transfer.imageCache;
  function shuffle():void|Promise<void> {
    if(preparing){hintEpoch++;preparing=false;flash(t("已取消","Cancelled"));return;}
    if(mode()==="history")return;
    if(mode()==="smart")return startReview(study.learning.scope());
    if(!phone&&sequential())return choose("file",source(),null,true);
    const id=current()?.id;
    if(id===undefined)return;
    if(!shuffled()&&!normal()&&!hints&&cards().length>hintBatch*8){
      const scope=visible(),panel=overlay();
      shuffleTouched=true;
      preparing=true;
      flash(t("正在准备随机阅读，再点一次取消","Preparing shuffle · tap again to cancel"));
      const ready=prepareHints(),epoch=hintEpoch;
      return ready.then(ok=>{
        if(epoch===hintEpoch)preparing=false;
        if(!ok||epoch!==hintEpoch)return;
        if(scope!==visible()||panel!==overlay()||current()?.id!==id||shuffled()){
          flash(t("已保留当前阅读位置","Kept your current position"));return;
        }
        notice.set("");
        shuffle();
      });
    }
    shuffleTouched=true;
    randomEnabled=!shuffled();
    if(randomEnabled)activity.bySource.set(false);
    if(randomEnabled&&!study.data().arrivals.length)study.prepareShelf();
    places.clear();
    const enabled=randomEnabled;
    if(!beforeSelection)releaseRound();
    if(!beforeSelection&&!scoped())shuffleWrite=shuffleWrite.then(()=>prefs.setItem(shuffleKey,enabled?"1":"0")).catch(e=>warn(reason(e)));
    batch(()=>{selected.set(id);startRound(undefined,id);});
    if(current()&&current()?.id!==id){
      selected.set(current()!.id);ensureSummary(current()!);read(db.mark(current()!.id,"resume",true));
    }
    saveRound();
  }
  return {
    readSource,sourceCards,browseMarks,collectionOptions,referenceOnly,toggleReference,suggestions,openFromTools,backLabel,manageBook,leaveManagement,showReferences,paths,openPaths,collectText,context,contextual,navigateLink,directory:folderPrefix,localRanges,skipFolder,exitSelection,delays,snooze,normal,toggleQuality,duplicates,openShelf,readSet,scoped,tune,muted,skipped,canTune,returnToReading,excerpt,activity,layout,selectActivity,resumeShared,resumeDocument,
    changesOnly,equivalent,updateRisk,impact,previewItems,omitted,omit,checkOriginal,missingNote,changedNote,accessIssue,checkLinkState,refreshNote,copyCard,openNote,canOpenNote,launching,undoFlag,reversal,
    fromSearch,returnedSearch,openHit,hit,
    jumpChapter:(c:{name:string;id:number})=>visit(c,"chapter"),dismiss:close,
    phoneTasks:(payload:string)=>!!phone&&db.phoneTasks(payload),
    masked,coverFeedback,checkCovers,hasCovers,hidden,barsHidden,bookshelf,shelf,visitShelf,recalling,revealed,prompts,questionTitle,phone:!!phone,failure,archive,
    checkpoint:()=>Promise.all([position.flush(),activity.checkpoint(),transfer.dav.checkpoint(),shuffleWrite]),
    appearance, settingsPage, openSettings, backSettings, imageCache, openWeb, prefs, viewKey, position,study,controls,documents,chapter,chapterList,chapterIndex,
    storage,
    notes,
    feeds,
    folder,
    folderItem,
    leaveFile,
    cards,structure,counts:shelfIndex.counts,sourceProgress:shelfIndex.progress,
    mode,
    source,
    overlay,
    visible,
    current,
    index,
    sources,
    ...lookup.view,
    recommendation,
    message,
    imports, draft,
    body,
    shuffled,horizontal,
    review,
    decisions,
    expandedReview,
    reviewDetail,
    pendingOpen,
    candidateQuery,
    candidatePage,
    inspected,
    inspect,
    notice,noticeWarning,noticeTimer,recentlyOpened,
    archiveCount,restoreError,restoreBatch,
    archiveSelected,
    archiveBody,
    choose,
    move,
    wheel,
    toggle, actions, readingMenu, rate, reviewInterval, startReview,
    openDetail,canExpandSection,expandSection,continuous,openBook,closeBook,bookBackLabel,sectionView,paperView,hasSource,sourceDoc,showSource,sourcePosition,leaveSource,bookMedia:()=>bookMedia(db,pictures.rememberSize,original.link,current()?.name??"",resources.budget()),sectionSummary:(id:number)=>read<string>(db.summary(id)),sectionText:resources.text,
    viewOriginal:(name:string)=>guard(()=>localFile("openDocument",name)),
    missingPhoneNote,repairPhoneNote,
    phoneOriginal:()=>!!phone&&!!current()&&!current()?.rss&&!current()?.sample&&!/[\\/]/.test(current()!.name)&&!missingNote(),
    close:back,
    pick,
    previewNote,
    incoming:(item:{path:string}|{subject:string;text:string})=>pick(undefined,item),
    trayAvailable: () => db.trayAvailable(),
    pdf, editPdf, returnPdf, original, noteBlocks,lead,continuation, previewBody,previewPdf,readingTitle, pdfRange, pdfSummary, pdfDetail, pdfReading,textView,paperStart:()=>paperFrom, pictures, sequential, quota, editQuota, saveQuota,
    save,
    transfer,
    shuffle,
    search,
    decide, conflicts, conflictsOnly, unresolved, batchNew, undoChoices, undoBatch, reviewError,
    retained, archiveTotal, togglePending,
    openReviewDetail,
    closeReviewDetail,
    openArchives,
    openArchived,
    backToArchives,
    restoreArchived,
  };
}
