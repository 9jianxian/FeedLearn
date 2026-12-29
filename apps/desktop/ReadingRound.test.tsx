import {bookMedia} from "./features/reader/bookMedia";
import {readerIndex,countsFor} from "./features/reader/queue";
import {readerResources,readingBudget} from "./features/reader/resources";
import {sourceView,sourceMatches} from "./features/reader/sourceView";
import {createDav} from "./features/backup/dav";
import {createPosition,fingerprint} from "./features/reader/position";
import {relocate} from "./features/reader/passages";
import {changedLines,unmatchedQuotes} from "./features/import/changes";
import {chapterTitles} from "./features/reader/Chapters";
import {noteTree,outlineRows} from "./features/notes/outline";
import {actionTimer,distinguishingParents,readDate,shortPath} from "./features/presentation";
import {readableSnippet} from "./features/search/search";
import {linkTargets,citation} from "./features/reader/noteContext";
import {matchingSources,paths} from "./features/reader/paths";
import {signal} from "nsh";
import {samplePdf} from "./pdfFixture";
import {replacement,quoteRange} from "./features/study/Practice";
import {previewText,needsLead,adjacentNote,leadFrom,activeDelays,type Hint,recentWindow,quickPasses} from "./features/reader/rounds";
import {passages} from "./features/reader/passages";
import {expect,test,open} from "nsh/test";
import {createReader,internalTarget,type Card} from "./reader";
import {safeUpdates} from "./features/notes/watch";
import {displayExcerpt,makeRound,restoreRound,orderedCards,contextLabel,parseRound} from "./features/reader/rounds";

function fixture(id:number):Card{
  return {id,name:(id%3)+".md",title:"配置",trail:"Linux / Nginx",summary:"x",sample:false,rss:false,
    favorite:false,mastered:false,later:false,dismissed:false,lastRead:null};
}

test("reader index updates counts and folder progress without reordering unaffected cards",()=>{
  const rows=[fixture(1),fixture(2),fixture(3)];
  rows[0].name="root/sub/b.md";
  const data=readerIndex(rows);
  expect(data.progress().get("root")).toEqual([0,1]);
  expect(data.counts().history).toBe(0);
  data.update(1,"lastRead",20,rows[0]);
  data.update(1,"lastRead",40,rows[0]);
  data.update(1,"favorite",true);
  data.update(2,"later",true);
  data.update(2,"mastered",true);
  expect(data.structure()===rows).toBe(true);
  expect(data.progress().get("root/sub")).toEqual([1,1]);
  expect(data.counts()).toEqual(countsFor(data.cards()));
  data.update(1,"dismissed",true);
  expect(data.structure()===rows).toBe(false);
  expect(data.progress().get("root/sub/b.md")).toEqual([0,0]);
  expect(data.counts()).toEqual(countsFor(data.cards()));
  data.update(1,"dismissed",false);
  expect(data.progress().get("root")).toEqual([1,1]);
  data.replace([fixture(1)]);
  expect(data.byId().get(1)?.favorite).toBe(false);
  expect(data.progress().has("root")).toBe(false);
  expect(data.counts().history).toBe(0);
});

test("reader resources bound text memory, evict cold sections and discard replaced content",()=>{
  let reads=0;
  const db={detail:(id:number)=>JSON.stringify({value:id===100?"x".repeat(200000):String(++reads)}),
    noteSource:()=>JSON.stringify({value:128})} as unknown as Parameters<typeof readerResources>[0];
  const r=readerResources(db,true);
  expect(r.budget().pages<readingBudget(true,400).pages).toBe(true);
  expect(r.budget().pixels<readingBudget(false).pixels).toBe(true);
  const first=r.text(1);
  for(let id=2;id<=6;id++)r.text(id);
  expect(r.text(1)).toBe(first);
  r.text(7);
  expect(r.text(2)).toBe("8");
  r.text(100);
  expect(r.text(1)).toBe(first);
  r.clear();
  expect(r.text(1)).toBe("9");
});

test("storage recovery survives an unavailable library at startup",()=>{
  // The native bridge rejects relative profiles before touching the filesystem.
  const reader=createReader("invalid-relative-profile");
  expect(reader.failure).toBe("无法确定当前用户的应用数据目录");
  expect(reader.storage.choice()).toBe(null);
  expect(reader.paths.current()).toEqual({list:[],added:0,edited:0});
});

test("recent imports wait for a populated shelf and refresh after the first import",()=>{
  const cards=signal<Card[]>([]);
  let reads=0;
  const p=paths({load:()=>null,save:()=>{}},cards,()=>{
    reads++;
    return [[1,true],[2,false],[3,true]];
  },()=>{});
  expect(p.current().list).toEqual([]);
  expect(reads).toBe(0);
  cards.set([fixture(1),fixture(2)]);
  expect(p.current()).toEqual({list:cards(),added:1,edited:1});
  expect(reads).toBe(1);
  cards.set([]);
  expect(p.current()).toEqual({list:[],added:0,edited:0});
  expect(reads).toBe(1);
});

test("reading round preserves anchor, membership and newly imported cards",()=>{
  const list=Array.from({length:300},(_,i)=>fixture(i+1));
  const order=makeRound(list,97,[22,97]);
  const ids=orderedCards(list,order).map(c=>c.id);
  expect(ids[0]).toBe(97);
  expect(new Set(ids).size).toBe(300);
  const changed=list.slice(1).concat(fixture(602));
  const restored=restoreRound(changed,ids);
  expect(orderedCards(changed,restored).map(c=>c.id)).toEqual(ids.filter(i=>i!==1).concat(602));
  expect(parseRound(JSON.stringify({mode:"file",ordered:false,id:97,ids,prior:[]}))?.ids).toEqual(ids);
  expect(parseRound('{"mode":"smart"}')).toBe(null);
  expect(contextLabel(list[0],false)).toBe("1.md › Linux › Nginx");
  expect(displayExcerpt("# 🧪 配置\n\n---\n\n    echo x","配置")).toBe("    echo x");
  expect(displayExcerpt("# 配置\n\n正文","配置方法")).toBe("# 配置\n\n正文");
  expect(displayExcerpt("    # 配置\n    x","配置")).toBe("    # 配置\n    x");
  expect(contextLabel(list[0],true)).toBe("1.md › Nginx");
  expect(orderedCards(list,makeRound(list,null,[1]))[0].id===1).toBe(false);
});

test("shared passage survives insertions and falls back to percent when removed",()=>{
  const c=fixture(9);
  const first=passages(c,"intro\nmy paragraph\nend");
  const hash=first.hash(46);
  expect(first.locate(hash,46).pct).toBe(46);
  const moved=passages(c,"this is a much longer intro\nmy paragraph\nend");
  expect(moved.locate(hash,46).pct>55).toBe(true);
  expect(passages(c,"replaced").locate(hash,46).pct).toBe(46);
  const pdf=passages({...c,name:"sample.pdf"},"page");
  expect(pdf.locate(pdf.hash(20,5),20)).toEqual({pct:20,page:5});
});
test("first import can omit a chapter and scope shuffle to one book",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1160,height:820});
  app.onPick(()=>[{name:"select.md",data:new TextEncoder().encode("# One\nFirst\n# Two\nSecond")}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.press("id:omit-0");
  await app.press("id:save");
  await app.waitFor("Two");
  await app.press("id:library");
  await app.press("id:bookshelf");
  await app.press("id:shelf-select");
  await app.press("id:book-0");
  await app.press("id:start-reading");await app.press("id:books-random");
  await app.waitFor("id:shuffle");
  await app.press("id:next");
  expect(app.shows("One")).toBe(false);
  await app.press("id:exit-selection");await app.waitFor("Two");
  expect(app.shows("id:exit-selection")).toBe(false);
});

test("folder automatic updates refuse risky or partial batches",()=>{
  const counts={added:0,modified:1,restored:0,conflicts:0,toArchive:0};
  const plain={change:"changed",images:false,saving:false,legacy:false,counts};
  expect(safeUpdates([{...plain,change:"unchanged"},plain])).toEqual([1]);
  for(const change of ["moved","skipped","missing","added"])expect(safeUpdates([plain,{...plain,change}])).toEqual([]);
  for(const key of ["restored","conflicts","toArchive","modified"])expect(safeUpdates([plain,{...plain,counts:{...counts,[key]:101}}])).toEqual([]);
  for(const key of ["images","saving","legacy"])expect(safeUpdates([plain,{...plain,[key]:true}])).toEqual([]);
  expect(safeUpdates(Array(11).fill(plain))).toEqual([]);
});

test("Windows shuffled browsing keeps card and reverses at round boundary",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:800});
  await app.waitFor("id:shuffle");
  await app.press("id:shuffle");
  await app.waitUntil(()=>app.accessibility("id:shuffle")?.selected===true);
  expect(app.accessibility("id:shuffle")?.label).toBe("恢复顺序阅读");
  const first=app.texts();
  await app.press("id:next");
  await app.press("id:prev");
  expect(app.texts()).toEqual(first);
  for(let i=1;i<6;i++)await app.press("id:next");
  const last=app.texts();
  await app.press("id:next");
  await app.waitFor("1 / 6");
  await app.press("id:prev");
  expect(app.texts()).toEqual(last);
});

test("reading round separates a long run, keeps the recent tail and limits arrivals",()=>{
  const now=2000000;
  const list=Array.from({length:96},(_,i)=>({...fixture(i+1),name:i<64?"big.md":"other.md"}));
  const mixed=orderedCards(list,makeRound(list,1,[3,5],now,new Map(),new Set(),()=>0.5));
  expect(mixed.slice(0,64).every((c,i)=>!i||c.name!==mixed[i-1].name)).toBe(true);
  expect(mixed.slice(-2).map(c=>c.id)).toEqual([3,5]);
  const additions=Array.from({length:20},(_,i)=>({...fixture(100+i),name:i+".new.md"}));
  const arrivals=new Map(additions.map(c=>[c.name,now]));
  const first=orderedCards([...list,...additions],makeRound([...list,...additions],null,[],now,arrivals,new Set(),()=>0.5)).slice(0,30);
  expect(first.filter(c=>arrivals.has(c.name)).length<=15).toBe(true);
  const states=[{...fixture(1),mastered:true},{...fixture(2),lastRead:now},fixture(3)];
  expect(orderedCards(states,makeRound(states,null,[],now,new Map(),new Set(),()=>0.5))[0].id).toBe(3);
  expect(contextLabel({...fixture(5),title:"常见错误"},true)).toBe("Linux › Nginx");
  const snap={ordered:false,mode:"feed",id:3,ids:[3,4],prior:[],forward:[4,3],members:[3,4,5],skip:[5],quiet:[4]};
  expect(parseRound(JSON.stringify(snap))?.forward).toEqual([4,3]);
  expect(parseRound(JSON.stringify({...snap,skip:[-5]}))).toBe(null);
});

test("finished review resumes the exact reading card on desktop",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1140,height:800});
  await app.waitFor("1 / 6");
  await app.press("id:next");
  await app.waitFor("2 / 6");
  await app.press("id:nav-smart");
  for(let n=0;n<6;n++){
    await app.waitFor("id:rate-1");
    await app.press("id:rate-1");
  }
  await app.waitFor("id:review-resume");
  await app.press("id:review-resume");
  await app.waitFor("2 / 6");
  expect(app.shows("id:review-resume")).toBe(false);
});

test("context reading filters expired delays and spaces equivalent openings",()=>{
  expect([...activeDelays('[[1,90],[2,100],[3,110],["x",150],null]',100)]).toEqual([[3,110]]);
  expect(activeDelays("{").size).toBe(0);
  const list=[fixture(1),fixture(2),fixture(3)];
  const hints=new Map<number,Hint>([[1,[123,0,false]],[2,[123,0,false]],[3,[432,0,false]]]);
  const order=makeRound(list,1,[],1000,new Map(),new Set(),()=>0.5,hints);
  expect(orderedCards(list,order).map(c=>c.id)).toEqual([1,3,2]);
  expect([...order.keys()]).toEqual([1,3,2]);
  hints.set(2,[0,0,true]);
  expect(orderedCards(list,makeRound(list,1,[],1000,new Map(),new Set(),()=>0.5,hints))[2].id).toBe(2);
  expect(contextLabel({...fixture(1),title:"原理分析"},true)).toBe("Linux › Nginx");
});

test("context reading snoozes and restores a card in the desktop menu",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.waitFor("1 / 6");
  await app.rightClick("id:reading-card");
  await app.chooseMenuItem("推迟这张卡片 > 今天不再看");
  await app.waitFor("1 / 5");
  await app.rightClick("id:reading-card");
  await app.chooseMenuItem("恢复推迟的卡片");
  await app.waitFor("2 / 6");
});

test("context reading jumps without changing the original card and checks its source",async()=>{
  const app=await open("./App.tsx",{width:950,height:700});
  app.onPick(()=>[{name:"Chapters.md",data:new TextEncoder().encode("# First\nAlpha\n# Second\nBeta\n# Third\nGamma")}]);
  await app.press("id:import-menu");await app.press("id:import");await app.waitFor("确认导入");
  await app.press("id:save");await app.wait(400);
  await app.press("id:detail");await app.waitFor("id:section-title");
  expect(app.shows("id:toggle-sidebar")).toBe(false);
  expect(app.shows("id:section-context")).toBe(false);
  await app.press("id:reading-source");await app.waitFor("id:source-facts");
  await app.press("id:dismiss-note-panel");await app.waitUntil(()=>!app.shows("id:note-panel"));
  const single=app.layout("id:section-body")!,heading=app.layout("id:section-title")!;
  await app.waitFor("id:continuous");await app.press("id:continuous");
  await app.waitFor("id:book-list");await app.waitFor("id:book-title-1");
  const title=app.layout("id:book-title-1")!,body=app.layout("id:book-body-1")!;
  expect(app.shows("id:book-open-note")).toBe(true);
  expect(Math.abs(heading.x-title.x)+Math.abs(heading.y-title.y)+Math.abs(heading.width-title.width)<2).toBe(true);
  expect(Math.abs(single.x-body.x)+Math.abs(single.y-body.y)+Math.abs(single.width-body.width)<2).toBe(true);
  expect(Math.abs(title.x-body.x)<1).toBe(true);
  expect(app.shows("id:book-origin")&&app.shows("id:book-focus-1")).toBe(true);
  expect(app.shows("id:book-focus-2")||app.shows("id:pin-toc")).toBe(false);
  expect(app.layout("id:book-title-2")!.y>body.y+body.height+32).toBe(true);
  const delta=app.layout("id:book-title-2")!.y-title.y;
  await app.scroll("id:book-list",Math.round(delta*0.75));await app.waitFor("id:book-focus-2");
  expect(app.shows("id:book-focus-1")).toBe(false);
  await app.scroll("id:book-list",-Math.ceil(delta));await app.waitFor("id:book-focus-1");
  await app.type("id:book-number","3");await app.press("id:book-jump");
  await app.waitFor("id:book-focus-3");
  await app.press("id:book-return");await app.waitFor("id:book-focus-1");
  await app.press("id:book-back");await app.waitFor("id:reading-card");
  expect(app.shows("id:detail-scroll")).toBe(false);
  expect(app.texts()).toContain("First");
  await app.press("id:next");await app.waitFor("Second");
  expect(app.shows("id:reading-card")&&!app.shows("id:book-list")).toBe(true);
  await app.press("id:detail");await app.waitFor("id:detail-scroll");await app.wait(250);
  expect(app.shows("id:book-list")).toBe(false);
  await app.press("id:continuous");await app.waitFor("id:book-focus-2");
  await app.press("id:book-section");await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.press("id:continuous");await app.waitFor("id:book-focus-2");
  await app.press("id:book-title-3");await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.waitFor("Third");expect(app.shows("id:section-title")).toBe(true);
  await app.press("id:close");await app.waitFor("id:reading-card");
  await app.waitFor("Third");
  await app.press("id:prev");await app.waitFor("Second");
  await app.press("id:prev");await app.waitFor("First");
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");await app.waitFor("id:note-audit");await app.press("id:note-audit");
  await app.waitFor("id:source-issues");await app.press("id:note-source-0");await app.waitFor("id:source-state");
  expect(app.texts()).toContain("本机未关联");
  await app.press("id:source-close");await app.waitFor("id:note-list");
});

test("context reading renders adjacent physical pages and returns to the original card",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:820});
  const data=samplePdf(["BT /F 12 Tf 50 730 Td (First) Tj ET","BT /F 12 Tf 50 730 Td (Second) Tj ET"]);
  app.onPick(()=>[{name:"Two.pdf",data}]);
  await app.press("id:import-menu");await app.press("id:import");await app.waitFor("确认导入");
  await app.press("id:save");await app.wait(400);
  await app.press("id:detail");await app.waitFor("id:pdf-original");await app.press("id:pdf-original");
  await app.waitFor("id:book-list");await app.waitFor("id:book-image-1");
  await app.press("id:book-dual");await app.waitFor("id:book-image-2");
  expect(app.layout("id:book-image-2")!.x>app.layout("id:book-image-1")!.x).toBe(true);
  await app.press("id:book-single");
  await app.type("id:book-number","2");await app.press("id:book-jump");
  await app.waitFor("id:book-image-2");await app.hover("id:book-list");await app.press("id:book-fit");
  await app.press("id:book-section");await app.waitFor("Second");
  await app.press("id:pdf-original");await app.waitFor("id:book-image-2");
  await app.press("id:book-back");await app.waitFor("id:reading-card");await app.waitFor("First");
  await app.press("id:detail");await app.waitFor("id:pdf-original");
  expect(app.shows("id:book-list")).toBe(false);
});

test("context reading limits fast skips to a session and scales recent history",()=>{
  expect(recentWindow(6)).toBe(2);
  expect(recentWindow(100)).toBe(15);
  expect(recentWindow(100000)).toBe(80);
  const s=quickPasses();
  s.flip(1,true,3000);s.flip(2,true,3300);
  expect(s.active(3400).size).toBe(0);
  s.flip(3,true,3800);s.flip(4,true,4000);
  expect([...s.active(4500)]).toEqual([3,4]);
  s.read(3);
  expect([...s.active(5000)]).toEqual([4]);
  expect(s.active(904000).size).toBe(0);
  expect(quickPasses().active(5000).size).toBe(0);
});

test("context reading renders the entire source before laying out repeated headings",()=>{
  const make=(text:string)=>({text,revision:"a",offline:false,changed:false,anchors:[[1,"首段内容甲"],[2,"后段内容乙"]] as [number,string][]});
  const md=sourceView(make("---\nauthor: Ada\n---\n\n开篇\n\n# 配置\n首段内容甲 [出处][ref] [^2]\n\n# 配置\n后段内容乙 配置 配置\n\n![图例][pic]\n\n[ref]: https://example.org/a\n[pic]: ../img/a.png\n[^2]: 文末注释"),[fixture(1),fixture(2)],1);
  const blocks=md.parts.map(p=>JSON.stringify(p.document)).join("");
  for(const item of ["author: Ada","开篇","https://example.org/a","../img/a.png","文末注释"])expect(blocks.includes(item)).toBe(true);
  expect(md.parts[md.initial].text.includes("后段内容乙")).toBe(true);
  expect(sourceMatches(md.parts,"配置").rows.length).toBe(4);
  const txt="  # raw\n\n  **abc**    \t\n".repeat(400)+"\n  ";
  const plain=sourceView(make(txt),[{...fixture(1),name:"file.txt"}],0);
  expect(plain.parts.map(p=>p.text).join("")).toBe(txt);
  expect(sourceMatches(plain.parts,"abc").rows.length).toBe(400);
});

test("context reading renders an evicted illustration again without flagging a load error",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:960,height:700});
  const db={autoImages:()=>'{"value":false}',noteSource:()=>'{"value":true}',
    pollBookMedia:()=>JSON.stringify({value:{width:30,height:30,svg:"<svg/>"}}),closeBookMedia:()=>{}};
  let count=0;
  const media=bookMedia(db as unknown as Parameters<typeof bookMedia>[0],()=>{count++;},async()=>undefined,"notes.md");
  try{
    media.show([1]);
    for(let i=0;i<21;i++)media.add(1,1,i,{src:"pic"+i+".png"});
    await app.waitUntil(()=>count===21);
    expect(media.assets().size).toBe(18);
    expect(media.assets().has("1/0")).toBe(false);
    expect(media.failed().size).toBe(0);
    media.show([]);media.show([1]);
    await app.waitUntil(()=>media.assets().has("1/0"));
    expect(media.failed().size).toBe(0);
  }finally{media.close();}
});

test("context reading renders diagrams in full text and recognizes a renamed import",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:800});
  let name="Drawing.md";
  const data=new TextEncoder().encode("# First\n\n~~~mermaid\nflowchart LR\n A-->B\n~~~\n\n# End\nTail");
  app.onPick(()=>[{name,data}]);
  async function pick(){
    await app.press("id:import-menu");await app.press("id:import");await app.waitFor("确认导入");
  }
  await pick();await app.press("id:save");await app.wait(400);
  await app.press("id:detail");await app.waitFor("id:continuous");await app.press("id:continuous");
  await app.waitFor("id:book-list");await app.waitUntil(()=>app.shows("id:book-diagram-1")||app.shows("id:book-diagram-0"));
  await app.hover("id:book-title-1");
  await app.waitFor("id:book-card-tip");
  await app.press("id:book-chapters");await app.waitFor("id:book-sidebar");
  expect(app.shows("id:toc-list")||app.shows("id:pin-toc")).toBe(false);
  await app.press("id:book-chapters");await app.waitUntil(()=>!app.shows("id:book-sidebar"));
  await app.press("id:book-section");await app.waitFor("id:detail-page");
  await app.press("id:close");await app.waitFor("id:reading-card");name="Renamed.md";await pick();await app.waitFor("id:same-content");
});

test("context reading filters chapter changes without hiding saved-card impact",async()=>{
  const app=await open("./App.tsx",{width:1130,height:820});
  let edit="";
  app.onPick(()=>[{name:"Collection.md",data:new TextEncoder().encode(
    Array.from({length:9},(_,i)=>"# Chapter "+i+"\nUseful details about topic "+i+(i===0?edit:"")).join("\n\n"))}]);
  async function pick(){await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");}
  await pick();await app.press("id:save");await app.waitFor("Chapter 0");await app.press("id:favorite");
  edit=" and one new sentence.";await pick();await app.waitFor("id:update-impact");
  await app.waitFor("显示 1 / 9");await app.press("id:changes-only");await app.waitFor("显示 9 / 9");
  expect(app.shows("id:update-impact")).toBe(true);
  await app.press("id:review-item-0");await app.waitFor("id:review-old");
  await app.waitFor("id:change-lines");
  const newer=app.layout("id:review-new")!,old=app.layout("id:review-old")!;
  expect(old.x>=newer.x+newer.width&&Math.abs(old.y-newer.y)<1).toBe(true);
});

test("context reading follows a document and restores the starting card",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:820});
  await app.waitFor("1 / 6");await app.press("id:next");await app.waitFor("2 / 6");
  expect(app.shows("id:sequence")).toBe(false);
  await app.press("id:library");await app.press("id:shelf-select");await app.press("id:book-0");
  await app.press("id:start-reading");await app.press("id:books-read");await app.waitFor("id:exit-selection");await app.waitFor("1 / 6");
  await app.press("id:next");await app.waitFor("2 / 6");await app.press("id:next");
  await app.waitFor("3 / 6");await app.press("id:exit-selection");await app.waitFor("2 / 6");
});

test("Markdown paths use the original location and prefer a sibling over namesakes",()=>{
  const from={...fixture(20),rss:false,dismissed:false,name:"笔记 [1]/学习手记.md",title:"开篇"};
  const other={...from,id:21,name:"读书 [2]/学习手记.md",title:"另一篇"};
  const local={...from,id:22,name:"笔记 [1]/配置.md",title:"运行环境"};
  const twin={...other,id:23,name:"读书 [2]/配置.md",title:"远程版本"};
  const outside={...from,id:24,name:"导读.md",title:"导读"};
  const rows=[other,twin,from,local,outside];
  for(const root of ["D:/资料库","/storage/emulated/0/资料库"]){
    const addresses=new Map([[from.name,root+"/本地/学习手记.md"],[local.name,root+"/本地/配置.md"],
      [other.name,root+"/读书/学习手记.md"],[twin.name,root+"/读书/配置.md"],[outside.name,root+"/导读.md"]]);
    const find=(raw:string,wiki=false)=>linkTargets(from,raw,rows,wiki,name=>addresses.get(name)).map(c=>c.id).join(",");
    expect(find("学习手记",true)).toBe("20");
    expect(find("配置",true)).toBe("22");
    expect(find("配置#远程版本",true)).toBe("");
    expect(find("./配置.md#运行环境")).toBe("22");
    expect(find("../读书/配置.md#远程版本")).toBe("23");
    expect(find("..\\读书\\配置.md#远程版本")).toBe("23");
    expect(find("../导读.md")).toBe("24");
    expect(find(root+"/读书/配置.md")).toBe("23");
    expect(find(root+"/读书/配置#远程版本",true)).toBe("23");
    expect(find("file://"+(root.startsWith("/")?"":"/")+root+"/%E8%AF%BB%E4%B9%A6/配置.md")).toBe("23");
    expect(find(root+"/不存在/配置.md")).toBe("");
    expect(find("./不存在/配置.md")).toBe("");
    expect(find("file://server/share/配置.md")).toBe("");
    expect(find("\\\\server\\share\\配置.md")).toBe("");
    expect(find("https://example.org/配置.md")).toBe("");
    expect(find("D:\\资料库\\本地\\配置.md")).toBe(root.startsWith("/")?"":"22");
    expect(find("/sdcard/资料库/读书/学习手记.md")).toBe(root.startsWith("/")?"21":"");
  }
  expect(linkTargets(from,"配置",rows,true).map(v=>v.id).join(",")).toBe("22");
  expect(linkTargets(outside,"配置",rows,true).length).toBe(2);
  expect(linkTargets(outside,"配置",[local,twin].map(c=>({...c,dismissed:c===local})),true)[0]?.id).toBe(23);
});

test("Markdown local links disambiguate notes and preserve the scope of citations",()=>{
  const from={...fixture(1),name:"notes/学习手记.md",rss:false,dismissed:false};
  const a={...from,id:2,name:"A/配置.md",title:"基本配置"};
  const b={...a,id:3,name:"B/配置.md",title:"安装步骤"};
  const rows=[from,a,b,{...a,id:4,title:"补充"}];
  expect(linkTargets(from,"配置",rows,true).length).toBe(2);
  expect(linkTargets(from,"配置#安装步骤",rows,true)[0]?.id).toBe(3);
  expect(linkTargets(from,"A/配置#补充",rows,true)[0]?.id).toBe(4);
  expect(linkTargets(from,"../B/配置.md",rows)[0]?.id).toBe(3);
  const whole={...b,trail:"",title:"配置"};
  const content=()=>"## **启动**\nstart\n\n停止\n----\nstop\n\n```sh\n# 伪标题\n```\n\n> ## 引用标题";
  const anchor=(raw:string,wiki=false)=>linkTargets(from,raw,[from,whole],wiki,undefined,content);
  expect(anchor("../B/配置.md#启动")[0]?.id).toBe(3);
  expect(anchor("配置#停止",true)[0]?.id).toBe(3);
  expect(anchor("配置#伪标题",true).length).toBe(0);
  expect(anchor("配置#引用标题",true).length).toBe(0);
  expect(anchor("../A/配置.md#启动").length).toBe(0);
  for(const path of ["https://example.org","file:///A/配置.md","%2F配置","C:%5C配置","../../配置.md"])
    expect(linkTargets(from,path,rows,true).length).toBe(0);
  const info={checks:[],revision:1};
  expect(citation(a,info,"引文",false)).toBe("引文\n\n——《配置》 · 基本配置");
  expect(citation({...a,name:"C:\\private\\Note.pdf"},{...info,pages:[3,4]},"引文",true)).toBe("> 引文\n>\n> ——《Note》 · 基本配置 · 第 3–4 页");
  expect(citation({...a,rss:true,name:"订阅"},{...info,link:"https://example.org/read"},"引文",false).endsWith("https://example.org/read")).toBe(true);
  expect(citation({...a,rss:true,name:"订阅"},{...info,link:"file:///private"},"引文",false).includes("private")).toBe(false);
});

test("internal reading links stay in imported notes and avoid ambiguous headings",()=>{
  const from={...fixture(1),name:"Dir/Notes.md"};
  const to={...fixture(2),name:"Other.md",title:"First Topic"};
  const cards=[from,to];
  expect(internalTarget(from,"../Other.md#First%20Topic",cards)?.id).toBe(2);
  expect(internalTarget(from,"#配置",cards)?.id).toBe(1);
  expect(internalTarget(from,"../Other.md#first-topic",[...cards,{...to,id:3}])).toBe(undefined);
  for(const path of ["../../Other.md","file:///Other.md","%2Fother.md","../Other.md#missing","../Missing.md"])
    expect(internalTarget(from,path,cards)).toBe(undefined);
});

test("path tools open context, collect text, save a shelf range and resume the feed",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.waitFor("1 / 6");
  await app.rightClick("id:reading-card");await app.chooseMenuItem("查看上下文");
  await app.waitFor("id:nearby");await app.keyboard.press("escape");await app.waitFor("1 / 6");
  await app.press("id:import-menu");await app.press("id:import-text");await app.waitFor("id:clip-text");
  await app.type("id:clip-text","Local clip");await app.press("id:save-clip");
  await app.waitFor("2 / 7");expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");await app.press("id:library");await app.press("id:shelf-filter");await app.press("id:clip-list");
  await app.keyboard.press("escape");await app.waitFor("id:clip-export");await app.press("id:group-read");
  await app.waitFor("Local clip");await app.press("id:exit-selection");await app.waitFor("2 / 7");expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("id:library");await app.press("id:bookshelf");await app.press("id:clear-criteria");
  await app.press("id:shelf-select");await app.press("id:book-0");await app.press("id:save-range");await app.press("id:group-new");
  await app.type("id:range-name","Selected notes");await app.press("id:range-save");await app.press("id:close");
  await app.press("id:library");await app.press("id:shelf-folders");await app.waitFor("Selected notes");await app.press("id:group-path-0");await app.press("id:group-read");
  await app.waitFor("id:exit-selection");
});

test("path tools read annotations without a rating and jump back to the source",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:detail");await app.press("id:add-memo");await app.type("id:memo-input","Evening notes");
  await app.press("id:memo-save");await app.waitFor("Evening notes");
  await app.keyboard.press("escape");await app.keyboard.press("escape");await app.waitFor("id:reading-card");
  await app.press("id:library");await app.press("id:study-marks");await app.press("id:browse-excerpts");
  await app.waitFor("Evening notes");await app.press("id:excerpt-memo");await app.press("id:excerpt-list");
  await app.type("id:path-filter","evening");await app.waitFor("id:excerpt-entry-0");
  await app.press("id:excerpt-entry-0");await app.press("id:excerpt-filter-source");
  await app.waitFor("id:clear-excerpt-source");await app.press("id:excerpt-shuffle");
  await app.press("id:excerpt-source");await app.waitFor("id:detail-scroll");await app.press("id:close");
  await app.waitFor("id:clear-excerpt-source");expect(app.value("id:path-filter")).toBe("evening");
  await app.waitFor("Evening notes");await app.press("id:manage-excerpts");
  await app.waitFor("id:clear-mark-source");await app.press("id:browse-excerpts");
  await app.waitFor("id:clear-excerpt-source");expect(app.value("id:path-filter")).toBe("evening");
  await app.waitFor("Evening notes");await app.press("id:paths-close");
  if(app.shows("id:workspace"))await app.press("id:close");
  await app.waitFor("id:reading-card");await app.press("id:nav-history");
  await app.press("id:history-more");await app.press("id:history-group-0");await app.waitFor("id:history-entry-0");
});

test("path tools latest changes exclude unchanged sections and imported range expands",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  let note="# Alpha\nFirst paragraph\n# Beta\nSecond paragraph";
  app.onPick(()=>[{name:"recent.md",data:new TextEncoder().encode(note)}]);
  const pick=async()=>{
    await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");
    await app.press("id:save");await app.waitFor("id:reading-card");
  };
  await pick();await app.waitFor("Alpha");
  note="# Alpha\nFirst paragraph\n# Beta\nSecond paragraph updated\n# Gamma\nNew paragraph";
  await pick();await app.waitFor("id:read-changes");await app.press("id:read-changes");
  await app.waitFor("1 / 2");await app.waitFor("Beta");await app.press("id:next");await app.waitFor("Gamma");
  await app.press("id:exit-selection");await app.waitFor("Alpha");
  await app.press("id:library");await app.press("id:shelf-filter");await app.press("id:latest-changes");
  await app.keyboard.press("escape");await app.press("id:group-read");await app.waitFor("1 / 2");
  await app.waitFor("Beta");await app.press("id:next");await app.waitFor("Gamma");
  const rule={name:"Technical",files:["file.md"],folders:["Notes/"]};
  const cards=["file.md","Notes/Today.md","Notes2/Other.md","Notes/Next/Added.txt"].map((name,i)=>({...fixture(i),name}));
  expect(matchingSources(rule,cards).map(c=>c.id)).toEqual([0,1,3]);
});

test("nested chapter links restore the intermediate detail and the initial card in both directions",async()=>{
  const app=await open("./bench/LinkHistory.tsx",{platform:"windows",width:800,height:600});
  await app.waitFor("card 1");
  for(const [action,place] of [["link","detail 2"],["link","detail 3"],["back","detail 2"],
      ["back","card 1"],["forward","detail 2"],["forward","detail 3"]]){
    await app.press("id:"+action);await app.waitFor(place);
  }
});

test("section hints, page furniture and recovery suggestions never change the original",()=>{
  const card={...fixture(1),summary:"old"};
  expect(needsLead("第二种方法","修改上述配置")).toBe(true);
  expect(needsLead("安装","独立步骤")).toBe(false);
  expect(leadFrom(card,"前提是服务可用\n这里开始操作")).toBe("配置 · 前提是服务可用");
  const next={...fixture(2),title:"验证结果"};
  expect(adjacentNote("启动服务","docker start local",next,"状态为 running")).toBe("验证结果 · 状态为 running");
  expect(adjacentNote("启动服务","docker start local",next,"```\nstat\n```")).toBe("");
  expect(leadFrom(card,"配置命令如下")).toBe("配置 · 配置命令如下");
  expect(card.summary).toBe("old");
  expect(previewText("第 7 页\n原文\n— 7 —","",false,true)).toBe("原文");
  expect(previewText("新闻\n摘要\n阅读全文","新闻",true)).toBe("摘要");
  const m={id:1,anchor:"cover:1:md-0",card:1,memo:"",start:0,quote:"Redis 端口 6379 默认值"};
  expect(quoteRange("前文 "+m.quote,m)?.start).toBe(3);
  expect(quoteRange("两次 "+m.quote+" "+m.quote,m)).toBe(null);
  const newer="Redis 端口 6380 默认值";
  expect(replacement(newer,m)?.quote).toBe(newer);
  expect(replacement(newer+" "+newer,m)).toBe(null);
  expect(replacement("无关内容",m)).toBe(null);
});

test("optimized rounds interrupt long consecutive code blocks without dropping a card",()=>{
  const cards=[1,2,3,4].map(fixture);
  const hints=new Map<number,Hint>(cards.map(c=>[c.id,[0,0,false,c.id<3]]));
  const ranked=makeRound(cards,1,[],1000,new Map(),new Set(),()=>0.5,hints);
  expect(ranked.size).toBe(4);expect(ranked.get(1)).toBe(0);
  expect(ranked.get(2)===1).toBe(false);
});

test("reselecting an outdated cover keeps the old quote until confirmed",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  let body="读书摘记".repeat(9);
  app.onPick(()=>[{name:"Repair.md",data:new TextEncoder().encode("# Repair\n"+body)}]);
  async function openNote(){
    await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");
    await app.press("id:save");await app.waitFor("id:reading-card");await app.press("id:detail");
    await app.waitFor("id:text-md-0");
  }
  await openNote();await app.drag("id:text-md-0",{x:-130});
  await app.waitFor("id:cover-answer");await app.press("id:cover-answer");await app.waitFor("id:try-answer");
  await app.press("id:close");await app.waitFor("id:reading-card");
  body="备忘段落".repeat(9);
  await openNote();await app.press("id:add-memo");await app.waitFor("id:select-link-1");
  await app.press("id:select-link-1");await app.waitFor("id:cancel-relink");await app.press("id:cancel-relink");
  await app.press("id:add-memo");await app.waitFor("id:select-link-1");await app.press("id:select-link-1");
  await app.drag("id:text-md-0",{x:-130});await app.press("id:apply-relink");
  await app.waitFor("已重新关联原文");await app.press("id:add-memo");await app.waitFor("id:uncover-1");
  expect(app.shows("id:select-link-1")).toBe(false);
  await app.press("id:preview-answer");await app.waitFor("id:answer-line-0");
});

test("fresh sample reading allows covering and revealing a phrase without a grade",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.waitFor("1 / 6");await app.press("id:detail");await app.waitFor("id:text-md-0");
  await app.drag("id:text-md-0",{x:-248,y:-74});await app.waitFor("id:cover-answer");
  await app.press("id:cover-answer");await app.press("id:try-answer");await app.waitFor("id:answer-line-0");
  await app.press("id:try-reveal");await app.waitFor("id:answer-text-0");
  expect(app.shows("id:rate-0")).toBe(false);
});

test("reference only cards leave the random feed without leaving search or ordered reading",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:810});
  await app.waitFor("1 / 6");await app.press("id:shuffle");
  await app.rightClick("id:reading-card");await app.chooseMenuItem("阅读顺序 > 不参与随机阅读");
  await app.waitFor("1 / 5");
  await app.press("id:library");await app.press("id:study-cards");await app.press("id:status-excluded");await app.press("id:reference-only");
  await app.waitFor("1 / 1");await app.waitFor("费曼学习法，用自己的话讲清楚");
  await app.rightClick("id:reading-card");await app.chooseMenuItem("阅读顺序 > 恢复参与随机阅读");
  await app.press("id:exit-selection");await app.waitUntil(()=>app.texts().some(x=>x.endsWith(" / 6")));
});

test("readable search and shelf preserve distinct paths and relative dates",()=>{
  const parents=distinguishingParents(["notes.md","a/book/notes.md","b/book/notes.md","intro.md"]);
  expect(parents.get("a/book/notes.md")).toBe("a/book");
  expect(parents.get("b/book/notes.md")).toBe("b/book");
  expect(parents.has("intro.md")).toBe(false);
  expect(shortPath("A📚_123456789.md",10)).toBe("A📚_…789.md");
  const day=new Date(2026,0,1,11);
  expect(readDate(new Date(2025,11,31,23,5).getTime()/1000,day)).toBe("昨天 23:05");
  expect(readDate(new Date(2025,11,30,23,5).getTime()/1000,day)).toBe("2025/12/30");
});

test("readable search feedback timer keeps pointer and focus independent",async()=>{
  let hits=0;
  const timer=actionTimer(()=>hits++);
  const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
  timer.start(50);timer.enter();timer.focus();timer.leave();
  await wait(90);
  expect(hits).toBe(0);
  timer.blur();await wait(90);
  expect(hits).toBe(1);
  timer.start(40);timer.enter();timer.stop();timer.leave();
  await wait(80);expect(hits).toBe(1);
});

test("readable search leaves literal URLs, command syntax and code intact",()=>{
  expect(readableSnippet("> **用途** [连接](https://example.org)\n| 键 | 值 |\n| --- | --- |","a.md","body","连接")).toBe("用途 连接 键 · 值");
  expect(readableSnippet("a || b && x_y","a.md","code","b")).toBe("a || b && x_y");
  expect(readableSnippet("[连接](https://example.org)","a.md","body","example")).toContain("example.org");
});

test("continuous headings preserve source numbers and only number plain Markdown notes",()=>{
  const named=(title:string)=>({title,name:"setup.md"});
  const original=chapterTitles(["前言","1、设置","2.3 Redis 安全基线"].map(named));
  expect([original(0),original(1),original(2)]).toEqual(["前言","1、设置","2.3 Redis 安全基线"]);
  const simple=chapterTitles(["设置","显示"].map(named));
  expect(simple(0)).toBe("1、设置");
  expect(simple(1)).toBe("2、显示");
});

test("folded contents retain the position of nested chapters",()=>{
  const list=[fixture(1),fixture(4),{...fixture(7),trail:"Other"}];
  const tree=noteTree(list,"1.md"),indices=new Map(list.map((card,i)=>[card.id,i]));
  const open=outlineRows(tree,indices,new Set());
  expect(open[2].depth).toBe(2);
  const folded=outlineRows(tree,indices,new Set([tree[0].key]));
  expect(folded.length).toBe(3);
  expect(folded[0].start).toBe(0);expect(folded[0].end).toBe(1);
  expect(folded[1].start).toBe(2);
});

test("import previews keep matching lines out of changes and flag lost excerpts",()=>{
  const diff=changedLines("a\nold\nb\nc\nd","a\nnew\nb\nmore\nc\nd");
  expect(diff.removed).toBe(1);expect(diff.added).toBe(2);
  expect(diff.preview[2].line).toBe(4);
  expect(unmatchedQuotes("保留 **这里**",[{quote:"保留这里"},{quote:"旧摘录"},{quote:""}])).toBe(1);
  const large=changedLines("a\n".repeat(600),"b\n".repeat(600));
  expect(large.coarse).toBe(true);expect(large.preview.length).toBe(6);
});

test("checkpoint drains writes and relocates only a single unchanged paragraph",async()=>{
  const card=fixture(14),line="Only this paragraph remains unchanged.";
  let raw="";
  const prefs={getItem:async()=>raw,setItem:async(_:string,text:string)=>{await Promise.resolve();raw=text;}};
  const pos=createPosition(prefs,"isolated",()=>{throw new Error("unexpected failure");});
  pos.enter(card,"First\n"+line,true,true);
  pos.scroll(421);pos.page(8);pos.bookmark(fingerprint(card,line),47);
  await pos.flush();
  expect(raw.includes(line)).toBe(false);
  const again=createPosition(prefs,"isolated",()=>{});
  let resumed=false;
  await again.load((entry,file,ordered)=>{
    resumed=file&&ordered;
    const text="First\nAdded paragraph\n"+line;
    expect(relocate(card,text,entry)).toBe(Math.round(100*text.indexOf(line)/text.length));
    expect(relocate(card,text+"\n"+line,entry)).toBe(null);
    expect(relocate(card,"new content",entry)).toBe(null);
    expect(relocate({...card,rss:true},text,entry)).toBe(null);
    expect(relocate({...card,name:"offline.pdf"},text,entry)).toBe(null);
  });
  expect(resumed).toBe(true);
  expect(again.y()).toBe(421);
  expect(again.lastPage()).toBe(8);
});

test("preview keeps code lines, removes isolated page and RSS controls and labels thin notes",()=>{
  const prose="第一部分说明了怎样在本机上安全地准备一份副本\n接着可以检查具体内容";
  const fenced="~~~text\n"+prose+"\n~~~";
  expect(previewText("\n1 / 22\n"+prose+"\n"+fenced+"\n2 / 22\n","",false,true)).toBe(prose.replace("\n","")+"\n"+fenced);
  expect(previewText("新闻\n正文\n\n阅读全文\n\n查看原文\n","新闻",true)).toBe("正文");
  expect(previewText("正文提醒你阅读全文","新闻",true)).toBe("正文提醒你阅读全文");
  expect(previewText("阅读全文\n","",true)).toBe("阅读全文\n");
  const next={...fixture(1),title:"缓存策略"};
  expect(adjacentNote("缓存","如下所示：",next,"按最近使用时间清理")).toBe("缓存策略 · 按最近使用时间清理");
  expect(adjacentNote("缓存","如下所示：",next,"命令\n~~~\nsecret\n~~~")).toBe("");
});

test("backup policy retains failure time by library and clears it only after a verified point",async()=>{
  const store=new Map<string,string>();
  const prefs={restricted:false,getItem:async(k:string)=>store.get(k)??null,
    setItem:async(k:string,v:string)=>{store.set(k,v);},removeItem:async(k:string)=>{store.delete(k);}};
  let fail=true,attempts=0;
  const points:number[]=[];
  function make(key:string){
    const db={storagePath:()=>key,updateChannel:()=>"standard",restorePoints:()=>JSON.stringify({value:points}),trashPoints:()=>'{"value":[]}',
      startMaintenance:()=>{attempts++;if(fail)throw Error("example-private-path");return '{"value":true}';},
      pollDav:()=>{points.unshift(Date.now());return JSON.stringify({value:{point:points[0]}});}};
    const log={opened:signal(false),add:()=>{},error:()=>{}};
    return createDav(db as unknown as Parameters<typeof createDav>[0],prefs,log as unknown as Parameters<typeof createDav>[2],()=>{});
  }
  const first=make("one");
  first.maintain("backup");first.clear();await first.checkpoint();
  expect(first.backupFailed()>0).toBe(true);
  expect([...store.values()].join("").includes("example-private-path")).toBe(false);
  const again=make("one"),other=make("two");await Promise.resolve();await Promise.resolve();
  expect(again.backupFailed()).toBe(first.backupFailed());expect(other.backupFailed()).toBe(0);
  fail=false;
  again.maintain("backup");again.maintain("backup");
  await new Promise<void>(done=>setTimeout(done,230));await again.checkpoint();
  expect(again.backupFailed()).toBe(0);expect(again.points().length).toBe(1);
  again.maintain("backup");expect(attempts).toBe(2);
  expect(store.has("feedlearn.maintenance.v2:one.backupFailed")).toBe(false);
});

test("auto sync coalesces edits and keeps a durable pending bit after an interrupted handoff",async()=>{
  const store=new Map<string,string>();
  const prefs={restricted:false,getItem:async(k:string)=>store.get(k)??null,
    setItem:async(k:string,v:string)=>{store.set(k,v);},removeItem:async(k:string)=>{store.delete(k);}};
  let sends=0;
  const db={storagePath:()=>"sandbox",updateChannel:()=>"standard",restorePoints:()=>'{"value":[]}',trashPoints:()=>'{"value":[]}',
    davAccount:()=>'{"value":{"address":"https://example.invalid","user":"example"}}',
    startDav:()=>{sends++;throw new Error("timeout");}};
  const log={add:()=>{},error:()=>{}};
  const make=()=>createDav(db as unknown as Parameters<typeof createDav>[0],prefs,log as unknown as Parameters<typeof createDav>[2],()=>{});
  const d=make();
  await Promise.resolve();await Promise.resolve();
  const stop=d.schedule(()=>false);
  d.changed();d.focus(false);expect(sends).toBe(0);d.focus(true);
  d.configure({sync:true});d.changed();d.changed();
  await d.checkpoint();
  d.focus(false);d.focus(false);
  expect(sends).toBe(1);
  expect(d.pending()).toBe(true);
  expect(store.get("feedlearn.maintenance.v2:sandbox.pending")).toBe("1");
  stop();
  const reopened=make();
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  expect(reopened.pending()).toBe(true);
  const blocked=reopened.schedule(()=>true);
  reopened.focus(false);expect(sends).toBe(1);
  reopened.configure({sync:false});await reopened.checkpoint();
  expect(store.has("feedlearn.maintenance.v2:sandbox.pending")).toBe(false);
  blocked();
});

test("long identical runs and repeated RSS titles keep every card and the original anchor",()=>{
  const cards=Array.from({length:110},(_,i)=>({...fixture(i+1),name:"n"+i+".md"}));
  const hints=new Map<number,Hint>(cards.map(c=>[c.id,[c.id===109?51:9,0,false]]));
  const order=makeRound(cards,1,[],1000,new Map(),new Set(),()=>0.5,hints);
  expect(order.size).toBe(110);
  expect(order.get(1)).toBe(0);
  expect((order.get(109)??110)<108).toBe(true);
  const rss=cards.slice(0,3).map((c,i)=>({...c,rss:true,title:i===2?"不同的文章":"Same article everywhere"}));
  expect([...makeRound(rss,1,[],1000,new Map(),new Set(),()=>0.5).keys()]).toEqual([1,3,2]);
});
