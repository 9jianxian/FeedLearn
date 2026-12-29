import {tr,local as t} from "../i18n";
import {listPosition} from "../selection";
import { computed, effect, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card,createReader } from "../../reader";
import { read } from "../native";
import { createTask } from "../task";

export type SearchRow = Pick<Card, "id" | "title" | "name" | "summary"> & {annotation?:number|null;field:string;matches:number};

export function searchScopes(r:ReturnType<typeof createReader>){
  return [
    ["",tr("全部")],["notes",tr("本地笔记")],...(r.feeds.available()?[["rss",tr("订阅文章")]]:[]),
    ...(r.current()?[["file:"+r.current()!.name,t("当前资料","This document")]]:[]),
    ...(r.directory()?[["folder",t("当前文件夹","Folder")]]:[]),["range",t("当前阅读范围","Reading scope")],
    ["favorite",tr("我的收藏")],["later",tr("稍后再看")],["history",t("打开过正文","Reading history")],
    ["code",t("代码块","Code blocks")],["marks",t("批注与标签","Notes and tags")]
  ];
}

export function searchSummary(r:ReturnType<typeof createReader>,sources:string[][]){
  return [r.scope()?sources.find(([key])=>key===r.scope())?.[1]:"",r.allWords()?t("包含所有词","All words"):"",
    r.grouped()?t("按资料分组","Group by source"):""].filter(Boolean).join(" · ");
}

export function readableSnippet(raw:string,name:string,field:string,query:string){
  if(field==="code"||!/\.(md|markdown)$/i.test(name)||["memo","quote","tag"].includes(field))return raw.trim();
  let marker="";
  const cleaned=raw.split("\n").map(line=>{
    const boundary=/^\s*(```|~~~)/.exec(line);
    if(boundary){marker=marker===boundary[1]?"":marker||boundary[1];return "";}
    if(marker||/^    /.test(line))return line;
    if(/^\s*\|?\s*:?-{3,}[:| -]*$/.test(line))return "";
    return line.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+)?/,"")
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g,"$1").replace(/(\*\*|__|`|~~)(.+?)\1/g,"$2")
      .replace(/^\||\|$/g,"").replace(/\s*\|\s*/g," · ").trim();
  }).filter(Boolean).join(" ");
  // Keep a literal search for a URL or markup visible, too.
  const term=query.trim().toLowerCase();
  return cleaned&&(!term||cleaned.toLowerCase().includes(term)||!raw.toLowerCase().includes(term))?cleaned:raw;
}
type SearchPage = { sources:number; page: number; total: number; pages: number; rows: SearchRow[] };

import type {PreferencesStore} from "../settings/preferences";
export function createSearch(db: Notebook,prefs:PreferencesStore, active: () => boolean, resolve:(scope:string)=>string, guard: (run: () => void) => void) {
  const searchScroll=listPosition();
  const query = signal("");
  const allWords=signal(false),recentQueries=signal<string[]>([]);
  const key="feedlearn.search.v1:"+db.storagePath();
  let changed=false;
  void prefs.getItem(key).then(raw=>{
    const values=JSON.parse(raw||"[]");
    if(!changed&&Array.isArray(values))recentQueries.set(values.filter(x=>typeof x==="string").slice(0,6));
  }).catch(()=>{});
  let pending=Promise.resolve();
  function saveRecent(values:string[]){
    changed=true;
    recentQueries.set(values);
    pending=pending.then(()=>values.length?prefs.setItem(key,JSON.stringify(values)):prefs.removeItem(key)).catch(()=>{});
  }
  function historySearch(q:string){
    saveRecent(q?[q,...recentQueries().filter(x=>x!==q)].slice(0,6):[]);
  }
  function forgetQuery(q:string){saveRecent(recentQueries().filter(x=>x!==q));}
  function toggleWords(){allWords.set(!allWords());setQuery(query());}
  const scope=signal("");
  const page = signal<SearchPage | null>(null);
  const grouped=signal(false);
  const canGroup=()=>!!page()&&page()!.sources>1&&page()!.sources<page()!.total;
  const results=computed(()=> (page()?.rows??[]).map((item,i,all)=>({
    ...item,summary:readableSnippet(item.summary,item.name,item.field,query()),
    groupStart:!grouped()||!canGroup()||i===0||all[i-1].name!==item.name
  })));
  const groupSize=(name:string)=>results().find(v=>v.name===name)?.matches??0;
  function toggleGroup(){grouped.set(!grouped());setQuery(query());}
  const task = createTask<SearchPage>({
    guard, interval: 16,
    cancel: () => db.cancelSearch(),
    poll: () => read(db.pollSearch()),
    done: result => page.set(result),
  });
  const waiting=signal(false);
  effect(()=>{
    if(!task.busy()){waiting.set(false);return;}
    const timer=setTimeout(()=>waiting.set(true),220);
    return ()=>clearTimeout(timer);
  });
  const emptySearchHint=()=>!query().trim()?t("这个范围内还没有卡片","No cards in this scope"):
    scope()?"":t("换个关键词，或试试更短的词","Try a different or shorter keyword");
  function clear() {
    task.cancel();
    query.set("");
    scope.set("");grouped.set(false);
    allWords.set(false);
    page.set(null);
  }
  function setQuery(text: string) {
    if (!active()) return;
    task.cancel();
    searchScroll.reset();
    query.set(text);
    page.set(null);
    if(!text.trim()&&!scope())return;
    const delay=!text?0:text.trim().length>=3?75:120;
    task.run(() => read(db.beginSearch(text,(grouped()?"group:":"")+(allWords()?"all:":"")+resolve(scope()))),delay);
  }
  function resetSearchOptions(){
    scope.set("");grouped.set(false);allWords.set(false);
    setQuery(query());
  }
  function turnPage(delta: number) {
    const data = page();
    if (!active() || !data || task.busy() || data.page + delta < 0 || data.page + delta >= data.pages) return;
    searchScroll.reset();
    task.run(() => read(db.searchPage(data.page + delta)));
  }
  return { clear, view: { grouped,canGroup,toggleGroup,groupSize,searchScroll,allWords,toggleWords,resetSearchOptions,historySearch,forgetQuery,recentQueries,query, page, waiting,emptySearchHint,searching: task.busy, results, setQuery, turnPage,scope,
    filterSource:(value:string)=>{scope.set(value);setQuery(query());} } };
}
