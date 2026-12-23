import { tr } from "../i18n";
import { signal } from "nsh";
import type {PreferencesStore} from "../settings/preferences";
import type {EventLog} from "./log";
import { createDav } from "./dav";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";

export function createTransfer(db: Notebook,prefs:PreferencesStore,log:EventLog, host: {
  refreshing: () => boolean;
  notify: (text: string) => void; flash: (text: string) => void;
  guard: (run: () => void) => void;
}, restored?:(path:string,open:boolean)=>Promise<void>) {
  const { notify, flash, refreshing, guard } = host;
  const dav = createDav(db,prefs,log,flash,restored);
  const usage = signal({saved:0,cached:0,count:0,limit:256});
  function inspect(limit = -1) {
    guard(() => usage.set(read<ReturnType<typeof usage>>(db.imageUsage(limit))));
  }
  function record(op:"snapshot"|"complete",run:()=>string) {
    const start=Date.now();
    try { const path=read<string>(run());log.add(op,"ok",0,start);return path; }
    catch(e){log.error(op,e,start);throw e;}
  }
  function complete() {
    guard(() => notify(tr("已创建含插图的独立知识库，可通过更改位置打开。") + "\n\n" + record("complete",()=>db.completeBackup())));
  }
  function backup() {
    guard(() => notify(tr("已创建本地数据库快照\n\n") + record("snapshot",()=>db.backup())));
  }
  return {
    clear:dav.clear, usage, inspect, complete, directory: db.storagePath(), dav,
    busy: () => refreshing() || dav.busy(), backup,
  };
}
