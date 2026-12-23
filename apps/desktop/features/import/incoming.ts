import {readFile,stat} from "fs/promises";
import {local as t} from "../i18n";

// Only the local drive named in a Windows drop. Never follow a web or UNC URL.
export function droppedPath(uri:string){
  if(!/^file:\/\/\/[a-z]:\//i.test(uri)||/[?#\\]|%2f|%5c/i.test(uri))return "";
  try{
    const path=decodeURIComponent(uri.slice(8));
    if(/[\x00-\x1f:]/.test(path.slice(2))||path.split("/").some(part=>part===".."||part==="."))return "";
    return path.replace(/\//g,"\\");
  }catch{return "";}
}
export function sharedName(subject:string){
  const clean=subject.replace(/[\x00-\x1f\\/:*?"<>|]/g," ").trim().replace(/^\.+|\.+$/g,"").slice(0,80);
  return (clean||t("分享的文字","Shared text"))+"-"+Date.now()+".txt";
}
export const unsupported=()=>t("请选择一份 Markdown、TXT 或 PDF 文件","Choose one Markdown, TXT or PDF file");
export async function incomingFile(path:string,phone:boolean){
  if(!path||phone&&!path.includes("/nsh-shared-files/"))throw new Error(unsupported());
  // NSH restricts desktop reads to the actual drop and mobile reads to its share cache.
  const info=await stat(path);
  if(!phone&&info.isDirectory())return null;
  const name=path.split(/[\\/]/).pop()??"";
  if(!info.isFile()||!/^.+\.(md|markdown|txt|pdf)$/i.test(name))throw new Error(unsupported());
  if(/\.pdf$/i.test(name)){
    if(info.size>64*1024*1024)throw new Error(t("超过 64 MiB 的 PDF 请用「导入文件」选择","Use Import file for PDFs over 64 MiB"));
  }else if(info.size>5*1024*1024)throw new Error(t("笔记不能超过 5 MiB","Notes must be 5 MiB or smaller"));
  const file=new File([await readFile(path)],name);
  return {file,name,size:file.size};
}
