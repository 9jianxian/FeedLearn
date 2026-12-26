import { pdfLinks } from "./linked";
import type { PreferencesStore } from "../settings/preferences";
import { tr } from "../i18n";
import { Picker, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read, reason } from "../native";
import { pdfLimit } from "../import/pdf";

// Windows keeps verified paths with the library. Virtual and mobile files can lack a stable path.
export function createOriginal(db: Notebook, current: () => Card | undefined,storage:PreferencesStore,
  position:{page:(n:number)=>void;lastPage:()=>number},publish?:(offset:number)=>void) {
  const links = pdfLinks(db.storagePath(),storage);
  const source=<T,>(action:string,name:string,value="")=>read<T>(db.noteSource(action,name,value));
  // A null result means the desktop picker can remember a new location.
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
  const aspectRatio = signal(1);
  const size=signal({width:0,height:0});
  const offset = signal(0);
  const span = () => {
    const match = /^PDF · 第 (\d+)–(\d+) 页 · 章节(?: \/ |$)/.exec(current()?.trail ?? "");
    return match ? { first: Number(match[1]), last: Number(match[2]) } : null;
  };
  let cached: { name: string; file: File } | null = null;
  let timer: number | undefined;
  let generation = 0;
  function clear() {
    generation++;
    offset.set(0);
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
  async function unlink() {
    const card = current();
    if (!card || busy()) return;
    const token = generation;
    busy.set(true);
    try {
      await links.remove(new Set([card.name]));
      source("pdfUnlink",card.name);
      if(cached?.name===card.name)cached=null;
      if (token === generation) linked.set(false);
    } catch { if (token === generation) error.set(tr("无法保存原件关联")); }
    finally { if (token === generation) busy.set(false); }
  }
  async function checkLink() {
    const card = current();
    if (!card) return;
    const token = generation;
    linked.set(false);
    stored.set(db.hasPdfCopy(card.id));
    if(stored())return;
    try {
      const path = await link(card.name);
      if (token === generation && current()?.id === card.id) linked.set(!!path);
    } catch(e) {
      if(token===generation && current()?.id===card.id)error.set(reason(e));
    }
  }
  async function open(associate = false, pageOffset = position.lastPage()) {
    const range=span();
    if(!range || pageOffset>range.last-range.first)pageOffset=0;
    const card = current();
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
      const useCopy = !associate && db.hasPdfCopy(card.id);
      let file = !useCopy && cached?.name === card.name ? cached.file : null;
      const resolved = associate ? "" : file || useCopy ? undefined : await location(name);
      const path = resolved===null ? "" : resolved;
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
      if (useCopy) read(db.storedPage(card.id, pageOffset));
      else if (path !== undefined) read(db.linkedPage(card.id, path, pageOffset));
      else if (file) {
        const buffer = await file.arrayBuffer();
        if (token !== generation) return;
        read(db.startPage(card.id, new Uint8Array(buffer), pageOffset));
      }
      function poll() {
        if (token !== generation) return;
        try {
          const result = read<null | false | { path: string | null }>(db.pollPage());
          if (result === null) { timer = setTimeout(poll, 80); return; }
          if (result === false) { busy.set(false); return; }
          if (result.path) {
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
          offset.set(pageOffset);
          position.page(pageOffset);publish?.(pageOffset);
          size.set({width:view.getUint32(16),height:view.getUint32(20)});
          aspectRatio.set(size().width / size().height);
          url.set(URL.createObjectURL(new Blob([png], { type: "image/png" })));
          busy.set(false);
        } catch (e) { failed(e); }
      }
      poll();
    } catch (e) { failed(e); }
  }
  async function supply(name: string) {
    const path = await link(name);
    return {path, file: cached?.name === name ? cached.file : null};
  }
  return { size, supply, link, span, offset, checkLink, linked, stored, unlink, url, aspectRatio, busy, error, open, imported, remember, forget, clear };
}
