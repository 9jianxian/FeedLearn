import {Clipboard,signal} from "nsh";
import {TextView} from "nsh/base";
import type {Notebook} from "feedlearn-native";
import type {Card} from "../../reader";
import {read} from "../native";
import {local as t,tr} from "../i18n";

type Selection={card:number;anchor:string;start:number;quote:string};
type Check=Omit<Selection,"card">&{revision:number;id:number};
export type Metadata={fields?:Record<string,string>;refs?:string;footnotes?:Record<string,string>};
export type Info={meta?:Metadata;imported?:number;modified?:number;updated?:number;link?:string;pages?:[number,number];revision:number;checks:Check[]};
type ContextHost={
  noteContext:(id:number)=>string;
  sourceModified:(name:string)=>string;
  checkPassage:(id:number,revision:number,block:string,start:number,quote:string,remove:boolean)=>string;
};
export type NoteLink={kind:"footnote"|"wiki"|"relative";target:string};
type Panel={id:number;kind:"source"|"copy"|"footnote"|"link";choices?:Card[];note?:string;point?:()=>{x:number;y:number}};
const empty:Info={revision:0,checks:[]};
const ext=/\.(?:md|markdown|txt|pdf)$/i;
const slug=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,"-");
const leaf=(s:string)=>s.split(/[\\/]/).pop()??"";

type Location=(name:string)=>string|undefined;
const drive=/^[a-z]:\//i;
const stem=(path:string,withExtension:boolean)=>withExtension?path:path.replace(ext,"");
const directory=(path:string)=>path.slice(0,Math.max(0,path.lastIndexOf("/")+1));

// Purely lexical. Only already indexed notes may supply a source address.
// File URIs never go through the system URL handler or a filesystem probe.
export function noteAddress(raw:string,wiki=false){
  if(!raw||raw.length>4096)return;
  const hash=raw.indexOf("#");
  let path=hash<0?raw:raw.slice(0,hash),anchor=hash<0?"":raw.slice(hash+1);
  try{path=decodeURIComponent(path).trim().replace(/\\/g,"/");anchor=decodeURIComponent(anchor).trim();}catch{return;}
  if(/[\x00-\x1f\x7f?]/.test(path)||!path&&!anchor)return;
  if(/^file:/i.test(path)){
    if(!/^file:(?:\/\/(?:localhost)?)?\/(?!\/)/i.test(path))return;
    path=path.replace(/^file:(?:\/\/(?:localhost)?)?/i,"").replace(/^\/(?=[a-z]:\/)/i,"");
  }
  if(path.startsWith("//")||path.endsWith("/")||path.slice(drive.test(path)?2:0).includes(":"))return;
  if(!wiki&&path&&!ext.test(path))return;
  if(path&&/^(?:\.|\.\.)$/.test(leaf(path)))return;
  return {path,anchor,absolute:drive.test(path)||path.startsWith("/")};
}

function normalize(input:string){
  const path=input.replace(/\\/g,"/").replace(/^\/sdcard\//,"/storage/emulated/0/");
  const windows=drive.test(path);
  const prefix=windows?path.slice(0,3):path.startsWith("/")?"/":"";
  const parts:string[]=[];
  for(const part of path.slice(prefix.length).split("/")){
    if(part===".."){if(!parts.length)return;parts.pop();}
    else if(part&&part!==".")parts.push(part);
  }
  const joined=prefix+parts.join("/");
  return windows?joined.toLowerCase():joined;
}

// A long document may contain many links. Group once per immutable library
// snapshot, then look up only the documents with a matching file name.
const linkIndex=new WeakMap<Card[],Map<string,Card[]>>();
function candidates(all:Card[],filename:string){
  let index=linkIndex.get(all);
  if(!index){
    index=new Map<string,Card[]>();
    let previous="",key="";
    for(const card of all){
      if(card.rss||card.dismissed)continue;
      if(previous!==card.name){
        previous=card.name;
        key=stem(leaf(previous),false).toLowerCase();
      }
      const group=index.get(key);
      if(group)group.push(card);
      else index.set(key,[card]);
    }
    linkIndex.set(all,index);
  }
  return index.get(stem(leaf(filename),false).toLowerCase())??[];
}

export function linkTargets(from:Card,raw:string,all:Card[],wiki=false,location?:Location,body?:(card:Card)=>string):Card[]{
  const address=noteAddress(raw,wiki);
  if(!address||from.rss)return [];
  const {path,anchor,absolute}=address;
  const withExtension=ext.test(path);
  const wikiName=wiki&&!absolute&&!path.includes("/");
  const qualified=wiki&&!absolute&&!wikiName&&!path.startsWith("./")&&!path.startsWith("../");
  const wanted=leaf(path).toLowerCase();
  const byName=new Map<string,Card[]>();
  for(const card of candidates(all,path||from.name)){
    if(path?stem(leaf(card.name),withExtension).toLowerCase()!==wanted:card.name!==from.name)continue;
    const rows=byName.get(card.name);
    if(!rows)byName.set(card.name,[card]);
    else if(anchor)rows.push(card);
  }
  if(!byName.size)return [];
  let matches=[...byName.keys()];
  if(path){
    const paths=new Map<string,string|undefined>();
    function source(name:string){
      if(!paths.has(name)){
        const raw=location?.(name)?.replace(/\\/g,"/");
        paths.set(name,raw&&(drive.test(raw)||raw.startsWith("/"))?normalize(raw):undefined);
      }
      return paths.get(name);
    }
    const base=absolute?undefined:source(from.name);
    const physical=absolute?normalize(path):base?normalize(directory(base)+path):undefined;
    const logical=absolute?undefined:normalize(directory(from.name)+path);
    const local=matches.filter(name=>{
      const target=source(name);
      if(absolute||base&&target)return !!target&&physical!==undefined&&stem(target,withExtension)===physical;
      return !!logical&&stem(name,withExtension).toLowerCase()===logical.toLowerCase();
    });
    if(local.length)matches=local;
    else if(qualified){
      const key=normalize(path)?.toLowerCase();
      matches=key?matches.filter(name=>{
        const v=stem(name,withExtension).toLowerCase();
        return v===key||v.endsWith("/"+key);
      }):[];
    }else if(!wikiName){
      return [];
    }
  }
  // Resolve the document before its heading. A missing heading in the local
  // note must not silently redirect to a different note of the same name.
  const heading=slug(anchor);
  return matches.flatMap(name=>{
    const rows=byName.get(name)!;
    const direct=rows.filter(c=>!anchor||slug(c.title)===heading);
    // A short note can keep its subheadings inside its only card. Read the
    // indexed body only on an anchor miss, after the path has been resolved.
    if(direct.length||!body||rows.length!==1||rows[0].trail||!/\.(md|markdown)$/i.test(name))return direct;
    try{
      const text=body(rows[0]);
      if(!/[#=-]/.test(text))return [];
      const doc=TextView.parse(text,{images:false,links:true,html:true,math:true});
      return doc.blocks.some(b=>b.type==="heading"&&slug(TextView.plainText({blocks:[b]}))===heading)?rows:[];
    }catch{return [];}
  });
}

export function citation(c:Card,info:Info,value:string,markdown:boolean){
  const file=(c.rss?c.name:leaf(c.name).replace(ext,"")).trim();
  const page=info.pages;
  const chapter=c.title===file?"":c.title;
  const source=["《"+file+"》",chapter,page?"第 "+page[0]+(page[1]!==page[0]?"–"+page[1]:"")+" 页":""].filter(Boolean).join(" · ");
  let url="";
  if(c.rss&&info.link)try{
    const u=new URL(info.link);
    if(/^https?:$/.test(u.protocol)&&u.hostname&&!u.username&&!u.password)url=u.toString();
  }catch{}
  const credit="——"+(markdown?source.replace(/([\\\x60*_[\]<>])/g,"\\$1"):source)+(url?" "+(markdown?"<"+url+">":url):"");
  const text=value.trimEnd()+"\n\n"+credit;
  return markdown?text.split(/\r?\n/).map(line=>line?"> "+line:">").join("\n"):text;
}

export function createNoteContext(db:Notebook,cards:()=>Card[],byId:()=>Map<number,Card>,jump:(c:Card)=>void,
  flash:(message:string,failed?:boolean)=>void,dirty:()=>void,plain:(raw:string)=>string){
  const host=db as unknown as ContextHost;
  const book:{cursor?:{id:number;pct:number};restore?:{id:number;pct:number}}={};
  const panel=signal<Panel|null>(null),revision=signal(0);
  const cache=new Map<number,Info>();
  let index:Card[]|undefined;
  function info(id:number):Info{
    revision();
    if(!id)return empty;
    if(index!==cards()){cache.clear();index=cards();}
    const saved=cache.get(id);
    if(saved)return saved;
    let data=empty;
    try{
      const value=read<Info>(host.noteContext(id));
      if(value?.revision&&Array.isArray(value.checks))data=value;
    }catch{}
    if(cache.size>=16)cache.delete(cache.keys().next().value!);
    cache.set(id,data);
    return data;
  }
  function modified(c:Card){
    if(!c.rss&&!c.sample)try{
      const live=read<number|null>(host.sourceModified(c.name));
      if(typeof live==="number"&&live>0)return live;
    }catch{}
    return info(c.id).modified;
  }
  const pending=(id:number)=>info(id).checks.length>0;
  const find=(m:Selection)=>info(m.card).checks.find(v=>v.anchor===m.anchor&&v.start===m.start&&v.quote===m.quote);
  function check(m:Selection,remove=!!find(m)){
    const data=info(m.card);
    try{
      if(!data.revision)throw new Error();
      read(host.checkPassage(m.card,data.revision,m.anchor,m.start,m.quote,remove));
      cache.delete(m.card);revision.set(revision()+1);dirty();
      flash(remove?t("已核实","Verified"):t("已标记需要核实","Marked for review"));
    }catch{
      cache.delete(m.card);revision.set(revision()+1);
      flash(t("标记未保存，请重新选择这段文字","Could not save. Select the passage again."),true);
    }
  }
  const dismiss=()=>panel.set(null);
  const source=(id:number)=>panel.set({id,kind:"source"});
  function open(c:Card){
    dismiss();
    if(byId().get(c.id)?.name===c.name)jump(c);
  }
  function resolve(from:Card,raw:string,wiki=false){
    return linkTargets(from,raw,cards(),wiki,name=>{
      try{
        const value=read<unknown>(db.noteSource("linkPath",name,""));
        return typeof value==="string"?value:undefined;
      }catch{return;}
    },card=>read<string>(db.detail(card.id)));
  }
  function unique(from:Card,raw:string){
    const choices=resolve(from,raw);
    return choices.length===1?choices[0]:undefined;
  }
  function follow(id:number,link:NoteLink,preview=false,point?:Panel["point"]){
    const from=byId().get(id);
    if(!from||from.rss)return;
    if(link.kind==="footnote"){
      const note=info(id).meta?.footnotes?.[link.target.toLowerCase()];
      if(typeof note==="string")panel.set({id,kind:"footnote",note,point});
      return;
    }
    const choices=resolve(from,link.target,link.kind==="wiki");
    if(!preview&&choices.length===1){open(choices[0]);return;}
    panel.set({id,kind:"link",choices,point});
  }
  function summary(c:Card){
    try{return plain(read<string>(db.summary(c.id))).slice(0,320);}catch{return "";}
  }
  async function copy(id:number,markdown:boolean,selected?:string){
    const c=byId().get(id);
    if(!c)return;
    dismiss();
    try{
      const raw=selected??read<string>(db.detail(c.id));
      const value=selected!==undefined||markdown||c.rss||/\.(pdf|txt)$/i.test(c.name)?raw:plain(raw);
      if(!value.trim()||await Clipboard.writeText(citation(c,info(id),value,markdown))==="failed")throw new Error();
      flash(tr("已复制"));
    }catch{flash(tr("复制失败"),true);}
  }
  return {book,info,card:(id:number)=>byId().get(id),pending,find,check,modified,panel,source,dismiss,follow,unique,open,summary,copy,
    chooseCopy:(id:number)=>panel.set({id,kind:"copy"})};
}
export type NoteContext=ReturnType<typeof createNoteContext>;
