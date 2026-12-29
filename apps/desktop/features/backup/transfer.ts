import {local as t} from "../i18n";
import { signal } from "nsh";
import type {PreferencesStore} from "../settings/preferences";
import type {EventLog} from "./log";
import { createImageCache } from "../settings/imageCache";
import { createDav } from "./dav";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

export function createTransfer(db: Notebook,prefs:PreferencesStore,log:EventLog, host: {
  recovered:()=>void;
  refreshing: () => boolean;
  flash: (text: string,warning?:boolean) => void;
}, restored?:(path:string,open:boolean)=>Promise<void>) {
  const { flash, refreshing } = host;
  const dav = createDav(db,prefs,log,flash,restored,host.recovered);
  const usage = signal({saved:0,cached:0,limit:256});
  const busy = () => refreshing() || dav.busy();
  const imageCache = createImageCache(db,inspect,log);
  const locked = () => busy() || imageCache.busy() || !!dav.preview();
  const storageError=signal("");
  function inspect() {
    try {
      usage.set(read<ReturnType<typeof usage>>(db.imageUsage(-1)));
      storageError.set("");
    } catch(e) {
      storageError.set(reason(e));
      log.error("images",e);
    }
  }
  function inspectStorage(){
    inspect();
    dav.inspectFiles();
  }
  function manageCache(limit:number|"clear"){
    if(locked())return;
    if(limit!=="clear"&&(!Number.isInteger(limit)||limit<0||limit>2147483647))return;
    const event=limit==="clear"?"clearImages":"cacheLimit";
    storageError.set("");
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
      storageError.set(reason(e));
    } finally {
      dav.inspectFiles();
    }
  }
  function discardTrash(ids:number[]){
    if(locked()||!ids.length)return;
    storageError.set("");
    try{
      read(db.discardTrash(JSON.stringify(ids)));
      log.add("discardTrash","ok",ids.length);
    } catch(e){
      log.error("discardTrash",e);
      storageError.set(reason(e));
    } finally {dav.inspectFiles();}
  }
  const localResult=signal<{kind:"snapshot"|"complete";path:string;error:string}|null>(null);
  const saving=signal(""),folderError=signal("");
  function showLocalFolder(){
    if(!localResult()?.path||dav.phone)return;
    folderError.set("");
    try{
      const host=db as Notebook&{showBackupFolder?:()=>string};
      if(!host.showBackupFolder)throw Error(t("请复制路径，在资源管理器中打开","Copy the path and open it in Explorer"));
      read(host.showBackupFolder());
    }catch(e){folderError.set(reason(e));}
  }
  function saveLocal(kind:"snapshot"|"complete"){
    if(locked()||saving()===kind)return;
    folderError.set("");
    const start=Date.now();
    try {
      const path=read<string>(kind==="complete"?db.completeBackup():db.backup());
      saving.set(kind);
      setTimeout(()=>{if(saving()===kind)saving.set("");},900);
      localResult.set({kind,path,error:""});
      log.add(kind,"ok",0,start);
    } catch(e){
      localResult.set({kind,path:"",error:reason(e)});
      log.error(kind,e,start);
    }
  }
  return {
    clear(){localResult.set(null);storageError.set("");dav.clear();},
    usage, imageCache, locked, storageError, inspectStorage, manageCache, discardTrash,
    directory:db.storagePath(), dav, busy, localResult, saveLocal, saving,showLocalFolder,folderError,
  };
}
