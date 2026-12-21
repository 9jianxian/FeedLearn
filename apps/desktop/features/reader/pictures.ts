import { Picker, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import { tr } from "../i18n";
import { createViewer } from "./PictureViewer";

type Block = { saved?: boolean; cached?: boolean; pdf?: boolean; text?: string; alt?: string; src?: string; host?: string; local?: boolean;
  mermaid?: string; alert?: string };
type Size = { width: number; height: number; mime: string };
type Photo = Size & { url: string };
type Diagram = Size & { svg: string };
const limit = 8 * 1024 * 1024;

export function createPictures(db: Notebook, link: (name: string) => Promise<string | undefined>) {
  const blocks = signal<Block[]>([]);
  const images = signal(new Map<number, Photo>());
  const busy = signal(-1);
  const error = signal<{ index: number; text: string } | null>(null);
  const viewer = createViewer();
  const diagrams = signal(new Map<number, Photo>());
  const diagramBusy = signal(-1);
  const diagramFailed = signal(new Set<number>());
  const caching = signal(false);
  const status = signal("");
  let generation = 0, card = 0, name = "";
  let queue: number[] = [];
  let failedCount = 0;
  let timer: number | undefined;

  function clear() {
    generation++;
    caching.set(false); status.set(""); queue = []; card = 0;
    diagrams.set(new Map()); diagramBusy.set(-1); diagramFailed.set(new Set()); viewer.close();
    clearTimeout(timer);
    db.cancelPicture();
    for (const photo of images().values()) URL.revokeObjectURL(photo.url);
    images.set(new Map());
    blocks.set([]);
    busy.set(-1);
    error.set(null);
  }
  function prepare(id: number, doc: string, text: string, summary = false) {
    clear();
    const rich = /\.(md|markdown)$/i.test(doc)
      && (text.includes("![") || /(?:^|\n) {0,3}(?:```|~~~)\s*mermaid\b/i.test(text)
        || /(?:^|\n) {0,3}> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(text));
    if (!rich && !text.includes("![") && !db.hasFigures(id)) {
      if (!summary) blocks.set([{text}]);
      return;
    }
    const items = read<Block[]>(db.pictureBlocks(id));
    if (!items.some(b => b.src || b.mermaid || b.alert)) { if (!summary) blocks.set([{text}]); return; }
    card = id;
    name = doc;
    blocks.set(items);
    queue = items.map((b,i) => b.saved || b.cached || b.pdf ? i : -1).filter(i => i >= 0).slice(0, summary ? 1 : 8);
    if (queue.length) advance();
    nextDiagram(generation, summary ? 3 : 32);
  }
  function nextDiagram(token: number, remaining: number) {
    if (token !== generation || remaining <= 0 || diagramBusy() !== -1) return;
    const index = blocks().findIndex((b, i) => b.mermaid !== undefined && !diagrams().has(i) && !diagramFailed().has(i));
    if (index < 0) return;
    if (!db.startDiagram(blocks()[index].mermaid!)) {
      // A renderer for the previous card is still finishing. Drain its result
      // once it is ready; never drop the new card's pending diagram.
      timer = setTimeout(() => {
        if (token !== generation) return;
        try { read<Diagram | false | null>(db.pollDiagram()); } catch {}
        nextDiagram(token, remaining);
      }, 70);
      return;
    }
    diagramBusy.set(index);
    const poll = () => {
      if (token !== generation) return;
      try {
        const value = read<Diagram | false | null>(db.pollDiagram());
        if (value === null) { timer = setTimeout(poll, 70); return; }
        if (value) {
          const next = new Map(diagrams());
          next.set(index, { width: value.width, height: value.height, mime: "image/svg+xml",
            url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(value.svg) });
          diagrams.set(next);
        } else {
          const failed = new Set(diagramFailed()); failed.add(index); diagramFailed.set(failed);
        }
        diagramBusy.set(-1);
        nextDiagram(token, remaining - 1);
      } catch {
        const failed = new Set(diagramFailed()); failed.add(index); diagramFailed.set(failed);
        diagramBusy.set(-1); nextDiagram(token, remaining - 1);
      }
    };
    poll();
  }
  function openPicture(index: number) {
    const photo = images().get(index);
    if (photo) viewer.open({ ...photo, title: blocks()[index]?.alt || tr("图片查看器") });
  }
  function openDiagram(index: number) {
    const photo = diagrams().get(index);
    if (photo) viewer.open({ ...photo, title: "Mermaid" });
  }
  function advance() {
    const next = queue.shift();
    if (next !== undefined) void load(next, caching() ? "load" : "offline");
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
    const token = generation;
    busy.set(index);
    error.set(null);
    function finish(size: Size, bytes: Uint8Array) {
      const next = new Map(images());
      // Keep only a bounded set of decoded images for this card.
      let pixels = size.width * size.height;
      for (const photo of next.values()) pixels += photo.width * photo.height;
      for (const [key, photo] of next) {
        if (next.size < 8 && pixels <= 32_000_000) break;
        pixels -= photo.width * photo.height;
        URL.revokeObjectURL(photo.url);
        next.delete(key);
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: size.mime }));
      next.set(index, { ...size, url });
      images.set(next);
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
        if (result === false) { busy.set(-1); return; }
        finish(result, db.takePicture());
      } catch (e) { fail(e); }
    }
    try {
      if (mode === "file") {
        const [file] = await Picker.pickFiles({ multiple: false, maxSize: limit,
          filters: [{ name: tr("本地图片"), extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
        if (token !== generation) return;
        if (!file) { busy.set(-1); return; }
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
  return { clear, prepare, blocks, images, load, busy, error, failed, pin, cache, caching, status,
    viewer, openPicture, openDiagram, diagrams, diagramBusy, diagramFailed,
    active: (id?: number) => blocks().length > 0 && id === card };
}
