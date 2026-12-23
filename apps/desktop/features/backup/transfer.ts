import { tr } from "../i18n";
import { signal } from "nsh";
import type {PreferencesStore} from "../settings/preferences";
import type {EventLog} from "./log";
import { createImageCache } from "../settings/imageCache";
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
  const usage = signal({saved:0,cached:0,limit:256});
  const busy = () => refreshing() || dav.busy();
  const imageCache = createImageCache(db,inspect,log);
  const locked = () => busy() || imageCache.busy() || !!dav.preview();
  function inspect() {
    guard(() => usage.set(read<ReturnType<typeof usage>>(db.imageUsage(-1))));
  }
  function inspectStorage(){
    inspect();
    dav.inspectFiles();
  }
  function manageCache(limit:number|"clear",inStorage:boolean){
    if(locked())return;
    if(limit!=="clear"&&(!Number.isInteger(limit)||limit<0||limit>2147483647))return;
    const event=limit==="clear"?"clearImages":"cacheLimit";
    guard(()=>{
      try {
        if(limit==="clear"){
          read(db.clearImageCache());
          inspect();
        } else usage.set(read<ReturnType<typeof usage>>(db.imageUsage(limit)));
        imageCache.reset();
        log.add(event,"ok",limit==="clear"?0:limit);
      } catch(e){
        inspect();
        log.error(event,e);
        throw e;
      } finally {
        if(inStorage)dav.inspectFiles();
      }
    });
  }
  function discardTrash(ids:number[]){
    if(locked()||!ids.length)return;
    guard(()=>{
      try{
        read(db.discardTrash(JSON.stringify(ids)));
        log.add("discardTrash","ok",ids.length);
      } catch(e){
        log.error("discardTrash",e);
        throw e;
      } finally {dav.inspectFiles();}
    });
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
    clear:dav.clear, usage, imageCache, locked, inspectStorage, manageCache, discardTrash, complete, directory: db.storagePath(), dav,
    busy, backup,
  };
}
