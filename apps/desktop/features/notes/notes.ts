import { createSelection,listPosition,selectionScope } from "../selection";
import { batch, computed, signal, Picker } from "nsh";
import { imageImport } from "../import/images";
import { pdfLimit } from "../import/pdf";
import { tr } from "../i18n";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

type Check={id:number;revision:number;state:"ok"|"denied"|"offline"|"changed"|"unlinked"|"missing";copy:boolean;location:string|null};
type NoteInfo = {
  id: number; revision: number; name: string; root: string | null; relative: string | null;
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
  const imports = signal<NoteInfo[]>([]);
  const detail=signal<NoteInfo|null>(null),checking=signal(false),issues=signal(false);
  const results=signal(new Map<number,Check>());
  const problemCount=computed(()=>imports().filter(n=>problem(n)).length);
  let auditTimer:number|undefined;
  function report(n:NoteInfo){
    const entry=results().get(n.id);
    return entry?.revision===n.revision?entry:undefined;
  }
  function problem(n:NoteInfo){const v=report(n);return !n.name.startsWith("Clips/")&&!!v&&v.state!=="ok";}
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
  const multi=signal(false),root=signal(""),directory=signal(""),adding=signal(false);
  function cancelSelection(){multi.set(false);checkedNotes.set(new Set());}
  function openRoot(path:string){
    cancelSelection();directory.set("");resetFilters();root.set(path);
  }
  function stepBack(){
    if(detail())detail.set(null);
    else if(adding())adding.set(false);
    else if(directory())directory.set("");
    else if(repairList().length)finishRepair();
    else if(managed())back();
    else if(deleting().length)deleting.set([]);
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
    return imports().filter(n => (!root()||root()===n.root) && (!issues()||problem(n)) && (type === "all" || (type === "folder") === !!n.root) &&
      (!text || (n.name + " " + (n.root ?? "") + " " + (n.relative ?? "")).toLowerCase().includes(text)));
  });
  const ids = computed(() => filteredNotes().map(n => n.id));
  const selection = createSelection(ids);
  const checkedNotes = selection.checked;
  const scroll=listPosition();
  const scope=selectionScope(ids,checkedNotes);
  const lost=computed(()=>filteredNotes().filter(n=>!n.name.startsWith("Clips/")&&!n.root&&checkedNotes().has(n.id)&&["missing","unlinked"].includes(report(n)?.state??"")));
  const repairList=signal<NoteInfo[]>([]),repairError=signal(""),repairBusy=signal(false);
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
    cancelSelection();adding.set(false);directory.set("");root.set("");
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
      imports.set(read<NoteInfo[]>(db.notes()));
      host.show();
    });
  }
  function deleteNotes() {
    const list = deleting();
    if (!list.length || overlay() !== "notes") return;
    guard(() => {
      read(db.removeNotes(JSON.stringify(list)));
      afterRemoval(new Set(list.map(n => n.name)));
      batch(() => {
        imports.set(read<NoteInfo[]>(db.notes()));
        cancelSelection();if(root()&&!imports().some(n=>n.root===root()))root.set("");
        deleting.set([]);
        if(!filteredNotes().length)resetFilters();
      });
    });
  }
  return {
    root,directory,openRoot,adding,multi,cancelSelection,stepBack,lost,repairList,repairNext,repairBusy,repairError,finishRepair,
    phone:host.phone,report,problemCount,checking,issues,audit,cancel,detail,
    inspect:(note:NoteInfo)=>{detail.set(note);if(!note.name.startsWith("Clips/")&&!report(note)&&!checking())audit(note.id);},
    folder:(root:string,repair:boolean)=>{close();host.folder(root,repair);},
    launch:(name:string,relink:boolean)=>host.launch(name,relink),
    images,managed,linking,picking,manage,back,switchImages,
    clear,scope,scroll,resetFilters,
    open: openNotes, imports, query: noteQuery, filter: noteFilter, filtered: filteredNotes,
    checked: checkedNotes, select: selection.toggle, deleting, remove: deleteNotes,
    allChecked: selection.all, toggleAll: selection.toggleAll,
    confirm: () => {if(!scope.outside())deleting.set(filteredNotes().filter(n => checkedNotes().has(n.id)));},
    read: (note: NoteInfo) => choose("file", note.name),
    archive: (name = "") => { close(); openArchives(name); },
    update: (name:string) => { close(); void pick(name); },
    pick: () => { close(); void pick(); },
  };
}
