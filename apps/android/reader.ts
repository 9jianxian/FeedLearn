import { Haptics } from "nsh/mobile";
import { batch,computed,linkedSignal,signal,Storage } from "nsh";
import {createDock} from "./Gestures";
import process from "process";
import { createReader,type Card,type Mode } from "../desktop/reader";
import { createDeviceSettings } from "../desktop/features/settings/device";
import { createTasks } from "../desktop/features/Tasks";
import { language } from "../desktop/features/i18n";
import type { ReviewScope } from "../desktop/features/study/learning";

export const t=(zh:string,en:string)=>language()==="en"?en:zh;
export type Tab="read"|"review"|"library"|"settings";
const key="feedlearn.android.libraries.v1";
const valid=(name:string)=>/^feedlearn-\d{1,20}\.restored$/.test(name);
type Registry={active:string;copies:string[]};
export function registry(raw:string|null):Registry{
  if(!raw)return {active:"",copies:[]};
  const data:Registry=JSON.parse(raw);
  if(!Array.isArray(data.copies)||data.copies.some(name=>typeof name!=="string"||!valid(name))||
    (data.active!==""&&!data.copies.includes(data.active)))throw Error(t("知识库位置记录异常","Invalid library registry"));
  return data;
}

export function createLibraries(){
  const current=signal<Registry|null>(null),error=signal("");
  async function load(){
    try {current.set(registry(await Storage.getItem(key)));error.set("");}
    catch(e){error.set(String(e));}
  }
  async function save(next:Registry){
    const raw=JSON.stringify(next);
    registry(raw);
    await Storage.setItem(key,raw);
    current.set(next);
  }
  async function restored(path:string,open:boolean){
    const prev=current()!,name=path.split(/[\\/]/).pop()!;
    await save({active:open?name:prev.active,copies:[...new Set([...prev.copies,name])]});
  }
  async function activate(name:string){
    try {await save({...current()!,active:name});}
    catch(e){error.set(String(e));}
  }
  void load();
  return {active:computed(()=>current()?.active),current,error,load,restored,activate};
}
export type Libraries=ReturnType<typeof createLibraries>;

export function phone(libraries:Libraries){
  const name=libraries.active()!;
  const root=process.dataDir?process.dataDir+"/"+(name?name+"/":"")+"library":"";
  const tab=signal<Tab>("read");
  const r=createReader(root,{feedback:()=>Haptics.selection(),restored:libraries.restored,scope:name||"mobile",
    library:()=>tab()==="library",restoreLibrary:()=>tab.set("library"),
    reading:()=>tab()==="read"&&!page()&&!sheet(),
    selected:mode=>tab.set(mode==="smart"?"review":"read")});
  const revealed=r.revealed;
  const device=createDeviceSettings({tray:()=>{},quit:()=>{}},r.prefs,true);
  const tasks=createTasks(r),dock=createDock();
  const folder=signal(""),managing=signal(false),records=signal(false);
  const sheet=signal<""|"filters"|"scopes"|"actions"|"font"|"search"|"import">("");
  const moreActions=linkedSignal(()=>{sheet();return false;});
  const closeSheet=()=>{moreActions.set(false);sheet.set("");};
  const page=signal<"source"|"chapters"|"">(""), document=signal("");
  const advanced=linkedSignal(()=>{r.draft();return false;});
  const docs=r.documents;
  function choose(mode:Mode){
    batch(()=>{closeSheet();r.choose(mode);page.set("");tab.set("read");});
  }
  function review(scope:ReviewScope){
    batch(()=>{closeSheet();r.startReview(scope);revealed.set(false);tab.set("review");});
  }
  function navigate(to:Tab){
    closeSheet();
    if(to==="review"&&r.mode()!=="smart")return review("all");
    if(to==="read"&&r.mode()==="smart")r.returnToReading();
    if(to==="library"&&tab()!=="library"&&!managing()&&!records()&&r.shelf.preferShelf())r.openShelf();
    if(to!=="library"&&r.bookshelf()){r.shelf.cancel();r.bookshelf.set(false);}
    tab.set(to);
  }
  function chapters(file:string){
    document.set(file);
    page.set("chapters");
  }
  function jump(c:Card){
    batch(()=>{page.set("");tab.set("read");r.choose("file",c.name,c.id,true);});
  }
  function back(){
    const s=r.study;
    if(r.pictures.viewer.photo()){r.pictures.viewer.close();return true;}
    if(tasks.opened()){tasks.close();return true;}
    if(s.tools.popup()){s.dismissPassage();return true;}
    if(r.continuous()&&s.drawer()){s.hideDrawer();return true;}
    if(s.manage.panel()||s.opened()&&s.tab()==="cards"&&s.manage.picking())return s.manage.back();
    if(tab()==="library"&&r.bookshelf()&&!r.overlay()&&!r.paths.screen()&&r.shelf.back())return true;
    else if(r.paths.screen())r.paths.open("");
    else if(sheet()==="actions"&&moreActions())moreActions.set(false);
    else if(sheet())closeSheet();
    else if(r.contextual()&&!r.overlay())r.context();
    else if(r.continuous())r.closeBook();
    else if(r.overlay()==="notes"&&r.notes.stepBack())return true;
    else if(s.tagging())s.closeTags();
    else if(s.editing())s.editing.set(null);
    else if(s.opened())r.leaveManagement();
    else if(s.drawer())s.hideDrawer();
    else if(s.binding())s.bind(null);
    else if(r.controls.focus())r.controls.focus.set(false);
    else if(r.overlay()==="folder")r.folder.back();
    else if(r.overlay()==="feeds"&&r.feeds.removing())r.feeds.removing.set(null);
    else if(r.overlay()==="feeds"&&r.feeds.editing())r.feeds.editing.set(null);
    else if(r.overlay()==="feeds"&&r.feeds.scheduleOpen())r.feeds.scheduleOpen.set(false);
    else if(r.overlay()==="pdfOptions")r.returnPdf();
    else if(r.overlay()==="preview"&&r.pendingOpen())r.pendingOpen.set(false);
    else if(r.overlay()==="preview"&&r.reviewDetail())r.closeReviewDetail();
    else if(r.overlay()==="archiveDetail")r.backToArchives();
    else if(r.overlay()==="settings")r.backSettings();
    else if(r.folderItem()!==null)r.leaveFile();
    else if(r.overlay())r.close();
    else if(page())page.set("");
    else if(tab()==="library"&&r.duplicates())r.duplicates.set(false);
    else if(tab()==="library"&&r.bookshelf())navigate("read");
    else if(tab()==="library"&&records()){records.set(false);if(r.shelf.preferShelf())r.openShelf();}
    else if(tab()==="library"&&managing()){managing.set(false);if(r.shelf.preferShelf())r.openShelf();}
    else if(tab()==="library"&&folder())folder.set(folder().split("/").slice(0,-1).join("/"));
    else if(tab()!=="read")navigate("read");
    else if(r.mode()!=="feed")choose("feed");
    else return false;
    return true;
  }
  function rate(n:number){r.rate(n);revealed.set(false);}
  return {r,device,libraries,tasks,dock,tab,folder,managing,records,sheet,moreActions,closeSheet,page,document,advanced,revealed,docs,choose,review,navigate,chapters,jump,back,rate};
}
export type Phone=ReturnType<typeof phone>;
export type Props={p:Phone};
