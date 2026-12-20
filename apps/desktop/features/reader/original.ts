import { tr } from "../i18n";
import { Picker, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read, reason } from "../native";
import { pdfLimit } from "../import/pdf";

// NSH grants a File, not a durable path. Keep only the most recently used
// original for this session and verify the text at the requested physical page.
export function createOriginal(db: Notebook, current: () => Card | undefined) {
  const url = signal("");
  const error = signal("");
  const busy = signal(false);
  const aspectRatio = signal(1);
  let cached: { name: string; file: File } | null = null;
  let timer: number | undefined;
  let generation = 0;
  function clear() {
    generation++;
    clearTimeout(timer);
    db.cancelPage();
    if (url()) URL.revokeObjectURL(url());
    url.set("");
    error.set("");
    busy.set(false);
  }
  function remember(name: string, file: File) { cached = { name, file }; }
  function forget() { clear(); cached = null; }
  async function open(reselect = false) {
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
      let file = !reselect && cached?.name === card.name ? cached.file : null;
      if (!file) {
        const [picked] = await Picker.pickFiles({ multiple: false, maxSize: pdfLimit,
          filters: [{ name: tr("定位 PDF 原件"), extensions: ["pdf"] }] });
        if (token !== generation) return;
        if (!picked) { busy.set(false); return; }
        if (!picked.file || picked.size > pdfLimit) throw new Error(tr("原件不能超过 128 MiB"));
        file = picked.file;
      }
      const original = file;
      const buffer = await file.arrayBuffer();
      if (token !== generation) return;
      read(db.startPage(card.id, new Uint8Array(buffer)));
      function poll() {
        if (token !== generation) return;
        try {
          if (!read<boolean>(db.pollPage())) { timer = setTimeout(poll, 80); return; }
          remember(name, original);
          const png = db.takePage();
          const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
          aspectRatio.set(view.getUint32(16) / view.getUint32(20));
          url.set(URL.createObjectURL(new Blob([png], { type: "image/png" })));
          busy.set(false);
        } catch (e) { failed(e); }
      }
      poll();
    } catch (e) { failed(e); }
  }
  return { url, aspectRatio, busy, error, open, remember, forget, clear };
}
