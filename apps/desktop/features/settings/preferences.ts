import { Storage } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";

export function preferences(db: Notebook) {
  const restricted=db.restrictedStorage();
  async function getItem(key:string) {
    if (!restricted) return Storage.getItem(key);
    const saved=read<string|null>(db.deviceSetting(key,false,""));
    // Inherit display choices once. Never import another environment's file permissions.
    if (saved===null && ["feedlearn.desktop.v1","feedlearn.appearance.v1","feedlearn.markdown.level"].includes(key))
      return Storage.getItem(key).catch(()=>null);
    return saved || null;
  }
  async function setItem(key:string,value:string) {
    if (!restricted) return Storage.setItem(key,value);
    read(db.deviceSetting(key,true,value));
  }
  async function removeItem(key:string) {
    if (!restricted) return Storage.removeItem(key);
    read(db.deviceSetting(key,true,""));
  }
  return {getItem,setItem,removeItem,restricted};
}
export type PreferencesStore=ReturnType<typeof preferences>;
