import { Picker, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import { tr } from "../i18n";

type Block = { text?: string; alt?: string; src?: string; host?: string; local?: boolean };
type Size = { width: number; height: number; mime: string };
type Photo = Size & { url: string };
const limit = 8 * 1024 * 1024;

export function createPictures(db: Notebook) {
  const blocks = signal<Block[]>([]);
  const images = signal(new Map<number, Photo>());
  const busy = signal(-1);
  const error = signal<{ index: number; text: string } | null>(null);
  let generation = 0, card = 0;
  let timer: number | undefined;

  function clear() {
    generation++;
    clearTimeout(timer);
    db.cancelPicture();
    for (const photo of images().values()) URL.revokeObjectURL(photo.url);
    images.set(new Map());
    blocks.set([]);
    busy.set(-1);
    error.set(null);
  }
  function prepare(id: number, text: string) {
    card = id;
    blocks.set(text.includes("![") ? read<Block[]>(db.pictureBlocks(id)) : [{ text }]);
  }
  function failed(index: number, text: string) {
    const next = new Map(images());
    const old = next.get(index);
    if (old) { URL.revokeObjectURL(old.url); next.delete(index); images.set(next); }
    error.set({ index, text });
  }
  async function load(index: number, mode: "load" | "folder" | "file") {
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
    }
    function fail(e: unknown) { busy.set(-1); failed(index, reason(e)); }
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
        read(db.startPicture(card, index, mode === "folder"));
        poll();
      }
    } catch (e) { if (token === generation) fail(e); }
  }
  return { clear, prepare, blocks, images, load, busy, error, failed };
}
