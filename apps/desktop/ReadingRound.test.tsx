import {samplePdf} from "./pdfFixture";
import {activeDelays,type Hint} from "./features/reader/rounds";
import {passages} from "./features/reader/passages";
import {expect,test,open} from "nsh/test";
import type {Card} from "./reader";
import {safeUpdates} from "./features/notes/watch";
import {displayExcerpt,makeRound,restoreRound,orderedCards,contextLabel,parseRound} from "./features/reader/rounds";

function fixture(id:number):Card{
  return {id,name:(id%3)+".md",title:"配置",trail:"Linux / Nginx",summary:"x",sample:false,rss:false,
    favorite:false,mastered:false,later:false,dismissed:false,lastRead:null};
}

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
  await app.press("id:books-random");
  await app.waitFor("id:shuffle");
  await app.press("id:next");
  expect(app.shows("One")).toBe(false);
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
  await app.waitFor("恢复顺序");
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
  await app.press("id:detail");await app.waitFor("id:continuous");await app.press("id:continuous");
  await app.waitFor("id:book-list");await app.type("id:book-number","3");await app.press("id:book-jump");
  await app.press("id:book-back");await app.waitFor("id:detail-scroll");
  await app.keyboard.press("escape");await app.waitFor("id:reading-card");
  expect(app.texts()).toContain("First");
  await app.press("id:library");await app.waitFor("id:note-audit");await app.press("id:note-audit");
  await app.waitFor("id:source-issues");await app.press("id:note-source-0");await app.waitFor("id:source-state");
  expect(app.texts()).toContain("本机未关联");
  await app.press("id:source-close");await app.waitFor("id:note-list");
});

test("context reading renders adjacent physical pages and keeps the original preview",async()=>{
  const app=await open("./App.tsx",{width:1100,height:820});
  const data=samplePdf(["BT /F 12 Tf 50 730 Td (First) Tj ET","BT /F 12 Tf 50 730 Td (Second) Tj ET"]);
  app.onPick(()=>[{name:"Two.pdf",data}]);
  await app.press("id:import-menu");await app.press("id:import");await app.waitFor("确认导入");
  await app.press("id:save");await app.wait(400);
  await app.press("id:detail");await app.waitFor("id:pdf-original");await app.press("id:pdf-original");
  await app.waitFor("id:pdf-image");await app.press("id:continuous");await app.waitFor("id:book-list");
  await app.type("id:book-number","2");await app.press("id:book-jump");
  await app.waitFor("id:book-image-2");await app.press("id:book-fit");await app.press("id:book-back");
  await app.waitFor("id:pdf-image");
});
