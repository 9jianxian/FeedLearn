import {batch, computed, signal} from "nsh";
import type {Notebook} from "feedlearn-native";
import type {Card} from "../../reader";
import {read,reason} from "../native";
import {listPosition} from "../selection";

type Source=[string,number];
const pageSize=50;

// A query owns its worker and its ordered hits. The normal list never reads
// all IDs unless the user explicitly selects every result across pages.
export function archiveBrowser(db:Notebook, initial:number){
  const count=signal(initial),total=signal(0),page=signal(0);
  const pages=computed(()=>Math.ceil(total()/pageSize));
  const items=signal<Card[]>([]),sources=signal<Source[]>([]);
  const source=signal(""),query=signal(""),busy=signal(false);
  const checked=signal(new Set<number>()),prompt=signal(false),error=signal("");
  const all=computed(()=>total()>0&&checked().size===total());
  const scroll=listPosition();
  let hits:number[]|undefined,timer:number|undefined,epoch=0,started=false;
  function stop(){
    ++epoch;
    clearTimeout(timer);
    if(started)db.searchArchives("","");
    started=false;
    hits=undefined;
    busy.set(false);
  }
  function reset(){
    checked.set(new Set());
    prompt.set(false);
    error.set("");
  }
  function close(){
    stop();reset();sources.set([]);items.set([]);
  }
  function fail(e:unknown){
    stop();reset();items.set([]);total.set(0);error.set(reason(e));
  }
  function show(index:number){
    const target=Math.max(0,Math.min(index,pages()-1)),at=target*pageSize;
    const rows=!total()?[]:hits
      ?read<Card[]>(db.archiveRows(JSON.stringify(hits.slice(at,at+pageSize))))
      :read<Card[]>(db.archivePage(source(),target));
    if(target!==page())scroll.reset();
    page.set(target);items.set(rows);busy.set(false);
  }
  function go(index:number){
    if(busy())return;
    try{batch(()=>{prompt.set(false);show(index);});}catch(e){fail(e);}
  }
  function load(index:number,delay=0,afterRestore=false){
    stop();
    const term=query().trim();
    if(!term){
      total.set(source()?read<number>(db.archiveCountIn(source())):count());
      show(index);
      return;
    }
    const token=epoch;
    busy.set(true);items.set([]);total.set(0);
    function poll(){
      if(token!==epoch)return;
      try{
        const found=read<number[]|null>(db.pollArchives());
        if(!found){timer=setTimeout(poll,32);return;}
        started=false;
        batch(()=>{
          if(!found.length&&afterRestore){
            query.set("");source.set("");scroll.reset();load(0);return;
          }
          hits=found;total.set(found.length);show(index);
        });
      }catch(e){fail(e);}
    }
    timer=setTimeout(()=>{
      if(token!==epoch)return;
      try{
        read(db.searchArchives(source(),term));
        started=true;poll();
      }catch(e){fail(e);}
    },delay);
  }
  function open(filter?:string,text?:string,afterRestore=false){
    const size=read<number>(db.archiveCount());
    const first=size?read<Source[]>(db.archiveSources(false)):[];
    batch(()=>{
      reset();count.set(size);sources.set(first);
      if(filter!==undefined||text!==undefined){
        source.set(filter??"");query.set(text??"");scroll.reset();page.set(0);
      }
      if(source()&&!read<number>(db.archiveCountIn(source()))){
        source.set("");query.set("");scroll.reset();page.set(0);
      }
      if(!size)query.set("");
      load(page(),0,afterRestore);
    });
  }
  function filter(text:string,name:string){
    try{
      batch(()=>{
        reset();scroll.reset();query.set(text);source.set(name);
        load(0,140);
      });
    }catch(e){fail(e);}
  }
  function options(){
    try{return read<Source[]>(db.archiveSources(true));}
    catch(e){error.set(reason(e));return [];}
  }
  function toggle(id:number){
    const next=new Set(checked());
    if(!next.delete(id))next.add(id);
    prompt.set(false);error.set("");checked.set(next);
  }
  function orderedIds(){
    return hits??(total()===items().length?items().map(c=>c.id):read<number[]>(db.archiveIds(source())));
  }
  function orderedSelection(){
    const ids=checked();
    if(ids.size===1)return [...ids];
    return orderedIds().filter(id=>ids.has(id));
  }
  function toggleAll(){
    if(busy())return;
    try{
      if(all()){reset();return;}
      const ids=orderedIds();
      prompt.set(false);error.set("");checked.set(new Set(ids));
    }catch(e){error.set(reason(e));}
  }
  return {items,sources,count,total,page,pages,source,query,busy,checked,prompt,error,all,scroll,
    open,close,filter,options,go,toggle,toggleAll,orderedSelection};
}
