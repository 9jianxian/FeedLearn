import {listPosition} from "../selection";
import { computed, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read } from "../native";
import { createTask } from "../task";

export type SearchRow = Pick<Card, "id" | "title" | "name" | "summary"> & {annotation?:number|null;field:string;matches:number};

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
  function historySearch(q:string){
    changed=true;
    recentQueries.set(q?[q,...recentQueries().filter(x=>x!==q)].slice(0,6):[]);
    void (q?prefs.setItem(key,JSON.stringify(recentQueries())):prefs.removeItem(key)).catch(()=>{});
  }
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
  function clear() {
    task.cancel();
    query.set("");
    scope.set("");grouped.set(false);
    page.set(null);
  }
  function setQuery(text: string) {
    if (!active()) return;
    task.cancel();
    searchScroll.reset();
    query.set(text);
    page.set(null);
    task.run(() => read(db.beginSearch(text,(grouped()?"group:":"")+(allWords()?"all:":"")+resolve(scope()))), text ? 120 : 0);
  }
  function turnPage(delta: number) {
    const data = page();
    if (!active() || !data || task.busy() || data.page + delta < 0 || data.page + delta >= data.pages) return;
    searchScroll.reset();
    task.run(() => read(db.searchPage(data.page + delta)));
  }
  return { clear, view: { grouped,canGroup,toggleGroup,groupSize,searchScroll,allWords,toggleWords,historySearch,recentQueries,query, page, searching: task.busy, results, setQuery, turnPage,scope,
    filterSource:(value:string)=>{scope.set(value);setQuery(query());} } };
}
