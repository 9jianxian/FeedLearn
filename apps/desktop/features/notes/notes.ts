import { createSelection,listPosition,selectionScope } from "../selection";
import { batch, computed, signal, Picker } from "nsh";
import { imageImport } from "../import/images";
import { pdfLimit } from "../import/pdf";
import { tr,local as t } from "../i18n";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import {belongs,directoryKey,folderCopies,sourceRows,type Directory,type Entry as NoteEntry} from "./directories";

type Check={id:number;revision:number;state:"ok"|"denied"|"offline"|"changed"|"unlinked"|"missing";copy:boolean;location:string|null};
type NoteInfo = NoteEntry & {
  active: number; archived: number; favorites: number;
};

export function createNotes(db: Notebook, host: {
  phone:boolean;
  repair:(name:string,revision:number,valid:()=>boolean)=>Promise<boolean>;
  folder:(path:string,repair:boolean)=>void;
  launch:(name:string,relink:boolean)=>void;
  originalFor: (name:string) => Promise<{path?:string; file:File|null}>;
  refreshImages: () => void;
  overlay: () => string; show: () => void; guard: (run: () => void) => void;
  afterRemoval: (names: Set<string>) => void; choose: (mode: "file", name: string) => void;
  close: () => void; openArchives: (name: string) => void;
  pick: (expected?:string) => Promise<void>;
}) {
  const { overlay, guard, afterRemoval, choose, close, openArchives, pick } = host;
  const imports = signal<NoteEntry[]>([]);
  const catalog = () => read<NoteEntry[]>(db.noteSource("noteCatalog","",""));
  const detail=signal<NoteInfo|null>(null),checking=signal(false),issues=signal(false);
  const results=signal(new Map<number,Check>());
  const problemCount=computed(()=>results().size?imports().filter(n=>problem(n)).length:0);
  let auditTimer:number|undefined;
  function report(n:NoteEntry){
    const entry=results().get(n.id);
    return entry?.revision===n.revision?entry:undefined;
  }
  function problem(n:NoteEntry){const v=report(n);return !n.name.startsWith("Clips/")&&!!v&&v.state!=="ok";}
  function cancel(){
    clearTimeout(auditTimer);
    if(checking())db.cancelAudit();
    checking.set(false);
  }
  function audit(id=0){
    cancel();
    guard(()=>{
      read(db.startAudit(id));checking.set(true);
      function poll(){
        guard(()=>{
          checking.set(false);
          const values=read<Check[]|null>(db.pollAudit());
          if(!values){checking.set(true);auditTimer=setTimeout(poll,120);return;}
          const updated=id?new Map(results()):new Map<number,Check>();
          for(const v of values)updated.set(v.id,v);
          results.set(updated);
          if(!problemCount())issues.set(false);
        });
      }
      auditTimer=setTimeout(poll,70);
    });
  }
  const multi=signal(false),root=signal(""),directory=signal<Directory|null>(null),adding=signal(false);
  const expanded=signal(new Set<string>()),removing=signal<Directory|null>(null);
  const copies=folderCopies(db,host.refreshImages);
  function toggleDirectory(dir:Directory){
    const next=new Set(expanded()),key=directoryKey(dir);
    if(!next.delete(key))next.add(key);
    expanded.set(next);
  }
  function cancelSelection(){multi.set(false);checkedNotes.set(new Set());}
  function openRoot(path:string){
    cancelSelection();directory.set(null);resetFilters();root.set(path);
  }
  function stepBack(){
    if(detail())detail.set(null);
    else if(adding())adding.set(false);
    else if(directory())directory.set(null);
    else if(repairList().length)finishRepair();
    else if(managed())back();
    else if(deleting().length)cancelRemoval();
    else if(multi())cancelSelection();
    else if(root())openRoot("");
    else return false;
    return true;
  }
  const noteFilter = signal<"all" | "file" | "folder">("all");
  const noteQuery = signal("");
  const deleting = signal<NoteInfo[]>([]);
  const images = imageImport(db);
  const managed = signal<NoteInfo|null>(null);
  const linking = signal(false);
  const picking = signal(false);
  let generation = 0;
  function back() {
    generation++;
    if (managed()) db.discardPreview();
    managed.set(null); images.reset(); linking.set(false); picking.set(false);
  }
  function manage(note:NoteInfo) {
    guard(() => {
      back();
      images.info.set(read<ReturnType<typeof images.info>>(db.noteImages(note.id)));
      managed.set(note);
    });
  }
  async function switchImages(save:boolean, chooseFile=false) {
    const note=managed(), token=generation;
    if(!note || images.busy() || picking()) return;
    if(!save && !linking()){linking.set(true);return;}
    linking.set(false);
    images.change(save,images.network());
    try {
      if(save && /\.pdf$/i.test(note.name)){
        picking.set(true);
        const source = chooseFile ? null : await host.originalFor(note.name);
        if(token!==generation) return;
        if(!source?.path || !db.imageLinked(source.path)) {
          let file=source?.file;
          if(!file) {
            const [picked]=await Picker.pickFiles({multiple:false,maxSize:pdfLimit,filters:[{name:"PDF",extensions:["pdf"]}]});
            if(token!==generation || !picked) return;
            if(!picked.file || picked.size>pdfLimit) throw new Error(tr("原件不能超过 128 MiB"));
            file=picked.file;
          }
          const bytes=new Uint8Array(await file.arrayBuffer());
          if(token!==generation) return;
          db.imageOriginal(bytes);
        }
      }
      images.prepare(() => {
        read(db.commitImages());
        host.refreshImages();
        manage(note);
      });
    } catch(e) {if(token===generation) images.error.set(reason(e));}
    finally {if(token===generation) picking.set(false);}
  }
  const filteredNotes = computed(() => {
    const type = noteFilter();
    const text = noteQuery().trim().toLowerCase();
    if(type==="all"&&!text&&!root()&&!issues())return imports();
    return imports().filter(n => (!root()||root()===n.root) && (!issues()||problem(n)) && (type === "all" || (type === "folder") === !!n.root) &&
      (!text || (n.name + " " + (n.root ?? "") + " " + (n.relative ?? "")).toLowerCase().includes(text)));
  });
  const ids = computed(() => filteredNotes().map(n => n.id));
  const rows=computed(()=>sourceRows(filteredNotes(),expanded(),!root()&&!noteQuery().trim()&&!multi()&&!issues()));
  const selection = createSelection(ids);
  const checkedNotes = selection.checked;
  const scroll=listPosition();
  const scope=selectionScope(ids,checkedNotes);
  const lost=computed(()=>filteredNotes().filter(n=>!n.name.startsWith("Clips/")&&!n.root&&checkedNotes().has(n.id)&&["missing","unlinked"].includes(report(n)?.state??"")));
  const repairList=signal<NoteEntry[]>([]),repairError=signal(""),repairBusy=signal(false);
  function finishRepair(){
    repairList.set([]);repairBusy.set(false);repairError.set("");
  }
  async function repairNext(skip=false){
    const list=repairList(),next=list[0];
    if(repairBusy()||!next)return;
    const valid=()=>repairList()===list&&overlay()==="notes";
    repairError.set("");repairBusy.set(true);
    try{
      if(!skip){
        if(!await host.repair(next.name,next.revision,valid)||!valid())return;
        results.set(new Map(results()).set(next.id,{...report(next)!,state:"ok",location:null}));
        const remaining=new Set(checkedNotes());remaining.delete(next.id);checkedNotes.set(remaining);
      }
      if(list.length>1)repairList.set(list.slice(1));
      else{finishRepair();audit();}
    }catch(e){if(valid())repairError.set(reason(e));}
    finally{repairBusy.set(false);}
  }
  function clear() {
    finishRepair();
    copies.clear();expanded.set(new Set());removing.set(null);
    cancelSelection();adding.set(false);directory.set(null);root.set("");
    cancel();detail.set(null);results.set(new Map());issues.set(false);
    back();
    deleting.set([]);
    imports.set([]);
    checkedNotes.set(new Set());
  }
  function resetFilters(){
    scroll.reset();issues.set(false);noteQuery.set("");noteFilter.set("all");
  }
  function openNotes() {
    if (overlay()) return;
    guard(() => {
      imports.set(catalog());
      host.show();
    });
  }
  function checkedInfo(note:NoteEntry,info:NoteInfo|null|undefined){
    if(!info||info.id!==note.id||info.revision!==note.revision||info.name!==note.name||
      info.root!==note.root||info.relative!==note.relative)throw Error(t("资料已变化，请重新选择","Sources changed. Select again."));
    return info;
  }
  function infoFor(note:NoteEntry){
    return checkedInfo(note,read<NoteInfo|null>(db.noteSource("noteInfo",String(note.id),"")));
  }
  function inspect(note:NoteEntry){
    guard(()=>{
      const info=infoFor(note);
      detail.set(info);
      if(!info.name.startsWith("Clips/")&&!report(info)&&!checking())audit(info.id);
    });
  }
  function cancelRemoval(){deleting.set([]);removing.set(null);}
  function confirm(dir?:Directory){
    if(copies.busy()||(!dir&&scope.outside()))return;
    const selected=dir?imports().filter(n=>belongs(n,dir)):filteredNotes().filter(n=>checkedNotes().has(n.id));
    if(!selected.length)return;
    guard(()=>{
      const live=new Map<number,NoteInfo>();
      if(dir&&catalog().filter(n=>belongs(n,dir)).length!==selected.length)
        throw Error(t("资料已变化，请重新选择","Sources changed. Select again."));
      if(selected.length===1)live.set(selected[0].id,infoFor(selected[0]));
      else {
        const ids=JSON.stringify(selected.map(n=>n.id));
        for(const item of read<NoteInfo[]>(db.noteSource("noteSelection",ids,"")))live.set(item.id,item);
      }
      const confirmed=selected.map(n=>checkedInfo(n,live.get(n.id)));
      directory.set(null);removing.set(dir??null);deleting.set(confirmed);
    });
  }
  function deleteNotes() {
    const list = deleting();
    if (!list.length || overlay() !== "notes" || copies.busy()) return;
    guard(() => {
      const dir=removing();
      if(dir&&catalog().filter(n=>belongs(n,dir)).length!==list.length)
        throw Error(t("资料已变化，请重新选择","Sources changed. Select again."));
      cancel();
      read(db.removeNotes(JSON.stringify(list)));
      afterRemoval(new Set(list.map(n => n.name)));
      batch(() => {
        imports.set(catalog());
        cancelSelection();if(root()&&!imports().some(n=>n.root===root()))root.set("");
        cancelRemoval();
        if(dir){const next=new Set(expanded());next.delete(directoryKey(dir));expanded.set(next);}
        if(!filteredNotes().length)resetFilters();
      });
    });
  }
  return {
    root,directory,openRoot,adding,multi,cancelSelection,stepBack,lost,repairList,repairNext,repairBusy,repairError,finishRepair,
    phone:host.phone,report,problemCount,checking,issues,audit,cancel,detail,
    inspect,standalone:(name:string)=>catalog().find(n=>n.name===name&&!n.root),
    folder:(root:string,repair:boolean)=>{close();host.folder(root,repair);},
    launch:(name:string,relink:boolean)=>host.launch(name,relink),
    images,managed,linking,picking,manage,back,switchImages,
    clear,scope,scroll,resetFilters,
    open: openNotes, imports, query: noteQuery, filter: noteFilter, filtered: filteredNotes,
    checked: checkedNotes, select: selection.toggle, deleting, remove: deleteNotes,
    allChecked: selection.all, toggleAll: selection.toggleAll,
    confirm:()=>confirm(),confirmDirectory:(dir:Directory)=>confirm(dir),cancelRemoval,removing,rows,expanded,toggleDirectory,copies,
    read: (note: NoteEntry) => choose("file", note.name),
    archive: (name = "") => { close(); openArchives(name); },
    update: (name:string) => { close(); void pick(name); },
    pick: () => { close(); void pick(); },
  };
}
