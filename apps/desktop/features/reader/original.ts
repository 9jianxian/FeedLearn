import {readingBudget} from "./resources";
import {pdfPages} from "./pdfFlow";
import { pdfLinks } from "./linked";
import type { PreferencesStore } from "../settings/preferences";
import { tr,local as t } from "../i18n";
import { batch, Picker, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read, reason } from "../native";
import { pdfLimit } from "../import/pdf";

// Folder imports have a library-qualified name and use the Android tree grant.
// Only individually picked text files have a single-file grant to check or repair.
export function canCheckTextLink(name:string,phone:boolean){
  return /\.(md|markdown|txt)$/i.test(name)&&!name.startsWith("Clips/")&&(!phone||!/[\\/]/.test(name));
}

// Windows resolves local paths. Android resolves private document grants.
export function createOriginal(db: Notebook, current: () => Card | undefined,storage:PreferencesStore,
  position:{page:(n:number)=>void;lastPage:()=>number},publish?:(offset:number)=>void,notice?:(message:string)=>void,budget=()=>readingBudget(false)) {
  const links = pdfLinks(db.storagePath(),storage);
  const source=<T,>(action:string,name:string,value="")=>read<T>(db.noteSource(action,name,value));
  // A null result means the native picker can remember a new location.
  // Other hosts return false and keep using their file handles and device preferences.
  async function location(name:string){
    const legacy=await links.get(name);
    const path=source<string|false|null>("pdfPath",name,legacy);
    return path===false ? legacy : path;
  }
  async function link(name:string){return (await location(name))??undefined;}
  const linked = signal(false);
  const stored = signal(false);
  const url = signal("");
  const error = signal("");
  const busy = signal(false);
  const chapters=signal<[number,number,string][]>([]);
  const pages=signal(0),physical=signal(1);
  const aspectRatio = signal(1);
  const span = (card=current()) => pdfPages(card?.trail??"")??null;
  let cached: { name: string; file: File } | null = null;
  let timer: number | undefined;
  let generation = 0;
  function clear() {
    generation++;
    chapters.set([]);pages.set(0);
    clearTimeout(timer);
    db.cancelPage();
    if (url()) URL.revokeObjectURL(url());
    url.set("");
    error.set("");
    busy.set(false);
  }
  function remember(name: string, file: File) { cached = { name, file }; }
  function imported(name: string, file: File, bound: boolean) {
    if(bound)cached=null;
    else remember(name, file);
    void links.remove(new Set([name])).catch(() => error.set(tr("无法保存原件关联")));
  }
  function forget(names?: Set<string>) {
    clear();
    if (!names || cached && names.has(cached.name)) cached = null;
    void links.remove(names).catch(() => error.set(tr("无法保存原件关联")));
  }
  async function unlink(name=current()?.name) {
    if (!name || busy()) return false;
    const token = generation;
    busy.set(true);
    try {
      await links.remove(new Set([name]));
      source("pdfUnlink",name);
      if(cached?.name===name)cached=null;
      if (token === generation&&current()?.name===name) linked.set(false);
      return true;
    } catch { if (token === generation) error.set(tr("无法保存原件关联"));return false; }
    finally { if (token === generation) busy.set(false); }
  }
  async function checkLink() {
    const card = current();
    if (!card) return;
    const token = generation;
    linked.set(false);
    stored.set(db.hasPdfCopy(card.id));
    // An offline copy can coexist with an authorized original.
    try {
      const path = await link(card.name);
      if (token === generation && current()?.id === card.id) linked.set(!!path);
    } catch(e) {
      if(!stored()&&token===generation && current()?.id===card.id)error.set(reason(e));
    }
  }
  async function open(associate = false, pageOffset = position.lastPage(),silent=false,ready?:()=>void,phrase="",card=current()) {
    const range=span(card);
    if(!range || pageOffset<0 || pageOffset>range.last-range.first)pageOffset=0;
    if (!card || card.rss || !/\.pdf$/i.test(card.name) || busy()) return;
    clear();
    const token = generation;
    const name = card.name;
    busy.set(true);
    function failed(e: unknown) {
      if (token !== generation) return;
      busy.set(false);
      error.set(reason(e));
    }
    try {
      const hasCopy=!associate&&db.hasPdfCopy(card.id);
      const resolved=associate?"":await location(name).catch(e=>{if(!hasCopy)throw e;return undefined;});
      let file=!associate&&!resolved&&cached?.name===card.name?cached.file:null;
      let useCopy=hasCopy&&!resolved&&!file;
      if(token!==generation)return;
      if(!associate&&!useCopy&&!file&&!resolved){
        busy.set(false);
        if(!silent)error.set(t("未找到 PDF 原件，仍可阅读文字。","PDF not linked. Text is still available."));
        return;
      }
      const path = resolved??undefined;
      if (token !== generation) return;
      if (!useCopy && path === undefined && !file) {
        const [picked] = await Picker.pickFiles({ multiple: false, maxSize: pdfLimit,
          filters: [{ name: tr("定位 PDF 原件"), extensions: ["pdf"] }] });
        if (token !== generation) return;
        if (!picked) { busy.set(false); return; }
        if (!picked.file || picked.size > pdfLimit) throw new Error(tr("原件不能超过 128 MiB"));
        file = picked.file;
      }
      const original = file;
      function fallback(e:unknown){
        if(!hasCopy||useCopy){failed(e);return;}
        try{
          useCopy=true;read(db.storedPage(card!.id,pageOffset,phrase));timer=setTimeout(poll,50);
        }catch(error){failed(error);}
      }
      try{
      if (useCopy) read(db.storedPage(card.id, pageOffset,phrase));
      else if (path !== undefined) read(db.linkedPage(card.id, path, pageOffset,phrase));
      else if (file) {
        const buffer = await file.arrayBuffer();
        if (token !== generation) return;
        read(db.startPage(card.id, new Uint8Array(buffer), pageOffset,phrase));
      }
      }catch(e){fallback(e);return;}
      function poll() {
        if (token !== generation) return;
        try {
          const result = read<null | false | { path: string | null;changed?:boolean;pages:number;page:number;chapters?:[number,number,string][] }>(db.pollPage());
          if (result === null) { timer = setTimeout(poll, 80); return; }
          if (result === false) { busy.set(false); return; }
          if (result.path&&path==="") {
            cached = null;
            try {
              if(source<boolean>("pdfRemember",name,result.path)){
                linked.set(true);
                void links.remove(new Set([name])).catch(()=>{});
              } else if(path===""){
                void links.save(name, result.path).then(() => {
                  if (token === generation) linked.set(true);
                }).catch(() => { if (token === generation) error.set(tr("无法保存原件关联")); });
              }
            } catch {error.set(tr("无法保存原件关联"));}
          } else if (original) remember(name, original);
          const png = db.takePage();
          const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
          chapters.set(result.chapters??[]);
          pages.set(result.pages);physical.set(result.page);
          const resolvedOffset=range&&phrase?Math.max(0,result.page-range.first):pageOffset;
          if(current()?.id===card?.id){position.page(resolvedOffset);publish?.(resolvedOffset);}
          aspectRatio.set(view.getUint32(16) / view.getUint32(20));
          batch(()=>{
            url.set(URL.createObjectURL(new Blob([png], { type: "image/png" })));
            busy.set(false);
            ready?.();
          });
          if(useCopy)notice?.(t("无法读取原件，正在显示 PDF 副本","Original unavailable. Showing saved PDF."));
          else if(result.changed)notice?.(t("原件已更新，页码可能和卡片不同","PDF changed. Page numbers may differ from cards."));
        } catch (e) { fallback(e); }
      }
      poll();
    } catch (e) { failed(e); }
  }
  async function supply(name: string) {
    const path = await link(name);
    return {path, file: cached?.name === name ? cached.file : null};
  }
  function pageCache(){
    const first=physical();
    const limit=budget().pages;
    const images=signal(new Map([[first,{url:url(),ratio:aspectRatio()}]]));
    const failed=signal(new Set<number>());
    let wanted:number[]=[],loading=0,timeout:number|undefined,closed=false;
    function pump(){
      if(closed||loading)return;
      const n=wanted.find(v=>!images().has(v)&&!failed().has(v));
      if(!n)return;
      loading=n;
      function fail(){failed.set(new Set(failed()).add(n!));loading=0;pump();}
      function poll(){
        if(closed)return;
        try{
          const result=read(db.pollPage());
          if(result===null){timeout=setTimeout(poll,45);return;}
          if(!result){fail();return;}
          const png=db.takePage();
          if(wanted.includes(n!)){
            const v=new DataView(png.buffer,png.byteOffset,png.byteLength);
            images.set(new Map(images()).set(n!,{url:URL.createObjectURL(new Blob([png],{type:"image/png"})),ratio:v.getUint32(16)/v.getUint32(20)}));
          }
          loading=0;pump();
        }catch{fail();}
      }
      try{read(db.bookPage(n));timeout=setTimeout(poll,30);}catch{fail();}
    }
    let previous=first;
    function show(start:number,end:number){
      const keep=new Set<number>();
      for(let i=start;i<=Math.min(end,start+6);i++)keep.add(i);
      // Queue the page in the direction of travel first. Keep a bounded working set.
      const step=start<previous?-1:1;
      previous=start;
      for(const n of step>0?[end+1,start-1,end+2]:[start-1,end+1,start-2]){
        if(n>=1&&n<=pages()&&keep.size<limit)keep.add(n);
      }
      wanted=[...keep];
      const map=new Map(images());
      for(const [id,img] of map)if(id!==first&&!keep.has(id)){map.delete(id);URL.revokeObjectURL(img.url);}
      if(map.size!==images().size)images.set(map);
      pump();
    }
    function dispose(){
      closed=true;clearTimeout(timeout);
      if(loading)db.cancelLeaf();
      for(const [id,img] of images())if(id!==first)URL.revokeObjectURL(img.url);
      wanted=[];images.set(new Map());failed.set(new Set());
    }
    function retry(n:number){
      const next=new Set(failed());next.delete(n);failed.set(next);
      wanted=[n,...wanted.filter(v=>v!==n)];pump();
    }
    return {images,failed,show,dispose,retry};
  }
  return { chapters, available:()=>stored()||linked()||cached?.name===current()?.name,pages,physical,pageCache, supply, link, span, checkLink, linked, stored, unlink, url, aspectRatio, busy, error, open, imported, remember, forget, clear };
}
