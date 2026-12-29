import {readingBudget} from "./resources";
import { Picker, signal, type Point } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import { tr } from "../i18n";
import { createViewer } from "./PictureViewer";

type Block = { saved?: boolean; cached?: boolean; pdf?: boolean; text?: string; alt?: string; src?: string; host?: string; local?: boolean;
  width?:number; percent?:number; zoom?:number;
  details?: string; open?:boolean; until?:number; link?:string; mermaid?: string; alert?: "Note"|"Tip"|"Important"|"Warning"|"Caution" };
type Size = { width: number; height: number; mime: string };
type Photo = Size & { url: string; blob?:Blob };
type Diagram = Size & { svg: string };
const limit = 8 * 1024 * 1024;
const previewBlocks = 3;
export function richMarkdown(doc: string, text: string) {
  return /\.(md|markdown)$/i.test(doc) &&
    (text.includes("![") || /<(?:details|img)\b/i.test(text) || /(?:`{3,}|~{3,})[ \t]*(?:mermaid|math)\b/i.test(text)
      || />[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(text));
}

// Resolve the same text block boundaries for both the reader and review.
export function textBlocks(db:Notebook,id:number,doc:string,text:string,rss:boolean,preview=false){
  if(!rss&&!richMarkdown(doc,text)&&!text.includes("![")&&!db.hasFigures(id))return null;
  const items=read<Block[]>(db.pictureBlocks(id,rss&&preview));
  return rss||items.some(b=>b.src||b.mermaid||b.alert||b.until||b.text?.startsWith("$$"))?items:null;
}

export function createPictures(db: Notebook, link: (name: string) => Promise<string | undefined>, openWeb:(url:string)=>Promise<boolean>, phone=false,budget=()=>readingBudget(phone)) {
  const blocks = signal<Block[]>([]);
  const zoomTip=signal<{owner:object;point:Point}|null>(null);
  const closed = signal(new Set<number>());
  function toggle(index:number) {
    const next = new Set(closed());
    if (next.has(index)) next.delete(index); else next.add(index);
    closed.set(next);
    if(!caching()) scheduleImages();
  }
  function visible(preview:boolean) {
    const list=blocks(), shown=[];
    for(let i=0;i<list.length && (!preview || shown.length<previewBlocks);i++) {
      const block=list[i];
      shown.push({block,index:i});
      if(block.until && closed().has(i)) i=block.until-1;
    }
    return shown;
  }
  function children(preview:boolean,start:number,end:number) {
    let next=start;
    return visible(preview).filter(({block,index})=>{
      if(index<next || index>=end) return false;
      next=block.until ?? index+1;
      return true;
    });
  }
  async function follow(index:number) {
    const target=blocks()[index]?.link, token=generation;
    if (!target) return;
    const opened=await openWeb(target);
    if (token===generation) status.set(opened?"":tr("无法打开图片链接")+" · "+target);
  }
  // Keep only layout measurements across card/book transitions. No bytes, URLs or extra reads.
  const sizes=new Map<string,{width:number;height:number}>();
  function rememberSize(key:string,size:{width:number;height:number}){
    if(!(size.width>0&&size.height>0))return;
    sizes.delete(key);
    sizes.set(key,{width:size.width,height:size.height});
    if(sizes.size>256)sizes.delete(sizes.keys().next().value!);
  }
  const dimensions=(key:string)=>sizes.get(key);
  const pending=(index:number)=>busy()===index||queue.includes(index);
  const images = signal(new Map<number, Photo>());
  const busy = signal(-1);
  const error = signal<{ index: number; text: string } | null>(null);
  const viewer = createViewer(async blob=>{
    read(db.savePicture(new Uint8Array(await blob.arrayBuffer())));
    for(;;){
      await new Promise<void>(resolve=>setTimeout(resolve,160));
      const result=read<boolean|null>(db.pollSavedPicture());
      if(result!==null)return result;
    }
  },phone);
  const diagrams = signal(new Map<number, Photo>());
  const diagramBusy = signal(-1);
  const diagramFailed = signal(new Set<number>());
  const caching = signal(false);
  const status = signal("");
  let generation = 0, card = 0, name = "";
  let queue: number[] = [];
  let preview=false, automatic=false;
  const attempted=new Set<number>();
  let failedCount = 0;
  let timer: number | undefined;
  let diagramTimer: number | undefined;
  let diagramBytes = 0;

  function clear() {
    zoomTip.set(null);
    generation++;
    attempted.clear();
    caching.set(false); status.set(""); queue = []; card = 0;
    diagrams.set(new Map()); diagramBusy.set(-1); diagramFailed.set(new Set()); viewer.close();
    clearTimeout(timer);
    clearTimeout(diagramTimer);
    diagramBytes = 0;
    db.cancelPicture();
    for (const photo of images().values()) URL.revokeObjectURL(photo.url);
    images.set(new Map());
    blocks.set([]);
    busy.set(-1);
    error.set(null);
  }
  function prepare(id: number, doc: string, text: string, summary = false, rss = false) {
    clear();
    const items=textBlocks(db,id,doc,text,rss,summary);
    if(!items){if(!summary)blocks.set([{text}]);return;}
    automatic=read<boolean>(db.autoImages(summary?-2:-1));
    card = id;
    name = doc;
    closed.set(new Set(items.flatMap((b,i)=>b.until && !b.open ? [i] : [])));
    blocks.set(items);
    preview=summary;
    scheduleImages();
    nextDiagram(generation, 0, summary ? Math.min(items.length, previewBlocks) : items.length);
  }
  function scheduleImages() {
    queue=visible(preview).filter(({block:b,index:i})=>
      !attempted.has(i) && !images().has(i) && (b.saved || b.cached || b.pdf || (automatic && b.host)))
      .map(({index})=>index).slice(0,preview?previewBlocks:automatic?64:8);
    if(busy()===-1) advance();
  }
  function rejectDiagram(index: number, url?: string) {
    if (url && diagrams().get(index)?.url !== url) return;
    const failed = new Set(diagramFailed()); failed.add(index); diagramFailed.set(failed);
    if (url) {
      const next = new Map(diagrams()); next.delete(index); diagrams.set(next);
    }
  }
  function nextDiagram(token: number, index: number, end: number) {
    if (token !== generation || diagramBusy() !== -1) return;
    while (index < end && blocks()[index].mermaid === undefined) index++;
    if (index >= end) return;
    if (!db.startDiagram(blocks()[index].mermaid!)) {
      // A renderer for the previous card is still finishing. Drain its result
      // once it is ready; never drop the new card's pending diagram.
      diagramTimer = setTimeout(() => {
        if (token !== generation) return;
        try { read<Diagram | false | null>(db.pollDiagram()); } catch {}
        nextDiagram(token, index, end);
      }, 70);
      return;
    }
    diagramBusy.set(index);
    const poll = () => {
      if (token !== generation) return;
      try {
        const value = read<Diagram | false | null>(db.pollDiagram());
        if (value === null) { diagramTimer = setTimeout(poll, 70); return; }
        if (value) {
          const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(value.svg);
          // Bound retained encoded SVGs, regardless of the number of small charts.
          if (diagramBytes + url.length <= 32 * 1024 * 1024) {
            diagramBytes += url.length;
            const next = new Map(diagrams());
            next.set(index, { width: value.width, height: value.height, mime: "image/svg+xml", url });
            diagrams.set(next);
          } else rejectDiagram(index);
        } else rejectDiagram(index);
      } catch { rejectDiagram(index); }
      diagramBusy.set(-1);
      nextDiagram(token, index + 1, end);
    };
    poll();
  }
  function gallery(){
    return Array.from(images()).sort(([a],[b])=>a-b)
      .map(([i,item])=>({...item,title:blocks()[i]?.alt||tr("图片查看器")}));
  }
  function openPicture(index: number) {
    const photo = images().get(index);
    if(!photo)return;
    const items=gallery();
    viewer.open(items.find(item=>item.url===photo.url)!,items);
  }
  function openDiagram(index: number) {
    const photo = diagrams().get(index);
    if (photo) viewer.open({ ...photo, title: "Mermaid" });
  }
  function advance() {
    const next = queue.shift();
    if (next !== undefined) void load(next, caching() || (automatic && blocks()[next]?.host) ? "load" : "offline");
    else if (caching()) {
      caching.set(false);
      status.set(failedCount ? tr("有 {0} 张未能缓存", failedCount) : tr("本篇图片已缓存"));
    }
  }
  function cache() {
    if (busy() !== -1) return;
    failedCount = 0;
    status.set("");
    caching.set(true);
    queue = blocks().map((b,i) => b.host && !b.saved && !b.cached ? i : -1).filter(i => i >= 0);
    advance();
  }
  function pin(index: number) {
    try {
      read(db.pinPicture(card, index));
      blocks.set(blocks().map((b,i) => i === index ? {...b,saved:true} : b));
    } catch (e) { failed(index, reason(e)); }
  }
  function failed(index: number, text: string) {
    const next = new Map(images());
    const old = next.get(index);
    if (old) { URL.revokeObjectURL(old.url); next.delete(index); images.set(next); }
    error.set({ index, text });
  }
  async function load(index: number, mode: "load" | "folder" | "file" | "offline") {
    if (busy() !== -1) return;
    attempted.add(index);
    const token = generation;
    busy.set(index);
    error.set(null);
    function finish(size: Size, bytes: Uint8Array) {
      const next = new Map(images());
      // Keep only a bounded set of decoded images for this card.
      let pixels = size.width * size.height;
      for (const photo of next.values()) pixels += photo.width * photo.height;
      for (const [key, photo] of next) {
        if (next.size < (automatic ? (phone?budget().photos:64) : 8) && pixels <= (phone?budget().pixels:32_000_000)) break;
        if(viewer.photo()?.url===photo.url)continue;
        pixels -= photo.width * photo.height;
        URL.revokeObjectURL(photo.url);
        next.delete(key);
      }
      const blob=new Blob([bytes],{type:size.mime});
      const url=URL.createObjectURL(blob);
      rememberSize(card+"/"+index,size);
      next.set(index, { ...size, url,blob });
      images.set(next);
      if(viewer.photo()?.blob)viewer.gallery.set(gallery());
      busy.set(-1);
      if (blocks()[index]?.host && !blocks()[index]?.saved) {
        const cached = db.isCached(card,index);
        if (!cached && caching()) failedCount++;
        blocks.set(blocks().map((b,i) => i === index ? {...b,cached} : b));
      }
      advance();
    }
    function fail(e: unknown) { busy.set(-1); failedCount++; failed(index, reason(e)); advance(); }
    function poll() {
      if (token !== generation) return;
      try {
        const result = read<Size | false | null>(db.pollPicture());
        if (result === null) { timer = setTimeout(poll, 80); return; }
        if (result === false) { busy.set(-1); if(caching())failedCount++; advance(); return; }
        finish(result, db.takePicture());
      } catch (e) { fail(e); }
    }
    try {
      if (mode === "file") {
        const [file] = await Picker.pickFiles({ multiple: false, maxSize: limit,
          filters: [{ name: tr("本地图片"), extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
        if (token !== generation) return;
        if (!file) { busy.set(-1); advance(); return; }
        if (!file.file || file.size > limit) throw new Error(tr("图片读取失败或超过 8 MiB"));
        const bytes = new Uint8Array(await file.file.arrayBuffer());
        if (token === generation) finish(read<Size>(db.inspectPicture(bytes)), bytes);
      } else {
        const path = blocks()[index]?.pdf && !blocks()[index].saved ? await link(name) : undefined;
        if (token !== generation) return;
        read(db.loadPicture(card, index, mode === "folder", path ?? "", mode === "offline"));
        poll();
      }
    } catch (e) { if (token === generation) fail(e); }
  }
  return { clear, prepare, dimensions,rememberSize,pending,blocks, children, closed, toggle, follow, images, load, busy, error, failed, pin, cache, caching, status,
    touch:phone,zoomTip,viewer, openPicture, openDiagram, diagrams, diagramBusy, diagramFailed, rejectDiagram,
    active: (id?: number) => blocks().length > 0 && id === card };
}
