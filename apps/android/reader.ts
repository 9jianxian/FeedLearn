import { batch, computed, Picker, signal, Storage } from "nsh";
import process from "process";
import { MobileLibrary } from "feedlearn-mobile";
import { decodeShelf, read, type Card, type ReviewCounts } from "../shared/library";
import { createPosition, fingerprint } from "../shared/position";

export type Tab = "read" | "review" | "library" | "settings";
type Filter = "all" | "favorite" | "later";
type Draft = {name:string; titles:string[]; counts:ReviewCounts};
type Page = "main" | "source" | "chapters" | "preview" | "full";
const fileLimit = 5 * 1024 * 1024;
const fontKey = "feedlearn.mobile.font";

export function createReader() {
  const db = new MobileLibrary(process.dataDir ?? "");
  const tab=signal<Tab>("read"), page=signal<Page>("main"), filter=signal<Filter>("all");
  const cards=signal<Card[]>([]), selected=signal(-1), document=signal(""), scope=signal("");
  const content=signal(""), draft=signal<Draft|null>(null), busy=signal(false);
  const error=signal(""), ready=signal(false), size=signal(17);
  const reviewIds=signal<number[]>([]), step=signal(0), answer=signal<string|null>(null);
  const active=computed(()=>cards().filter(c=>!c.dismissed));
  const docs=computed(()=>{
    const map=new Map<string,Card[]>();
    for(const card of active()){
      const rows=map.get(card.name)??[];
      rows.push(card);
      map.set(card.name,rows);
    }
    return map;
  });
  const list=computed(()=>{
    if(scope())return docs().get(scope())??[];
    const f=filter();
    return f==="all"?active():active().filter(c=>c[f]);
  });
  const index=computed(()=>list().findIndex(c=>c.id===selected()));
  const current=computed(()=>list()[index()]);
  const question=computed(()=>active().find(c=>c.id===reviewIds()[step()]));
  const position=createPosition(Storage,"mobile",()=>error.set("阅读位置保存失败"));
  function fail(e:unknown){error.set(e instanceof Error?e.message:String(e));}
  function run(fn:()=>void){
    error.set("");
    try {fn();} catch(e){fail(e);}
  }
  function reload(){
    const shelf=decodeShelf(db.index());
    cards.set(shelf.cards);
    return shelf.current;
  }
  function select(card?:Card, remember=true){
    const text=card?read<string>(db.body(card.id,false)):"";
    if(card && remember)read(db.mark(card.id,"resume",true));
    batch(()=>{selected.set(card?.id??-1);content.set(text);});
  }
  function full(resume=false){
    const card=current();
    if(!card)return;
    const text=read<string>(db.body(card.id,true));
    if(!resume)read(db.mark(card.id,"read",true));
    position.enter(card,text,!!scope(),true);
    content.set(text);
    page.set("full");
  }
  function start(){
    run(()=>{
      const id=reload();
      select(active().find(c=>c.id===id)??active()[0],false);
      ready.set(true);
      void position.load(entry=>{
        const c=current();
        if(!c || entry.id!==c.id)return;
        run(()=>{
          if(fingerprint(c,read<string>(db.body(c.id,true)))===entry.fingerprint)full(true);
        });
      });
    });
  }
  start();
  let fontChanged=false;
  void Storage.getItem(fontKey).then(raw=>{
    if(!fontChanged && [15,17,19,21].includes(Number(raw)))size.set(Number(raw));
  }).catch(()=>{});
  function font(n:number){
    fontChanged=true;
    size.set(n);
    void Storage.setItem(fontKey,String(n)).catch(fail);
  }
  function back(){
    if(busy())return true;
    if(error()){error.set("");return true;}
    if(page()==="main"){
      if(tab()!=="read"){tab.set("read");return true;}
      if(scope()||filter()!=="all"){choose("all");return true;}
      return false;
    }
    run(()=>{
      if(page()==="preview"){db.cancel();draft.set(null);}
      if(page()==="full"){select(current(),false);position.leave();}
      page.set("main");
    });
    return true;
  }
  function navigate(to:Tab){
    if(busy())return;
    position.interrupt();
    run(()=>{
      if(to==="review" && !reviewIds().length)practice();
      tab.set(to);
    });
  }
  function practice(){
    const pairs=read<[number,string][]>(db.review());
    reviewIds.set(pairs.map(p=>p[0]));
    step.set(0);answer.set(null);
  }
  function reveal(){
    run(()=>{const c=question();if(c)answer.set(read<string>(db.body(c.id,true)));});
  }
  function rate(n:number){
    run(()=>{
      const c=question();
      if(!c || answer()===null)return;
      const d=new Date();
      const day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
      read(db.rate(c.id,n,day));
      answer.set(null);step.set(step()+1);
    });
  }
  function choose(f:Filter){
    position.interrupt();
    run(()=>{
      const keep=current();
      scope.set("");filter.set(f);
      select(list().find(c=>c.id===keep?.id)??list()[0]);
      tab.set("read");
    });
  }
  function chapters(name:string){
    position.interrupt();
    document.set(name);page.set("chapters");
  }
  function jump(c:Card){
    run(()=>{
      select(c);scope.set(c.name);filter.set("all");page.set("main");tab.set("read");
    });
  }
  function move(by:number){
    position.interrupt();
    const next=list()[index()+by];
    if(next)run(()=>select(next));
  }
  function toggle(key:"favorite"|"later"){
    const c=current(),i=index();
    if(!c)return;
    run(()=>{
      read(db.mark(c.id,key,!c[key]));
      cards.set(cards().map(item=>item.id===c.id?{...item,[key]:!c[key]}:item));
      if(!current())select(list()[Math.min(i,list().length-1)]);
    });
  }
  async function pick(){
    if(busy()||page()!=="main")return;
    position.interrupt();
    busy.set(true);error.set("");
    try {
      const [item]=await Picker.pickFiles({multiple:false,maxSize:fileLimit,
        filters:[{name:"Markdown 与文本",extensions:["md","markdown","txt"]}]});
      if(!item)return;
      if(!item.file||item.size>fileLimit||!/[.](md|markdown|txt)$/i.test(item.name))
        throw new Error("请选择 5 MiB 以内的 Markdown 或 TXT 文件");
      const bytes=await item.file.arrayBuffer();
      if(bytes.byteLength>fileLimit)throw new Error("笔记超过 5 MiB");
      let text:string;
      try {text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
      catch {throw new Error("请使用 UTF-8 编码保存笔记");}
      draft.set({...read<Omit<Draft,"name">>(db.preview(item.name,text)),name:item.name});
      page.set("preview");
    }catch(e){fail(e);}
    finally{busy.set(false);}
  }
  function confirm(){
    const note=draft();
    if(!note||note.counts.conflicts||note.counts.toArchive)return;
    run(()=>{
      draft.set(null);page.set("main");
      read(db.confirm());
      reload();
      reviewIds.set([]);answer.set(null);step.set(0);
      const first=docs().get(note.name)?.[0];
      if(first)jump(first);
      else choose("all");
    });
  }
  return {tab,page,filter,document,scope,cards,active,current,index,list,docs,content,error,ready,
    size,font,draft,busy,reviewIds,step,question,answer,position,start,back,navigate,choose,chapters,jump,move,
    toggle,pick,confirm,reveal,rate,restart:()=>run(practice),open:()=>run(()=>full()),
    source:()=>{position.interrupt();page.set("source");}};
}
export type Reader = ReturnType<typeof createReader>;
