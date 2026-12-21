import { tr } from "../i18n";
import { signal, Picker } from "nsh";
import { createDav, type ImportInfo } from "./dav";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

export function createTransfer(db: Notebook, host: {
  open: () => void; active: () => boolean; refreshing: () => boolean;
  notify: (text: string) => void; flash: (text: string) => void;
  guard: (run: () => void) => void; restored: (path: string) => void;
}) {
  const { notify, flash, refreshing, guard } = host;
  const importInfo = signal<ImportInfo | null>(null);
  const dav = createDav(db, info => importInfo.set(info), flash);
  let generation = 0;
  function clear() {
    generation++;
    if (dav.visible()) dav.clear();
    if (importInfo()) db.discardJson();
    importInfo.set(null);
  }
  async function pickJson() {
    if (!host.active() || refreshing() || dav.busy()) return;
    const token = ++generation;
    const current = () => token === generation && host.active() && !dav.visible() && !dav.busy();
    try {
      const [file] = await Picker.pickFiles({
        multiple: false, maxSize: 64 * 1024 * 1024,
        filters: [{ name: tr("FeedLearn 迁移包"), extensions: ["json"] }],
      });
      if (!file || !current()) return;
      if (!file.file) throw new Error(tr("请选择 64 MiB 以内的 JSON 迁移包"));
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.file.arrayBuffer());
      if (current()) importInfo.set(read<ImportInfo>(db.previewJson(text)));
    } catch (e) { if (current()) notify(reason(e)); }
  }
  function restoreJson() {
    if (!importInfo() || refreshing()) return;
    guard(() => {
      const path = read<string>(db.restoreJson());
      host.restored(path);
    });
  }
  const usage = signal({saved:0,cached:0,count:0,limit:256});
  function inspect(limit = -1) {
    if (db.storagePath()) guard(() => usage.set(read<ReturnType<typeof usage>>(db.imageUsage(limit))));
  }
  function complete() {
    guard(() => notify(tr("已创建含插图的独立知识库，可通过更改位置打开。") + "\n\n" + read<string>(db.completeBackup())));
  }
  function backup() {
    guard(() => notify(tr("已创建本地数据库快照\n\n") + read<string>(db.backup())));
  }
  return {
    clear, usage, inspect, complete, open: () => { host.open(); inspect(); }, directory: db.storagePath(),
    info: importInfo, pick: pickJson, restore: restoreJson, dav,
    busy: () => refreshing() || dav.busy(),
    copy: () => guard(() => notify(tr("已另存为独立知识库，当前库保持不变\n\n") + read<string>(db.saveImportCopy()))),
    cancel: () => { db.discardJson(); importInfo.set(null); },
    exportFile: () => guard(() => notify(tr("已导出 JSON 迁移包，请妥善保管\n\n") + read<string>(db.exportJson()))),
    backup,
  };
}
