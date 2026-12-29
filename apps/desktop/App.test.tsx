import {droppedPath,sharedName} from "./features/import/incoming";
import { createTasks } from "./features/Tasks";
import { signal } from "nsh";
import { readingControls } from "./features/reader/controls";
import { createPictures } from "./features/reader/pictures";
import { calendar } from "./features/study/learning";
import { cacheSummary,summaryLimit } from "./features/reader/queue";
import { samplePdf } from "./pdfFixture";
import { noteDocument, webTarget } from "./features/reader/NoteText";
import {TextView} from "nsh/base";
import {mathMarkdown,type FormulaSpan} from "./features/reader/formulas";
import {questions} from "./features/study/Practice";
import { sourceTree } from "./features/notes/outline";
import { createNotes } from "./features/notes/notes";
import { expect, open, test } from "nsh/test";
import { quoteRange } from "./features/reader/AnnotatedText";
import {belongs,folderCopies} from "./features/notes/directories";

test("management list expands a directory without opening its actions, on wide and compact screens",async()=>{
  for(const width of [960,360]){
    const app=await open("./bench/LocalSources.tsx",{platform:"windows",width,height:720});
    await app.press("id:directory-open-0");
    await app.waitFor("id:directory-open-1");
    await app.press("id:directory-open-1");
    expect(app.texts()).toContain("first.md");
    expect(app.shows("id:directory-popup")).toBe(false);
    await app.press("id:directory-more-1");
    await app.waitFor("id:directory-popup");
    expect(app.shows("id:directory-scan")).toBe(false);
    expect(app.shows("id:directory-copy")).toBe(true);
    const box=app.layout("id:directory-popup")!;
    expect(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=721).toBe(true);
    await app.press("id:directory-cache");
    await app.waitFor("id:directory-confirm");
    await app.press("id:directory-close");
    await app.press("id:directory-open-1");
    expect(app.shows("first.md")).toBe(false);
    await app.press("id:directory-more-0");
    await app.waitFor("id:directory-scan");
    await app.press("id:directory-copy");
    await app.waitFor("id:directory-confirm");
    await app.press("id:directory-close");
    await app.press("id:directory-open-0");
    expect(app.shows("id:directory-open-1")).toBe(false);
  }
});

test("context reading renders pointer hints and centered feedback",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.hover("id:search");
  await app.wait(440);
  const search=app.layout("id:search")!,top=app.layout("id:pointer-hint")!;
  expect(Math.abs(top.y-search.y-search.height/2-16)<2).toBe(true);
  expect(top.x+top.width<=1120).toBe(true);
  await app.hover("id:favorite");
  await app.wait(440);
  const button=app.layout("id:favorite")!,hint=app.layout("id:pointer-hint")!;
  expect(Math.abs(hint.x-button.x-button.width/2)<2).toBe(true);
  expect(Math.abs(hint.y+hint.height+16-button.y-button.height/2)<2).toBe(true);
  const label="id:favorite >> text:收藏";
  await app.hover(label);
  const moved=app.layout("id:pointer-hint")!,text=app.layout(label)!;
  expect(moved.x>hint.x+5&&Math.abs(moved.x-text.x-text.width/2)<2).toBe(true);
  await app.press("id:favorite");
  expect(app.shows("id:pointer-hint")).toBe(false);
  await app.press("id:favorite");
  await app.waitFor("id:undo-flag");
  const bar=app.layout("id:flag-feedback")!;
  expect(Math.abs(bar.x+bar.width/2-560)<2).toBe(true);
  expect(Math.abs(bar.y+bar.height-728)<2).toBe(true);
  await app.press("id:undo-flag");
  expect(app.shows("id:flag-feedback")).toBe(false);
});

test("tall image hover stays inside the window and scrolling dismisses it",async()=>{
  for(const [mode,id] of [["rss","zoom-0"],["image","zoom-0"],["book","book-art-1/0"],
    ["original","source-image--1/0"],["preview","zoom-0"]]){
    const app=await open("./bench/LocalSources.tsx",{platform:"windows",width:660,height:720});
    await app.press("id:"+mode+"-mode");
    const target="id:"+id;
    await app.waitFor(target);
    await app.hover(target);
    await app.waitFor("id:zoom-hint");
    const hint=app.layout("id:zoom-hint")!;
    expect(hint.y>(mode==="preview"?160:300)&&hint.y+hint.height<=720).toBe(true);
    const y=app.layout(target)!.y;
    await app.wheel(target,{y:1});
    await app.wait(200);
    expect(app.layout(target)!.y<y).toBe(true);
    expect(app.shows("id:zoom-hint")).toBe(false);
    await app.scroll("id:image-scroll",mode==="preview"?100:420);
    await app.wait(150);
    expect(app.layout(target)!.y<y-(mode==="preview"?75:300)).toBe(true);
    await app.hover(target);
    await app.waitFor("id:zoom-hint");
    const moved=app.layout("id:zoom-hint")!;
    expect(moved.y>=0&&moved.y+moved.height<=720).toBe(true);
  }
});

test("management list copies only matching descendants and continues past a missing file",async()=>{
  const dir={root:"root",prefix:"a/",label:"a"};
  const items=["a/1.md","ab/1.md","a/b/2.pdf","a/skip.txt","a/3.md"].map((relative,id)=>({
    id,revision:2,root:"root",relative,name:relative
  }));
  expect(belongs({...items[0],root:"other"},dir)).toBe(false);
  const seen:string[]=[];
  const job=folderCopies({noteSource:(op:string,name:string)=>{
    if(op==="folderCopy"){
      seen.push(name);
      if(name==="a/1.md")throw Error("missing");
      if(name==="a/3.md")return '{"value":false}';
    }
    return '{"value":true}';
  }} as unknown as Parameters<typeof folderCopies>[0],()=>{});
  job.start(dir,items);
  await new Promise<void>(done=>setTimeout(done,120));
  expect(seen).toEqual(["a/1.md","a/b/2.pdf","a/3.md"]);
  expect(job.report()?.failed).toBe(1);
  expect(job.report()?.saved).toBe(1);
  expect(job.report()?.skipped).toBe(1);
  job.start(dir,items);job.stop();
  expect(job.report()?.stopped).toBe(true);
  expect(job.report()?.done).toBe(0);
});

test("management list defers counts and rejects stale source selections",()=>{
  type Args=Parameters<typeof createNotes>;
  const entries=[
    {id:2,name:"Clips/example.md",revision:1,root:null,relative:null},
    {id:1,name:"docs [1]/a.md",revision:1,root:"docs",relative:"a.md"},
  ];
  const rows=entries.map(n=>({...n,active:2,archived:1,favorites:1}));
  const calls:string[]=[];
  const db={
    noteSource:(op:string,id:string)=>{
      calls.push(op);
      if(op==="noteSelection"){
        const ids=new Set<number>(JSON.parse(id));
        return JSON.stringify({value:rows.filter(n=>ids.has(n.id))});
      }
      return JSON.stringify({value:op==="noteCatalog"?entries:rows.find(n=>String(n.id)===id)});
    },
    notes:()=>{calls.push("counts");return JSON.stringify({value:rows});},
  } as unknown as Args[0];
  let failed=false;
  const host={overlay:()=>"",show:()=>calls.push("show"),guard:(f:()=>void)=>{
    try{f();}catch{failed=true;}
  }} as unknown as Args[1];
  const notes=createNotes(db,host);
  notes.open();
  notes.openRoot("docs");
  expect(notes.filtered().length).toBe(1);
  notes.openRoot("");
  expect(calls.join(",")).toBe("noteCatalog,show");
  notes.inspect(notes.imports()[0]);
  expect(notes.detail()?.archived).toBe(1);
  expect(calls.join(",")).toBe("noteCatalog,show,noteInfo");
  notes.stepBack();
  const directory=notes.rows()[0].folder!;
  notes.confirmDirectory(directory);
  expect(notes.deleting().map(n=>n.id)).toEqual([1]);
  notes.cancelRemoval();
  expect(notes.deleting().length).toBe(0);
  notes.toggleAll();
  notes.confirm();
  expect(failed).toBe(false);
  expect(notes.deleting().length).toBe(2);
  expect(notes.deleting()[1].favorites).toBe(1);
  expect(calls.includes("noteSelection")).toBe(true);
  expect(calls.includes("counts")).toBe(false);
  notes.deleting.set([]);
  rows[1].revision++;
  notes.confirm();
  expect(failed).toBe(true);
  expect(notes.deleting().length).toBe(0);
});

test("incoming local files keep Unicode, reject non-local drops and sanitize shared subjects",()=>{
  expect(droppedPath("file:///V:/docs/%E4%B9%A6%20A.md")).toBe("V:\\docs\\书 A.md");
  for(const uri of ["https://example.org/a","file://host/a","file:///C:/%2e%2e/a","file:///D:/bad%2fpath","file:///C:/a.txt:stream","file:///D:/a%"])
    expect(droppedPath(uri)).toBe("");
  expect(sharedName("../note:1").includes("/")).toBe(false);
});
test("winflow reader hides toolbar shortcuts while preserving keyboard access in full text",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.waitFor("id:detail");
  expect(app.shows("id:tasks")).toBe(false);
  expect(app.shows("id:quick-open")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("id:detail-page");
  expect(app.shows("id:tasks")||app.shows("id:task-toast")).toBe(false);
  await app.keyboard.press("mod+shift+t");
  await app.waitFor("id:task-popup");
  await app.press("id:tasks-close");
  await app.waitUntil(()=>!app.shows("id:task-popup"));
  await app.keyboard.press("mod+p");
  await app.waitFor("id:quick-palette");
  await app.press("id:quick-close");
  await app.waitUntil(()=>!app.shows("id:quick-palette"));
  await app.press("id:close");
  await app.waitFor("id:detail");
  expect(app.shows("id:tasks")).toBe(false);
});
test("quick open, keyboard selection and searchable settings share routes",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1024,height:740});
  await app.waitFor("id:settings");
  await app.keyboard.press("mod+p");
  await app.waitFor("id:quick-palette");
  await app.keyboard.press("enter");
  await app.waitFor("id:query");
  await app.press("id:close");
  await app.press("id:settings");
  await app.waitFor("id:find-settings");
  await app.type("id:find-settings","WebDAV");
  await app.waitFor("id:settings-data");
  expect(app.shows("id:settings-reading")).toBe(false);
  await app.press("id:settings-data");
  await app.waitFor("id:change-storage");
  await app.press("id:workspace-rail");
  await app.wait(240);
  expect(app.shows("id:find-settings")).toBe(false);
  await app.press("id:settings-reading");
  await app.waitFor("id:reading-preview");
  await app.press("id:workspace-rail");
  await app.waitFor("id:find-settings");
});
test("existing quick open binding does not replace old shortcuts",async()=>{
  const raw=JSON.stringify({keys:{l:"mod+p"}});
  const prefs={restricted:false,getItem:async()=>raw,setItem:async()=>{},removeItem:async()=>{}};
  const c=readingControls(prefs,()=>{});
  await Promise.resolve();
  expect(c.keys().l).toBe("mod+p");
  expect(c.keys().quick).toBe("mod+shift+p");
});
test("shortcut preferences migrate, persist and reset without losing reader width",async()=>{
  let raw=JSON.stringify({keys:{f:"z",l:"l",m:"m",h:"h"},width:800});
  const prefs={restricted:false,getItem:async()=>raw,setItem:async(_:string,value:string)=>{raw=value;},removeItem:async()=>{}};
  async function load(){
    const controls=readingControls(prefs,()=>{});
    await Promise.resolve();
    return controls;
  }
  const first=await load();
  expect(first.keys().f).toBe("z");
  expect(first.keys().down).toBe("down");
  expect(first.setKey("search","z")).toBe(false);
  expect(first.setKey("search","mod+shift+p")).toBe(true);
  await Promise.resolve();
  const second=await load();
  expect(second.label("search")).toBe("Ctrl+Shift+P");
  second.reset();
  await Promise.resolve();
  const restored=await load();
  expect(restored.keys().f).toBe("f");
  expect(restored.keys().search).toBe("mod+k");
  expect(restored.width()).toBe(800);
});

test("calendar fills inactive days across the year and summary cache remains bounded",()=>{
  const series=calendar([{day:"2025-12-31",cards:1,opens:2,seconds:12,ratings:[1,0,0]}],7,new Date(2026,0,2));
  expect(series[0].day).toBe("2025-12-27");
  expect(series[4].seconds).toBe(12);
  expect(series[5].seconds).toBe(0);
  expect(series[6].day).toBe("2026-01-02");
  const map=new Map<number,string>();
  for(let i=0;i<6000;i++)cacheSummary(map,i,String(i));
  expect(map.size).toBe(summaryLimit);
  expect(map.has(0)).toBe(false);
  expect(map.get(5999)).toBe("5999");
});

test("short excerpts keep the full text link nearby and the pager fixed",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  const note="# 短章\n只写一行。\n# 长章\n"+"一段足够长的正文。".repeat(180);
  app.onPick(()=>[{name:"节选.md",data:new TextEncoder().encode(note)}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("确认导入");
  await app.waitFor("短章");
  const excerpt=app.layout("id:summary")!;
  const link=app.layout("id:detail")!;
  const next=app.layout("id:next")!;
  expect(Math.abs(link.x+link.width-excerpt.x-excerpt.width)<1).toBe(true);
  expect(excerpt.height>0 && excerpt.height<100 && link.y>=excerpt.y+excerpt.height-1).toBe(true);
  expect(link.y-excerpt.y<110).toBe(true);
  const progress=()=>app.layout("id:reading-progress")!.width;
  const start=progress();
  await app.press("id:next");
  await app.waitFor("长章");
  expect(progress()>start).toBe(true);
  expect(app.layout("id:next")!.y).toBe(next.y);
  expect(app.layout("id:detail")!.y+link.height<=next.y).toBe(true);
});

test("winflow reader review feedback advances and opens the matching practice queue from statistics",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:nav-smart");
  await app.waitFor("id:rate-0");
  await app.press("id:rate-0");
  await app.waitFor("已评 1");
  const rated=app.layout("id:reading-progress")!.width;
  expect(rated>0).toBe(true);
  await app.keyboard.press("3");
  await app.waitFor("已评 2");
  expect(app.layout("id:reading-progress")!.width>rated).toBe(true);
  await app.press("id:review-stats");
  await app.waitFor("学习趋势");
  await app.press("id:period-30");
  await app.press("id:stats-count");
  await app.waitFor("薄弱卡片  1");
  await app.press("id:start-weak");
  await app.waitFor("薄弱卡片");
  await app.wait(350);
  await app.press("id:rate-2");
  await app.waitFor("已评 1");
  await app.press("id:shuffle");
  await app.waitFor("当前范围没有可回顾的卡片");
  await app.press("id:review-scope");
  await app.chooseMenuItem("到期复习");
  await app.waitFor("暂时没有到期卡片");
  await app.press("id:review-scope");
  await app.chooseMenuItem("综合回顾");
  await app.waitFor("id:rate-1");
});

test("annotation offsets follow unique edits and reject ambiguous replacements",()=>{
  const m={id:1,card:1,start:0,quote:"位置",memo:"",anchor:"plain"};
  expect(quoteRange("🌱位置",m)?.start).toBe(2);
  expect(quoteRange("更新位置和位置",m)).toBe(null);
  expect(quoteRange("更新",m)).toBe(null);
});
test("mouse selection stores a highlight, accepts a memo and deletes the selected record",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  const data=new TextEncoder().encode("# Selection\n"+"读书摘记".repeat(9));
  app.onPick(()=>[{name:"Selection.md",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("Selection");
  await app.press("id:detail");
  await app.waitFor("id:text-md-0");
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:passage-tools")).toBe(false);
  await app.drag("id:text-md-0",{x:-130});
  await app.waitFor("id:passage-tools");
  expect(app.shows("id:passage-memo")).toBe(true);
  expect(app.shows("id:cover-answer")).toBe(true);
  await app.waitFor("id:highlight");
  await app.press("id:highlight");
  await app.waitFor("批注 1");
  expect(app.shows("id:nav-marks")).toBe(false);
  expect(app.shows("id:passage-tools")).toBe(false);
  await app.press("id:close");
  await app.press("id:library");
  await app.press("id:study-marks");
  await app.waitFor("id:memo-actions-1");
  await app.press("id:memo-actions-1");
  await app.press("id:memo-edit-1");
  await app.type("id:memo-input","First idea");
  await app.press("id:memo-save");
  await app.waitFor("First idea");
  await app.waitFor("id:memo-actions-2");
  await app.press("id:memo-actions-1");
  await app.press("id:memo-delete-1");
  await app.press("确认删除");
  await app.waitUntil(()=>!app.shows("id:memo-actions-1"));
  await app.waitFor("First idea");
  await app.press("id:memo-actions-2");
  await app.press("id:memo-delete-2");
  await app.press("确认删除");
  await app.waitUntil(()=>!app.shows("id:memo-actions-2"));
  await app.press("id:study-close");
  await app.press("id:detail");
  await app.waitFor("批注");
  expect(app.shows("批注 1")).toBe(false);
});
test("right click on the highlighted run removes just the highlight and keeps its memo",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  app.onPick(()=>[{name:"Range.md",data:new TextEncoder().encode("# Focus\n"+"摘录".repeat(28))}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("Focus");
  await app.press("id:detail");
  await app.waitFor("id:text-md-0");
  await app.drag("id:text-md-0",{x:-320});
  await app.waitFor("id:highlight");
  await app.press("id:highlight");
  await app.waitFor("批注 1");
  await app.press("id:add-memo");
  await app.waitFor("id:edit-1");
  const quote=app.texts().find(t=>/^[摘录]+$/.test(t) && t.length<56)!;
  expect(!!quote).toBe(true);
  expect(app.shows("id:memo-input")).toBe(false);
  await app.press("id:edit-1");
  await app.type("id:memo-input","Keep the note");
  await app.press("id:memo-save");
  await app.press("id:drawer-close");
  await app.wait(250);
  await app.hover(quote);
  await app.waitFor("id:passage-tools");
  await app.waitFor("编辑批注");
  await app.rightClick(quote);
  await app.chooseMenuItem("取消高亮");
  await app.waitFor("已取消高亮");
  await app.press("id:add-memo");
  await app.waitFor("Keep the note");
  expect(app.shows("id:unmark-1")).toBe(false);
});
test("task notifications follow running background work, not stored results",()=>{
  const busy=signal(false),screen=signal(""),quiet=()=>false;
  const refreshing=signal(false),scanning=signal(false);
  // Looking up available images when opening settings is local page state.
  const scanningTargets=signal(false);
  const cache={busy,progress:()=>({done:1,total:3,failed:0}),scanning:scanningTargets,cancel:()=>busy.set(false)};
  const tasks=createTasks({
    imageCache:cache,overlay:screen,settingsPage:()=>"images",imports:{progress:quiet,busy:quiet},pdf:{progress:quiet},
    notes:{images:{busy:quiet}},folder:{watch:{busy:quiet},progress:quiet,scanning,reset:()=>scanning.set(false),scan:quiet,scanError:()=>""},
    feeds:{refreshing,status:()=>"completed",stop:()=>refreshing.set(false)},transfer:{dav:{busy:quiet}}
  } as unknown as Parameters<typeof createTasks>[0]);
  expect(tasks.list().length).toBe(2);
  expect(tasks.running().length).toBe(0);
  scanningTargets.set(true);
  expect(tasks.running().length).toBe(0);
  scanningTargets.set(false);
  busy.set(true);
  expect(tasks.background()[0].info.includes("1/3")).toBe(true);
  screen.set("settings");
  expect(tasks.background().length).toBe(0);
  expect(tasks.running().length).toBe(1);
  screen.set("");
  tasks.hidden.set(true);
  expect(tasks.hidden()).toBe(true);
  expect(busy()).toBe(true);
  tasks.running()[0].cancel!();
  expect(tasks.background().length).toBe(0);
  expect(tasks.hidden()).toBe(false);
  screen.set("feeds");refreshing.set(true);
  expect(tasks.background().length).toBe(0);
  screen.set("folder");scanning.set(true);
  expect(tasks.background().length).toBe(1);
  screen.set("notes");
  expect(tasks.background().length).toBe(2);
  tasks.background().find(t=>t.name==="订阅管理")!.cancel!();
  expect(refreshing()).toBe(false);
  expect(scanning()).toBe(true);
  tasks.background()[0].cancel!();
  expect(tasks.running().length).toBe(0);
});
test("winflow reader import menu and management routes keep the full workspace visible",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:890,height:660});
  await app.setViewport(890,660);
  await app.wait(280);
  await app.press("id:import-menu");
  await app.waitFor("id:import");
  expect(app.layout("id:import-options")!.y<app.layout("id:import-menu")!.y).toBe(true);
  expect(app.shows("id:dialog-panel")).toBe(false);
  await app.press("id:import-folder");
  await app.waitFor("id:folder-start");
  for(const id of ["library-notes","library-feeds","study-cards","library-archive","study-stats","library-notes"]){
    await app.press("id:"+id);
    expect(app.shows("id:workspace")).toBe(true);
    expect(app.layout("id:workspace")!.height).toBe(660);
  }
  expect(app.shows("id:library-transfer")).toBe(false);
  await app.press("id:close");
  await app.waitFor("id:import-menu");
  await app.press("id:import-menu");
  await app.press("id:import-feed");
  await app.waitFor("id:feed-auto");
});
test("winflow reader creates and toggles a colored tag on one card from card and detail",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:card-tags");
  expect(app.layout("id:tag-popup")!.y>=app.layout("id:card-tags")!.y+app.layout("id:card-tags")!.height).toBe(true);
  await app.type("id:tag-name","Review soon");
  await app.press("id:tone-2");
  await app.press("id:tag-create");
  await app.waitFor("id:tag-1");
  await app.press("id:tags-close");
  await app.waitFor("Review soon");
  await app.press("id:next");
  expect(app.shows("Review soon")).toBe(false);
  await app.press("id:prev");
  await app.press("id:detail");
  await app.press("id:card-tags");
  await app.waitFor("Review soon");
  expect(app.accessibility("id:tag-1")?.selected).toBe(true);
  await app.press("id:tag-1");
  expect(app.accessibility("id:tag-1")?.selected).toBe(false);
  await app.press("id:tags-close");
  expect(app.shows("Review soon")).toBe(false);
  await app.press("id:card-tags");
  await app.press("id:tag-1");
  await app.press("id:tags-manage");
  await app.waitFor("id:label-open-1");
  await app.rightClick("id:label-open-1");await app.chooseMenuItem("编辑");
  await app.waitFor("id:label-name");await app.press("id:label-cancel");
  await app.press("id:study-cards");
  await app.press("id:card-filter");await app.press("id:filter-label-1");await app.keyboard.press("escape");
  await app.waitFor("Review soon · 1 张");
  expect(app.shows("id:batch-tools")).toBe(false);
});
test("study labels, bulk flags and source scoped search",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:library");
  await app.press("id:study-cards");
  await app.waitFor("id:study-labels");
  await app.press("id:study-labels");
  await app.press("id:label-new");await app.type("id:label-name","Reading");
  await app.press("id:tone-2");
  await app.press("id:label-save");
  await app.waitFor("Reading");
  await app.press("id:study-cards");
  await app.press("id:card-multi");await app.press("id:study-all");
  await app.press("id:batch-add");
  await app.chooseMenuItem("# Reading");
  await app.press("id:card-filter");await app.press("id:filter-label-1");await app.keyboard.press("escape");
  await app.press("id:card-multi");await app.press("id:study-all");
  await app.press("id:batch-flag");
  await app.chooseMenuItem("收藏");
  await app.press("id:study-close");
  await app.waitFor("已收藏");
  await app.press("id:search");await app.waitFor("id:query");
  expect(app.shows("id:scope-search-notes")).toBe(false);
  await app.press("id:search-more");await app.waitFor("id:scope-search-notes");
  expect(app.shows("id:scope-search-rss")).toBe(false);
  await app.press("id:close");await app.press("id:library");await app.press("id:library-feeds");
  await app.type("id:feed-url","https://example.org/news.xml");await app.press("id:feed-add");
  await app.waitFor("已添加，点击刷新获取内容");await app.press("id:close");
  await app.press("id:search");
  await app.press("id:search-more");await app.waitFor("id:scope-search-rss");
  await app.press("id:scope-search-rss");
  await app.waitFor("0 张匹配的卡片");
  await app.press("id:scope-search-favorite");
  await app.waitFor("6 张匹配的卡片");
});
test("winflow reader annotations, progress, reading modes and focus mode",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:detail");
  await app.waitFor("id:add-memo");
  await app.press("id:add-memo");
  await app.waitFor("id:memo-input");
  await app.type("id:memo-input","Keep this thought");
  await app.press("id:memo-save");
  await app.waitFor("Keep this thought");
  await app.press("id:drawer-close");
  await app.press("id:close");
  await app.waitFor("批注 1");
  await app.press("id:card-memo");
  await app.waitFor("Keep this thought");
  expect(app.shows("id:memo-input")).toBe(false);
  await app.press("id:edit-1");
  await app.waitFor("id:memo-input");
  await app.press("id:memo-back");
  await app.press("id:new-memo");
  await app.type("id:memo-input","Second idea");
  await app.press("id:memo-save");
  await app.waitFor("Second idea");
  expect(app.shows("Keep this thought")).toBe(true);
  await app.press("id:all-memos");
  await app.press("id:study-stats");
  await app.waitFor("今日阅读");
  await app.press("id:study-marks");
  await app.press("id:memo-jump-1");
  await app.waitFor("id:detail-scroll");
  await app.press("id:detail-actions");await app.chooseMenuItem("专注");
  expect(app.shows("id:sidebar")).toBe(false);
  expect(app.shows("id:prev-chapter")||app.shows("id:next-chapter")).toBe(false);
  await app.keyboard.press("right");await app.waitFor("id:book-focus-1");
  await app.keyboard.press("left");await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.waitFor("费曼学习法，用自己的话讲清楚");
  await app.press("id:chapters");await app.waitFor("id:toc-1");await app.press("id:toc-1");
  await app.waitFor("给未来的自己留一点上下文");
  await app.press("id:chapters");await app.waitFor("id:toc-0");await app.press("id:toc-0");
  await app.waitFor("费曼学习法，用自己的话讲清楚");
  await app.press("id:detail-actions");await app.chooseMenuItem("退出专注");
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:close");
  await app.waitFor("id:memo-jump-1");
  await app.press("id:study-close");
  await app.waitFor("id:detail-scroll");
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:close");
  await app.waitFor("id:sidebar");
});
test("long code can fold and copy the full block while collapsed",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  const code=Array.from({length:20},(_,i)=>"let x"+i+" = "+i+";").join("\n");
  app.onPick(()=>[{name:"Code.md",data:new TextEncoder().encode("# Example\n~~~rust\n"+code+"\n~~~")}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("Example");
  await app.press("id:detail");
  await app.waitFor("id:code-toggle");
  await app.waitFor("id:line-numbers");
  expect(app.shows("id:code-wrap")).toBe(false);
  expect(app.shows("id:code-continuation")).toBe(false);
  await app.press("id:code-copy");
  await app.wait(200);
  expect(app.clipboardItem()?.text.trim()).toBe(code);
  await app.press("id:code-toggle");
  await app.waitFor("收起代码");
});
test("outline filtering, background tasks and personal shortcuts",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:tree-menu");
  await app.chooseMenuItem("筛选目录");
  await app.type("id:tree-filter","给未来");
  await app.waitFor("给未来的自己留一点上下文");
  await app.press("id:tree-clear");
  expect(app.shows("id:tasks")).toBe(false);
  await app.keyboard.press("mod+shift+t");await app.waitFor("id:tasks");
  await app.waitFor("暂无后台任务");
  expect(app.layout("id:task-popup")!.y>=app.layout("id:tasks")!.y+app.layout("id:tasks")!.height).toBe(true);
  await app.press("id:tasks-close");
  await app.press("id:settings");
  await app.waitFor("id:settings-keys");
  await app.press("id:settings-keys");
  await app.press("id:key-f");
  await app.keyboard.press("l");
  await app.waitFor("已用于「稍后再看」，请换一个组合");
  await app.keyboard.press("z");
  await app.waitFor("Z");
  await app.press("id:key-down");
  await app.keyboard.press("mod+shift+j");
  await app.waitFor("Ctrl+Shift+J");
  await app.press("id:close");
  await app.wait(350);
  await app.keyboard.press("z");
  await app.waitFor("已收藏");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.keyboard.press("mod+shift+j");
  await app.waitFor("给未来的自己留一点上下文");
});
test("winflow reader navigation and marks", async () => {
  const app = await open("./App.tsx", { platform:"windows",width: 1120, height: 800 });
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("收藏");
  expect(app.texts()).toContain("已收藏");
  await app.press("下一张");
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.press("我的收藏");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("查看本节");
  await app.wait(300);
  await app.press("id:close");
  await app.wait(300);
  await app.rightClick("id:card-source");await app.chooseMenuItem("掌握");
  await app.press("id:library");await app.press("id:study-cards");
  await app.press("id:status-mastered");await app.press("id:nav-mastered");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("id:dismissed");
  await app.press("id:library");await app.press("id:study-cards");
  await app.press("id:status-dismissed");await app.press("id:nav-dismissed");
  expect(app.texts()).toContain("恢复显示");
  await app.press("恢复显示");
  expect(app.texts()).toContain("这里还没有卡片");
});
test("winflow reader menu and keyboard share card and full text actions",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  // The center of a card may be selectable text with its own native menu.
  await app.rightClick("id:card-source");
  const home=app.menu()?.map(item=>item.label)??[];
  expect(home).toContain("整理与标记 > 整理此卡");
  expect(home.some(label=>label.startsWith("切换卡片")||label.includes("顺着本篇读"))).toBe(false);
  expect(home).toContain("阅读顺序 > 不参与随机阅读");
  expect(app.shows("id:sequence")).toBe(false);
  await app.chooseMenuItem("收藏");
  expect(app.texts()).toContain("已收藏");
  await app.keyboard.press("enter");
  await app.waitFor("id:detail-actions");
  await app.press("id:detail-actions");
  const detail=app.menu()?.map(item=>item.label)??[];
  expect(detail).toContain("整理与标记 > 本卡标签");
  expect(detail.includes("切换卡片 > 下一张")).toBe(false);
  await app.chooseMenuItem("取消收藏");
  await app.keyboard.press("l");
  await app.keyboard.press("escape");
  await app.waitFor("id:reading-card");
  expect(app.texts()).toContain("已加入稍后");
  expect(app.texts()).toContain("收藏");
});
test("full text retains scroll position on return without storing the body",async()=>{
  const app=await open("./App.tsx",{width:900,height:650});
  app.onPick(()=>[{name:"Scroll.txt",data:new TextEncoder().encode("Long private line. ".repeat(90))}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("id:reading-card");
  await app.keyboard.press("enter");
  await app.waitFor("id:detail-scroll");
  await app.scroll("id:detail-scroll",300);
  await app.wait(500);
  const key="feedlearn.reading.v1:";
  const raw=app.storage()[key];
  expect(raw.includes("private")).toBe(false);
  const saved=JSON.parse(raw);
  expect(saved.open).toBe(true);
  expect(saved.entries[0].y>0).toBe(true);
  await app.press("id:close");
  await app.wait(300);
  expect(JSON.parse(app.storage()[key]).open).toBe(false);
  await app.keyboard.press("enter");
  await app.wait(350);
  expect(JSON.parse(app.storage()[key]).entries[0].y).toBe(saved.entries[0].y);
});
test("winflow reader keyboard and search", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  await app.keyboard.press("Down");
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.keyboard.press("f");
  expect(app.texts()).toContain("已收藏");
  await app.press("id:search");
  await app.wait(350);
  await app.type("id:query", "代码");
  await app.waitFor("用代码验证一个猜想");
  await app.press("用代码验证一个猜想");
  await app.wait(350);
  expect(app.texts()).toContain("用代码验证一个猜想");
});
test("summaries load for reading, filtering and search", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const firstSummary =
    "当你觉得已经理解一个概念，试着把它讲给一个完全不了解它的人。说到一半卡住的地方，往往就是值得回去再看一眼的地方。";
  const secondSummary =
    "笔记里的结论很容易复用，但当时的条件也同样重要。写下解决方案时，顺手记下当时遇到了什么问题。";
  expect(app.texts()).toContain(firstSummary);
  await app.press("id:dismissed");
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  expect(app.texts()).toContain(secondSummary);
  await app.press("id:library");await app.press("id:study-cards");
  await app.press("id:status-dismissed");await app.press("id:nav-dismissed");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  expect(app.texts()).toContain(firstSummary);
  await app.press("恢复显示");
  await app.press("id:nav-feed");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  expect(app.texts()).toContain(firstSummary);
  await app.press("id:search");
  await app.wait(300);
  await app.type("id:query", "队列");
  await app.waitFor("在相似概念之间建立联系");
  expect(app.texts()).toContain("1 张匹配的卡片");
  await app.press("在相似概念之间建立联系");
  await app.wait(300);
  expect(app.texts()).toContain("栈");
  expect(app.texts()).toContain("队列");
});
test("keyboard opens and closes detail without flipping background", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  await app.keyboard.press("enter");
  await app.wait(350);
  await app.keyboard.press("down");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  expect(app.texts()).not.toContain("给未来的自己留一点上下文");
  await app.keyboard.press("escape");
  await app.wait(350);
  await app.keyboard.press("space");
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.keyboard.press("up");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.keyboard.press("mod+k");
  await app.wait(350);
  await app.type("id:query", "f");
  expect(app.value("id:query")).toBe("f");
  expect(app.texts()).not.toContain("已收藏");
  await app.keyboard.press("escape");
  await app.wait(350);
  expect(app.texts()).toContain("收藏");
  expect(app.texts()).not.toContain("已收藏");
});
test("wheel throttle and modal guard keep the current card", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1120, height: 800 });
  await app.wheel("id:detail", { y: 1 });
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.wheel("id:detail", { y: 1 });
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  expect(app.texts()).not.toContain("用代码验证一个猜想");
  await app.wait(380);
  await app.wheel("id:detail", { y: -1 });
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.wait(380);
  await app.wheel("id:detail", { y: 1 });
  await app.wait(350);
  await app.press("id:detail");
  await app.wait(350);
  await app.wheel("id:close", { y: 1 });
  await app.press("id:close");
  await app.wait(350);
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  expect(app.texts()).not.toContain("用代码验证一个猜想");
});
test("PDF preview, cancel and import keep physical page numbers", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const data = samplePdf(["BT /F 12 Tf (First page) Tj T* (# Literal) Tj ET",
    "0 0 40 30 re f", "BT /F 12 Tf (Final page) Tj ET"]);
  app.onPick(() => [{ name: "讲义.PDF", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:pdf-card-0");
  await app.wait(350);
  expect(app.texts().some(t => t.includes("无文字，已跳过第 2 页"))).toBe(true);
  expect(app.texts()).toContain("PDF · 第 3 页");
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-exclude-skipped");
  await app.press("id:pdf-exclude-skipped");
  await app.waitFor("将解析 2 页");
  await app.press("id:pdf-return");
  await app.waitFor("id:pdf-card-0");
  await app.press("id:pdf-card-0");
  await app.waitFor("id:pdf-back");
  expect(app.texts()).toContain("First page\n# Literal");
  await app.press("id:pdf-back");
  await app.waitFor("id:pdf-card-0");
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).not.toContain("First page");
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.wait(350);
  await app.press("确认导入");
  await app.wait(350);
  expect(app.texts()).toContain("First page\n# Literal");
  await app.press("下一张");
  expect(app.texts()).toContain("Final page");
  expect(app.texts()).toContain("讲义.PDF");
  expect(app.texts().some(t=>t.includes("PDF · 第 3 页"))).toBe(false);
  const origin=app.accessibility("id:card-source")?.label??"";
  expect(origin).toContain("PDF · 第 3 页");
  expect(origin).toContain("讲义.PDF");
});

test("PDF chapters, original page, saved range and sequential navigation", async () => {
  const app = await open("./App.tsx", { platform:"windows", width: 1050, height: 780 });
  const data = samplePdf(["First chapter", "Second page", "Last chapter"].map(t =>
    "BT /F 16 Tf 30 700 Td (" + t + ") Tj ET"));
  app.onPick(() => [{ name: "Guide.pdf", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:pdf-options");
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-chapter-0");
  await app.type("id:pdf-range", "4");
  await app.press("id:pdf-apply");
  await app.waitFor("范围无效");
  await app.press("id:pdf-all");
  await app.press("id:pdf-chapter-0");
  await app.press("id:pdf-fixed");
  expect(app.texts()).toContain("将解析 2 页");
  await app.press("id:pdf-apply");
  await app.waitFor("id:pdf-card-0");
  expect(app.texts()).not.toContain("Last chapter");
  await app.press("确认导入");
  await app.wait(350);
  expect(app.shows("id:sequence")).toBe(false);
  await app.press("id:library");await app.waitFor("id:book-0");
  const pdf=["book-0","book-1"].find(id=>app.accessibility("id:"+id)?.label?.includes("Guide.pdf"));
  expect(!!pdf).toBe(true);
  await app.rightClick("id:"+pdf);await app.chooseMenuItem("查看目录");
  await app.press("id:shelf-chapter-0");await app.waitFor("First chapter");
  await app.waitFor("id:detail-scroll");
  await app.press("id:chapters");await app.press("id:toc-1");
  await app.waitFor("Second page");
  await app.waitFor("id:section-sidebar");await app.waitFor("id:toc-1");
  expect(app.shows("id:toc-2")).toBe(false);
  expect(app.texts()).toContain("Second page");await app.press("id:chapters");
  await app.wait(350);
  expect(app.shows("id:detail-scroll")).toBe(true);
  expect(app.shows("id:book-list")).toBe(false);
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-2");
  expect(app.shows("id:book-section")).toBe(true);
  const page = app.layout("id:book-image-2")!;
  expect(Math.abs(page.width / page.height - 0.75) < 0.01).toBe(true);
  expect(app.shows("id:toggle-sidebar")).toBe(false);
  expect(app.shows("id:sidebar")).toBe(false);
  await app.setViewport(1380,800);
  const wide = app.layout("id:book-image-2")!;
  expect(wide.width > page.width).toBe(true);
  expect(Math.abs(wide.width / wide.height - 0.75) < 0.01).toBe(true);
  await app.hover("id:book-list");await app.press("id:paper-plus");
  await app.waitFor("125%");
  expect(app.layout("id:book-image-2")!.width>wide.width).toBe(true);
  expect(app.shows("id:picture-viewer")).toBe(false);
  await app.press("id:paper-scale");await app.waitFor("100%");
  await app.setViewport(1120,800);
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:book-section");
  await app.waitFor("id:detail-scroll");
  expect(app.texts()).toContain("Second page");
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-2");await app.press("id:book-back");
  await app.waitFor("id:shelf-query");
  expect(app.shows("id:detail-scroll")).toBe(false);
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认更新");
  expect(app.texts()).toContain("选取第 1-2 页");
  expect(app.texts().join(" ")).toContain("固定字数");
  await app.press("id:pdf-options");
  await app.press("id:pdf-all");
  await app.press("id:pdf-chapter-1");
  await app.press("id:pdf-apply");
  await app.waitFor("确认更新");
  expect(app.texts().some(t => t.includes("保留范围外 2 张旧卡"))).toBe(true);
  await app.press("确认更新");
  await app.waitFor("1 / 3");
  expect(app.texts()).toContain("First chapter");
  await app.press("下一张");
  await app.waitFor("Second page");
  await app.press("下一张");
  expect(app.texts()).toContain("Last chapter");
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:lang-en");
  await app.waitFor("General");
  await app.press("id:close");
  await app.wait(350);
  expect(app.texts().some(t=>t.includes("PDF · Page 3"))).toBe(false);
  const source=app.accessibility("id:card-source")?.label??"";
  expect(source).toContain("Guide.pdf");
  expect(source).toContain("PDF · Page 3");
  await app.press("id:detail");
  await app.waitFor("id:section-context");
  expect(app.texts()).toContain("Guide.pdf");
  expect(app.texts()).toContain("Page 3");
  const detailSource=app.accessibility("id:reading-source")?.label??"";
  expect(detailSource).toContain("Guide.pdf");
  expect(detailSource).toContain("PDF · Page 3");
});

test("mixed article quota saves only on confirmation", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  expect(app.shows("id:feed-mixed")).toBe(false);
  await app.press("id:library");await app.press("id:library-feeds");
  await app.type("id:feed-url","https://example.org/news.xml");await app.press("id:feed-add");
  await app.waitFor("已添加，点击刷新获取内容");await app.press("id:close");
  await app.press("混合阅读");
  await app.press("id:edit-quota");
  await app.wait(350);
  await app.press("id:quota-more");
  await app.press("id:quota-save");
  await app.wait(350);
  await app.press("id:edit-quota");
  await app.wait(350);
  expect(app.texts()).toContain("笔记 6    /    订阅 4");
  await app.press("id:quota-default");
  await app.press("id:quota-cancel");
  await app.wait(350);
  await app.press("id:edit-quota");
  await app.waitFor("笔记 6    /    订阅 4");
});

test("invalid imports show clear messages and keep the library", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const cases: { name: string; data: Uint8Array; message: string }[] = [
    { name: "空白.md", data: new Uint8Array(), message: "没有可导入的正文，请在标题下添加内容" },
    { name: "扫描件.pdf", data: samplePdf(["0 0 40 30 re f"]), message: "没有提取到可用文字，可能是扫描件或图片。当前版本不支持 OCR 文字识别" },
    { name: "图片.pdf", data: new TextEncoder().encode("x"), message: "无法读取 PDF，请检查文件是否完整" },
    { name: "其他.docx", data: new TextEncoder().encode("x"), message: "请选择文件名有效的 Markdown、TXT 或 PDF 文件" },
    { name: "坏编码.md", data: new Uint8Array([0xff, 0xfe, 0xfd]), message: "无法读取文本，请确认文件使用 UTF-8 编码" },
    { name: "太大.md", data: new Uint8Array(5242881), message: "文件过大，请选择不超过 5 MiB 的笔记" },
  ];
  for (const item of cases) {
    app.onPick(() => [{ name: item.name, data: item.data }]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor(item.message);
    expect(app.texts()).toContain(item.message);
    expect(app.texts()).not.toContain("导入预览");
    expect(app.texts().some((text) => text.includes("Error:"))).toBe(false);
    await app.wait(350);
    await app.press("id:close");
    await app.wait(300);
    expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
    expect(app.texts()).toContain("6");
  }
});
// NSH's onPick is headless-only. A Windows target opens a real system dialog.
test("Markdown title preview preserves the introduction and supports H1 to H3", async () => {
  const app = await open("./App.tsx", {width:1120,height:800});
  const data = new TextEncoder().encode("# Handbook\nIntroduction\n## Tools\nTools overview\n### Editor\nInstall");
  app.onPick(()=>[{name:"handbook.md",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("handbook.md  ·  2 张卡片");
  await app.waitFor("id:split-options");await app.press("id:split-options");
  await app.press("id:heading-1");
  await app.waitFor("handbook.md  ·  3 张卡片");
  await app.press("id:heading-3");
  await app.waitFor("handbook.md  ·  1 张卡片");
  await app.press("id:save");
  await app.waitFor("Editor");
  await app.press("id:detail");
  await app.waitFor("Introduction");
  expect(app.texts()).toContain("Tools overview");
  expect(app.texts()).toContain("Install");
});

test("import a local note", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  let note = "# 新的知识\n第一段\n## 第二节\n第二段";
  app.onPick(() => [{ name: "笔记.md", data: new TextEncoder().encode(note) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.wait(350);
  expect(app.texts()).toContain("导入预览");
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).not.toContain("新的知识");
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.wait(350);
  await app.waitFor("id:split-options");await app.press("id:split-options");
  await app.press("id:heading-1");
  await app.press("确认导入");
  await app.waitFor("新的知识");
  await app.wait(350);
  await app.press("下一张");
  expect(app.texts()).toContain("第二节");
  await app.press("id:favorite");
  expect(app.texts()).toContain("第二段");
  note = "# 插入的前言\n正文\n\n" + note.replace("第二段", "更新后的段落");
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认更新");
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).toContain("第二节");
  expect(app.texts()).toContain("第二段");
  expect(app.texts()).toContain("已收藏");
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认更新");
  await app.press("确认更新");
  await app.wait(350);
  expect(app.texts()).toContain("第二节");
  expect(app.texts()).toContain("已收藏");
  expect(app.texts()).toContain("更新后的段落");
  expect(app.texts()).not.toContain("第二段");
  await app.press("下一张");
  expect(app.texts()).toContain("插入的前言");
  await app.keyboard.press("Up");
  expect(app.texts()).toContain("更新后的段落");
  await app.press("id:search");
  await app.wait(350);
  await app.type("id:query", "第二段");
  await app.waitFor("0 张匹配的卡片");
  expect(app.texts()).toContain("0 张匹配的卡片");
});

test("navigate a 10000-card library", async () => {
  // Headless mobile platforms do not dispatch wheel events.
  const app = await open("./App.tsx", { platform: "windows", width: 890, height: 660 });
  const bodies = ["短句", "~~~js\nconst x = 1;\n~~~", "|甲|乙|\n|---|---|\n|1|2|", "一段正文。".repeat(180)];
  const title = (file: number, i: number) =>
    `笔记${file}第${i}节` + (i % 10 === 0 ? "中文长标题".repeat(20) : "");
  let file = 0;
  app.onPick(() => {
    const text = Array.from({ length: 5000 }, (_, i) =>
      `# ${title(file, i)}\n${bodies[i % bodies.length]}\n`,
    ).join("\n");
    return [{ name: `笔记${file}.md`, data: new TextEncoder().encode(text) }];
  });
  for (file = 1; file <= 2; file++) {
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("确认导入");
    await app.press("确认导入");
    await app.wait(350);
    expect(app.texts()).toContain(title(file, 0));
  }
  await app.press("id:nav-feed");
  expect(app.texts()).toContain("10006");
  await app.setViewport(1120, 800);
  expect(app.texts()).toContain(title(2, 0));
  await app.setViewport(890, 660);
  expect(app.texts()).toContain(title(2, 0));
  await app.wheel("id:detail", { y: 1 });
  expect(app.texts()).toContain(title(2, 1));
  await app.wait(400);
  await app.wheel("id:detail", { y: -1 });
  expect(app.texts()).toContain(title(2, 0));
  await app.press("id:detail");
  await app.wait(400);
  await app.wheel("id:close", { y: 1 });
  await app.press("id:close");
  await app.wait(350);
  expect(app.texts()).toContain(title(2, 0));
  // Wrap past the six samples to exercise selection near the end of the list.
  for (let step = 1; step <= 500; step++) {
    await app.keyboard.press("Up");
    if (step > 6) expect(app.texts()).toContain(title(1, 5006 - step));
  }
}, 120000);

test("winflow reader smart review and later queue stay independent", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  await app.press("id:later");
  await app.press("id:nav-later");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  expect(app.texts()).toContain("已加入稍后");
  await app.press("id:nav-smart");
  expect(app.texts()).toContain("换一轮");
  const names = ["费曼学习法，用自己的话讲清楚", "给未来的自己留一点上下文", "用代码验证一个猜想",
    "在相似概念之间建立联系", "把长笔记拆成可以独立阅读的小节", "给回顾留一个轻松的入口"];
  const titles = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const texts = app.texts();
    expect(texts.includes("还没读过") || texts.filter(t => t === "稍后再看").length === 2).toBe(true);
    const at = texts.indexOf("已加入稍后");
    if (at >= 0) expect(texts).toContain("费曼学习法，用自己的话讲清楚");
    const title = names.find(t => texts.includes(t));
    expect(!!title).toBe(true);
    titles.add(title!);
    await app.press("id:next");
  }
  expect(titles.size).toBe(6);
  await app.press("id:nav-feed");
  expect(app.texts()).not.toContain("换一轮");
  await app.press("id:nav-later");
  await app.press("id:later");
  expect(app.texts()).toContain("这里还没有卡片");
});

test("full text search pages and cancellation", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const text = Array.from({ length: 26 }, (_, i) =>
    "# 分页条目" + i + "\n" + "远".repeat(900) + "连接池 foo_bar-" + i).join("\n");
  app.onPick(() => [{ name: "全文.md", data: new TextEncoder().encode(text) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("确认导入");
  await app.waitFor("分页条目0");
  await app.wait(350);
  await app.press("id:search");
  await app.wait(350);
  await app.type("id:query", "不存在");
  await app.clear("id:query");
  await app.type("id:query", "foo_bar");
  await app.waitFor("26 张匹配的卡片");
  expect(app.texts()).toContain("1 / 2");
  await app.press("id:search-next");
  await app.waitFor("分页条目25");
  expect(app.texts()).toContain("2 / 2");
  await app.press("id:search-prev");
  await app.waitFor("1 / 2");
  await app.waitFor("26 张匹配的卡片");
  await app.press("id:search-next");
  await app.waitFor("分页条目25");
  await app.press("分页条目25");
  await app.wait(350);
  expect(app.texts()).toContain("分页条目25");
  expect(app.shows("id:query")).toBe(false);
  await app.press("id:return-search");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("foo_bar");
  await app.waitFor("2 / 2");
  await app.waitFor("分页条目25");
});

test("winflow reader subscription controls stay local until explicitly refreshed", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  await app.press("id:library");
  await app.press("id:library-feeds");
  await app.waitFor("还没有订阅");
  await app.type("id:feed-url", "file:///a");
  await app.press("id:feed-add");
  await app.waitFor("请使用不含账号密码的 HTTPS 订阅地址");
  await app.clear("id:feed-url");
  await app.type("id:feed-url", "https://example.org/news.xml");
  await app.press("id:feed-add");
  await app.waitFor("已添加，点击刷新获取内容");
  expect(app.texts()).toContain("0 篇");
  await app.press("id:feed-rules-0");
  await app.waitFor("自动解析");
  await app.press("id:parse-manual");
  await app.waitFor("id:parse-content");
  await app.type("id:parse-content", "x:body");
  await app.clear("id:parse-length");
  await app.type("id:parse-length", "0");
  await app.press("id:parse-save");
  await app.waitFor("截取长度须为 1 到 800 的整数");
  await app.clear("id:parse-length");
  await app.type("id:parse-length", "120");
  await app.press("id:parse-save");
  await app.waitFor("手动解析");
  await app.press("id:feed-rules-0");
  await app.waitFor("id:parse-content");
  expect(app.value("id:parse-content")).toBe("x:body");
  expect(app.value("id:parse-length")).toBe("120");
  await app.press("id:parse-auto");
  await app.press("id:parse-save");
  await app.waitFor("id:feed-toggle-0");
  expect(app.texts()).not.toContain("手动解析");
  await app.press("id:feed-toggle-0");
  await app.waitFor("恢复订阅");
  expect(app.shows("id:feed-fetch-0")).toBe(false);
  await app.press("id:feed-toggle-0");
  await app.waitFor("暂停");
  await app.press("id:feed-remove-0");
  await app.waitFor("退订并删除");
  await app.press("id:remove-cancel");
  await app.waitFor("id:feed-remove-0");
  await app.press("id:feed-remove-0");
  await app.press("id:remove-confirm");
  await app.waitFor("还没有订阅");
  await app.press("id:feed-auto");
  await app.waitFor("每 30 分钟");
  await app.press("id:auto-30");
  await app.waitFor("自动刷新 · 30 分钟");
  await app.press("id:feed-auto");
  await app.press("id:auto-0");
  await app.waitFor("自动刷新 · 关");
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:feed-notes");
  await app.waitFor("本地笔记");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
});

test("transfer rejects damaged package without replacing the library", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  app.onPick(() => [{ name: "broken.json", data: new TextEncoder().encode("{}") }]);
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-data");
  await app.waitFor("id:webdav");
  expect(app.shows("导出 JSON")).toBe(false);
  expect(app.shows("id:transfer-import")).toBe(false);
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("请选择文件名有效的 Markdown、TXT 或 PDF 文件");
  await app.press("id:close");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
});

// Virtual file picking is available on the headless host only.
test("import previews Markdown before confirming the first import",async()=>{
  const app=await open("./App.tsx",{width:890,height:660});
  app.onPick(()=>[{name:"sample.md",data:new TextEncoder().encode("# 文档\n## 一\n首段\n## 二\n章节正文")}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("sample.md  ·  1 张卡片");
  expect(app.texts()).toContain("1.  文档");
  await app.press("id:split-options");
  await app.press("id:heading-2");
  await app.waitFor("sample.md  ·  2 张卡片");
  await app.waitFor("id:draft-item-1");
  await app.press("id:draft-item-1");
  await app.waitFor("id:draft-preview");
  await app.waitFor("章节正文");
  await app.press("id:draft-back");
  await app.press("id:draft-item-0");
  await app.waitFor("首段");
  await app.press("id:review-cancel");
  await app.wait(350);
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
});
test("manage imports, cancel a deletion and remove a filtered batch", async () => {
  const app = await open("./App.tsx", {width: 890, height: 660});
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
  await app.waitFor("还没有导入笔记");
  for (const name of ["留下.md", "周记一.md", "周记二.md"]) {
    app.onPick(() => [{name, data: new TextEncoder().encode("# 标题\n正文" + name)}]);
    if(name!=="留下.md")await app.press("id:import-menu");else await app.press("id:source-add");
    await app.press(name === "留下.md" ? "id:note-file" : "id:import");
    await app.waitFor("确认导入");
    await app.press("id:save");
    await app.wait(400);
  }
  await app.press("id:favorite");
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
  await app.waitFor("3 份笔记");
  await app.press("id:source-multi");await app.press("id:note-all");
  await app.press("id:note-filter-folder");
  await app.waitFor("移除筛选外 3 项");
  await app.press("id:note-keep");
  expect(app.shows("id:note-keep")).toBe(false);
  await app.waitFor("没有匹配的笔记");
  await app.press("id:note-filter-file");
  await app.type("id:note-query", "周记");
  await app.press("id:library-feeds");
  await app.press("id:library-notes");
  expect(app.value("id:note-query")).toBe("周记");
  await app.waitFor("2 份笔记");
  await app.waitFor("id:note-source-0");
  await app.press("id:note-source-0");
  await app.press("id:source-more");await app.press("id:note-delete-0");
  await app.waitFor("从知识库删除 1 份笔记？");
  await app.press("id:note-cancel");
  await app.waitFor("2 份笔记");
  await app.press("id:source-multi");await app.press("id:note-all");
  await app.waitFor("已选 2 份");
  await app.press("id:note-remove");
  await app.waitFor("从知识库删除 2 份笔记？");
  expect(app.texts()).toContain("2 张卡片  ·  0 张归档  ·  1 张收藏");
  await app.press("id:note-confirm");
  await app.waitFor("1 份笔记");
  expect(app.texts()).not.toContain("周记二.md");
  await app.press("id:note-open-0");await app.press("id:source-more");await app.press("id:source-read");
  await app.wait(350);
  expect(app.texts()).toContain("正文留下.md");
  await app.press("id:close");await app.waitFor("id:note-list");await app.press("id:close");
  await app.press("id:nav-favorite");
  await app.waitFor("这里还没有卡片");
}, 30000);

test("WebDAV shows an inline HTTP warning and rejects embedded credentials before sending", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-data");
  await app.waitFor("id:webdav");
  await app.press("id:webdav");
  await app.press("id:dav-upload");
  await app.waitFor("请先填写目录、账号和应用密码，或载入已保存的连接");
  await app.type("id:dav-address", "http://demo@example.invalid/dav/");
  await app.type("id:dav-user", "fixture");
  await app.type("id:dav-password", "fake-only");
  await app.press("id:dav-delta");
  await app.waitFor("id:dav-confirm");
  await app.press("id:dav-cancel");
  await app.press("id:dav-upload");
  await app.waitFor("上传当前知识库？");
  await app.press("id:dav-cancel");
  expect(app.shows("id:dav-http-warning")).toBe(true);
  expect(app.layout("id:dav-http-warning")!.y<app.layout("id:dav-address")!.y).toBe(true);
  for(const id of ["dav-test","dav-sync","dav-list"]){
    await app.press("id:"+id);
    await app.waitFor("请输入已有的 HTTP 或 HTTPS WebDAV 文件夹地址，不含账号、查询参数或片段");
    expect(app.shows("id:dav-confirm")).toBe(false);
  }
  await app.press("id:dav-back");
  await app.press("id:webdav");
  await app.type("id:dav-address","https://demo@example.invalid/dav/");
  expect(app.shows("id:dav-http-warning")).toBe(false);
  await app.type("id:dav-user","demo");
  await app.type("id:dav-password","fake-only");
  await app.press("id:dav-test");
  await app.waitFor("请输入已有的 HTTP 或 HTTPS WebDAV 文件夹地址，不含账号、查询参数或片段");
  await app.press("id:dav-back");
  await app.press("id:webdav");
  await app.press("id:dav-save");
  await app.waitFor("请先填写目录、账号和应用密码，或载入已保存的连接");
  expect(app.texts().join(" ")).not.toContain("example.invalid");
  await app.type("id:dav-address", "https://example.invalid/backups/");
  await app.type("id:dav-user", "new-account");
  await app.press("id:dav-save");
  await app.waitFor("请先填写目录、账号和应用密码，或载入已保存的连接");
  await app.type("id:dav-password", "fake-only");
  await app.press("id:dav-save");
  expect(app.texts()).toContain("在本机保存此连接？");
  expect(app.texts().join(" ")).toContain("new-account  ·  https://example.invalid/backups/");
  await app.press("id:dav-cancel");
  await app.press("id:close");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
});

test("search close and reopen discards the previous session", async () => {
  const app = await open("./App.tsx", { width: 890, height: 660 });
  await app.press("id:search");
  await app.waitFor("id:query");
  await app.type("id:query", "不会命中的旧查询");
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:search");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("");
  await app.type("id:query", "费曼学习法");
  await app.waitFor("1 张匹配的卡片");
  await app.wait(200);
  expect(app.texts()).toContain("1 张匹配的卡片");
});

test("HTML notes render native typography and keep web images opt-in", async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  const content=["# 原生排版","<p align='center'>说明 &amp; 示例</p>","",
    "<u>下划线</u> <kbd>Ctrl</kbd> H<sub>2</sub>O x<sup>3</sup> <mark>重点</mark><br>第二行","",
    "<table><tr><th>列名</th></tr><tr><td>内容</td></tr></table>","",
    "<img src='https://example.org/photo.jpg' alt='图注' width='140'>","",
    "<script>hiddenScript()</script>"].join("\n");
  app.onPick(()=>[{name:"html.md",data:new TextEncoder().encode(content)}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.waitFor("id:split-options");await app.press("id:split-options");
  await app.press("id:image-copy");
  expect(app.shows("id:image-remote")).toBe(true);
  await app.press("id:image-link");
  await app.press("确认导入");
  await app.waitFor("说明 & 示例");
  await app.press("id:detail");
  await app.waitFor("加载网络图片");
  expect(app.texts()).toContain("列名");
  expect(app.texts()).toContain("图注");
  expect(app.shows("id:picture-1")).toBe(false);
  expect(app.texts().some(s=>s.includes("<kbd>")||s.includes("hiddenScript"))).toBe(false);
});

test("Markdown path targets stay local and retain headings",()=>{
  for(const path of ["D:\\笔记\\数据结构.md#查找","D:/笔记/数据结构.md#查找","file:///D:/笔记/数据结构.md#查找","/storage/emulated/0/笔记/数据结构.md#查找","../笔记/数据结构.md#查找"]){
    const block=noteDocument("[参考]("+path+")").blocks[0];
    if(block.type!=="paragraph")throw new Error(path);
    const node=block.content[0];
    if(node.type!=="custom"||node.name!=="library-link")throw new Error(path+" "+JSON.stringify(node));
    expect(decodeURIComponent((node.data as {target:string}).target).replace(/\\/g,"/")).toBe(path.replace(/\\/g,"/"));
  }
  for(const path of ["file://server/share/数据结构.md","javascript:note.md","//server/share/数据结构.md"]){
    expect(JSON.stringify(noteDocument("[参考]("+path+")")).includes("library-link")).toBe(false);
  }
});

test("Markdown formulas retain distinct offsets, display environments and recall prompts",()=>{
  const example="~~~tex\n$$x^2$$\n\\begin{matrix}1\\end{matrix}\n~~~";
  const aligned="\\begin{aligned}\ny&=x+x\\\\\n&=2x\n\\end{aligned}";
  const source="😀 x^2 和 $x^2$，再看 $x^2$。\n\n求平方\n\n$$x^2$$\n\n"+aligned+"\n\n"+example;
  const spans:FormulaSpan[]=[];
  const plain=TextView.plainText(noteDocument(source,spans));
  expect(plain).toBe(TextView.plainText(noteDocument(source)));
  expect(mathMarkdown(example)).toBe(example);
  expect(spans.length).toBe(4);
  expect(spans[0].start).toBe(plain.indexOf("x^2",plain.indexOf("和")));
  expect(spans[1].start).toBe(plain.indexOf("x^2",plain.indexOf("再看")));
  expect(spans[2].display).toBe(true);
  expect(spans[3].tex).toBe(aligned);
  for(const f of spans)expect(plain.slice(f.start,f.start+f.tex.length)).toBe(f.tex);
  const mask={id:8,card:4,memo:"",start:spans[2].start,anchor:"cover:1:md-0",quote:spans[2].tex};
  const quiz=questions([mask],()=>plain,new Map([["md-0",spans]]));
  expect(quiz.rows[0][0].text).toBe("求平方");
  expect(quiz.rows[0][1].formula?.start).toBe(spans[2].start);
  expect(quiz.rows[0][1].answer).toBe(0);
  expect(questions([{...mask,start:0}],()=>plain).missing.has(8)).toBe(true);
});

test("HTML and Typora text styles do not turn code into live markup",async()=>{
  const doc=noteDocument("x^2^ ==重点== <u>text</u> H<sub>2</sub>O <kbd>Ctrl</kbd> <span style='color:red'>红</span> `==code==`");
  const json=JSON.stringify(doc);
  for(const type of ["superscript","highlight","underline","subscript","keyboard","textStyle"]) expect(json.includes('"'+type+'"')).toBe(true);
  expect(json.includes("==code==")).toBe(true);
  expect(webTarget("javascript:alert(1)")).toBe(undefined);
  expect(webTarget("file:///C:/example.txt")).toBe(undefined);
  expect(webTarget("https://name@example.org/")).toBe(undefined);
  expect(webTarget("https://example.org/test")).toBe("https://example.org/test");
});

const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,4,0,0,0,181,28,12,2,0,0,0,11,73,68,65,84,120,218,99,100,248,15,0,1,5,1,1,39,24,227,102,0,0,0,0,73,69,78,68,174,66,96,130]);
test("Markdown images are opt-in, local image selection and code are independent", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const content = "# 图片测试\n正文\n\n![说明](photos/1.png)\n\n![外链](https://example.org/photo.png)\n\n~~~\n![样例](skip.png)\n~~~";
  app.onPick(() => [{ name: "图文.md", data: new TextEncoder().encode(content) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.waitFor("id:split-options");await app.press("id:split-options");
  await app.press("id:image-copy");
  expect(app.shows("id:image-remote")).toBe(true);
  await app.press("id:image-link");
  await app.press("确认导入");
  await app.wait(350);
  await app.press("id:detail");
  await app.waitFor("加载网络图片");
  expect(app.texts()).toContain("example.org");
  expect(app.shows("id:picture-1")).toBe(false);
  expect(app.shows("id:load-picture-4")).toBe(false);
  app.onPick(() => [{ name: "photo.png", data: png }]);
  await app.press("id:picture-file-1");
  await app.waitFor("id:picture-1");
  expect(app.shows("id:load-picture-2")).toBe(true);
  await app.press("id:close");
  await app.press("id:detail");
  expect(app.shows("id:picture-1")).toBe(false);
});

test("RSS previews request the cover by original block index and respect card consent",()=>{
  const calls:number[]=[];
  let enabled=false;
  const db={
    cancelPicture:()=>{},
    hasFigures:()=>true,
    autoImages:(scope:number)=>JSON.stringify({value:scope===-2 && enabled}),
    pictureBlocks:()=>JSON.stringify({value:[
      {text:"Full text different from the summary"},
      {src:"https://example.org/cover.png",host:"example.org"},
      {text:"Another paragraph"},
      {src:"https://example.org/next.png",host:"example.org"}
    ]}),
    loadPicture:(_card:number,index:number)=>{calls.push(index);return '{"value":true}';},
    pollPicture:()=>'{"value":false}'
  };
  const pics=createPictures(db as unknown as Parameters<typeof createPictures>[0],async()=>undefined,async()=>false);
  pics.prepare(5,"Feed","Summary",true,true);
  expect(calls).toEqual([]);
  expect(pics.active(5)).toBe(true);
  expect(pics.blocks()[0].text).toBe("Full text different from the summary");
  enabled=true;
  pics.prepare(5,"Feed","Summary",true,true);
  expect(calls).toEqual([1]);
  expect(pics.children(true,0,4).map(b=>b.index)).toEqual([0,1,2]);
  pics.prepare(5,"Feed","Full text",false,true);
  expect(calls).toEqual([1]);
  pics.clear();
});

test("image settings discover individual articles and notes without going online",async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  const local="https://127.0.0.1/blocked.jpg?private=1";
  app.onPick(()=>[{name:"Travel.md",data:new TextEncoder().encode("# Lake\n![lake]("+local+")\n![same]("+local+")")}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("Lake");
  await app.press("id:settings");
  await app.press("id:settings-images");
  await app.waitFor("缓存全部图片 (1)");
  const off=app.viewStyle("id:images-preview")?.backgroundColor;
  expect(app.viewStyle("id:images-auto")?.backgroundColor).toBe(off);
  await app.press("id:images-preview");
  await app.press("id:settings-reading");
  await app.press("id:close");
  await app.waitFor("无法加载网络图片");
  await app.press("id:detail");
  await app.waitFor("加载网络图片");
  await app.wait(400);
  expect(app.shows("无法加载网络图片")).toBe(false);
  await app.press("id:close");
  await app.press("id:settings");
  await app.press("id:settings-images");
  await app.waitFor("缓存全部图片 (1)");
  expect(app.viewStyle("id:images-preview")?.backgroundColor!==off).toBe(true);
  await app.press("id:images-preview");
  await app.press("id:run-cache-0");
  await app.waitFor("已处理 1/1 · 复用 0 · 失败 1");
  expect(app.texts()).toContain("https://127.0.0.1/blocked.jpg");
  expect(app.texts().some(t=>t.includes("private=1"))).toBe(false);
  await app.press("id:cache-retry");
  await app.waitFor("已处理 1/1 · 复用 0 · 失败 1");
  await app.press("id:cache-audit");
  await app.waitFor("有效 0 · 未缓存 1 · 失效 0");
  await app.press("id:scope-note");
  await app.waitFor("Travel.md");
  await app.press("id:scope-article");
  await app.waitFor("Lake · Travel.md");
  await app.press("id:scope-folder");
  await app.waitFor("id:cache-empty");
  await app.press("id:images-auto");
  await app.press("id:settings-data");
  await app.press("id:settings-images");
  expect(app.viewStyle("id:images-auto")?.backgroundColor!==off).toBe(true);
  expect(app.viewStyle("id:images-preview")?.backgroundColor).toBe(off);
  await app.press("id:close");
  await app.waitFor("id:detail");
  expect(app.shows("无法加载网络图片")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("无法加载网络图片");
  await app.press("id:close");
  await app.press("id:settings");
  await app.press("id:settings-images");
  await app.press("id:images-auto");
  await app.press("id:settings-space");
  await app.waitFor("暂无缓存");
  await expect(app.press("id:clear-images")).rejects.toMatchObject({code:"ERR_NSH_TEST_DISABLED"});
  expect(app.shows("id:cache-confirm")).toBe(false);
  await app.press("id:close");
  await app.press("id:detail");
  await app.waitFor("加载网络图片");
  await app.wait(400);
  expect(app.shows("无法加载网络图片")).toBe(false);
  expect(app.openedUrls()).toEqual([]);
});

test("Markdown text links open the browser on explicit press", async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  app.onPick(()=>[{name:"Guide.md",data:new TextEncoder().encode("# Guide\n[Documentation](https://example.org/guide)")}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("Guide");
  await app.press("id:detail");
  await app.waitFor("Documentation");
  expect(app.openedUrls()).toEqual([]);
  await app.press("Documentation",{position:{x:12,y:10}});
  expect(app.openedUrls()).toEqual(["https://example.org/guide"]);
});

test("copy failures list their sources without URL parameters and allow retry",async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  const data=new TextEncoder().encode("# Pictures\n![A](https://example.org/a.png?size=large)\n![B](https://example.org/b.png)");
  app.onPick(()=>[{name:"images.md",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:split-options");await app.press("id:split-options");
  await app.waitFor("id:image-copy");
  await app.press("id:image-copy");
  await app.press("id:save");
  await app.waitFor("id:image-failures");
  expect(app.texts()).toContain("1. https://example.org/a.png");
  expect(app.texts()).toContain("2. https://example.org/b.png");
  expect(app.texts()).toContain("无缓存，未授权联网");
  await app.press("id:retry-images");
  await app.waitFor("id:image-failures");
  await app.press("id:save");
  await app.waitFor("Pictures");
});

test("PDF crops appear between paragraphs and open in the image viewer",async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  const data=samplePdf(["BT /F 12 Tf 40 700 Td (Before) Tj ET q 200 0 0 320 30 350 cm /Fig Do Q BT /F 12 Tf 40 300 Td (After) Tj ET"]);
  app.onPick(()=>[{name:"Crops.pdf",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:image-link");
  await app.press("id:save");
  await app.waitFor("id:picture-1");
  await app.press("id:detail");
  await app.waitFor("id:zoom-1");
  await app.press("id:zoom-1");
  await app.waitFor("id:picture-viewer");
  await app.waitUntil(() => app.layout("id:zoom-image") !== null);
  const fitted = app.layout("id:zoom-image")!;
  expect(app.shows("id:photo-save")).toBe(true);
  await app.touch([{id:1,actions:[
    {type:"down",target:"id:zoom-stage"},{type:"up"},{type:"pause",duration:80},
    {type:"down",target:"id:zoom-stage"},{type:"up"},
  ]}]);
  await app.waitUntil(()=>app.layout("id:zoom-image")!.width>fitted.width);
  await app.press("id:zoom-fit");
  await app.press("id:zoom-in");
  await app.wait(100);
  const enlarged = app.layout("id:zoom-image")!;
  expect(fitted.clipped).toBe(false);
  expect(enlarged.width > fitted.width).toBe(true);
  await app.drag("id:zoom-stage", { x: 35, y: 22 });
  await app.wait(100);
  const moved = app.layout("id:zoom-image")!;
  expect(Math.abs(moved.x - enlarged.x) + Math.abs(moved.y - enlarged.y) > 2).toBe(true);
  await app.press("id:zoom-out");
  await app.press("id:zoom-fit");
  await app.setViewport(800, 560);
  await app.waitUntil(() => app.layout("id:zoom-image")!.height < fitted.height);
  const stage = app.layout("id:zoom-stage")!;
  const resized = app.layout("id:zoom-image")!;
  expect(resized.width <= stage.width + 1 && resized.height <= stage.height + 1).toBe(true);
  await app.press("id:zoom-in");
  await app.waitUntil(() => app.layout("id:zoom-image")!.width > resized.width);
  const manual = app.layout("id:zoom-image")!;
  await app.setViewport(1120, 800);
  await app.wait(100);
  expect(Math.abs(app.layout("id:zoom-image")!.width - manual.width) < 1).toBe(true);
  await app.press("id:zoom-close");
  await app.waitUntil(() => !app.shows("id:picture-viewer"));
  await app.waitFor("id:detail-scroll");
});

test("Markdown footnotes and GitHub alerts retain rich content in section, full text and original",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1050,height:920});
  const content=["# 脚注","先读正文[^one]，再读第二处[^two]。重复[^one]。","",
    "> [!TIP]","> 这是 **提示**。",">","> - 列表项","",
    "> [!WARNING]","> | 风险 | 影响 |","> | --- | --- |","> | 示例 | 测试 |","",
    "# 第二节","又见[^two]。","","> [!IMPORTANT]","> ```sh","> echo test","> ```","",
    "[^one]: 第一个脚注。","[^two]: 第二个脚注，包含 [链接](https://example.org)。"].join("\n");
  app.onPick(()=>[{name:"Notes.md",data:new TextEncoder().encode(content)}]);
  await app.press("id:import-menu");await app.press("id:import");
  await app.waitFor("确认导入");await app.press("id:save");
  await app.waitFor("id:footnote-one");
  await app.hover("id:footnote-one >> nth=0");
  await app.waitFor("id:note-peek");
  const marker=app.layout("id:footnote-one >> nth=0")!,peek=app.layout("id:note-peek")!;
  expect(Math.abs(peek.y-marker.y-marker.height/2-16)<2).toBe(true);
  await app.hover("id:detail");
  expect(app.shows("id:note-peek")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("id:footnote-row-1");
  for(const mode of ["section","continuous","source-original"]){
    if(mode!=="section"){await app.press("id:"+mode+" >> nth=0");await app.waitFor(mode==="continuous"?"id:book-title-1":"id:source-section-1");}
    const pane=mode==="section"?"id:section-body >> ":"id:book-list >> ";
    await app.waitFor(pane+"id:alert-icon-Tip");
    await app.waitFor(pane+"id:alert-icon-Warning");
    expect(app.texts()).toContain("Tip");
    expect(app.texts()).toContain("Warning");
    await app.press(pane+"id:footnote-one >> nth=1");
    await app.waitFor(pane+"id:footnote-back-1");
    expect(app.texts().some(t=>t.includes("第一个脚注。"))).toBe(true);
    expect(app.count(pane+"id:footnote-row-1")).toBe(1);
    expect(app.count(pane+"id:footnote-row-2")).toBe(1);
    expect(app.texts().some(t=>t.includes("第二个脚注，包含 链接。"))).toBe(true);
    await app.press(pane+"id:footnote-back-1");
    await app.waitFor(pane+"id:footnote-one");
    if(mode!=="section")expect(app.shows(pane+"id:alert-icon-Important")).toBe(true);
  }
  expect(app.openedUrls()).toEqual([]);
});

test("Markdown footnotes return to the chosen chapter after virtual rows are recycled",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:940,height:650});
  const parts=Array.from({length:24},(_,i)=>"# 章节 "+(i+1)+"\n\n"+(i<2?"引用[^same]。":"示例正文。".repeat(38)));
  const content=parts.join("\n\n")+"\n\n[^same]: 一份共享的脚注。";
  app.onPick(()=>[{name:"Long.md",data:new TextEncoder().encode(content)}]);
  await app.press("id:import-menu");await app.press("id:import");
  await app.waitFor("确认导入");await app.press("id:save");await app.waitFor("id:footnote-same");
  await app.press("id:detail");await app.waitFor("id:continuous");await app.press("id:continuous");
  for(const pane of ["book","source"]){
    if(pane==="source"){await app.press("id:source-original >> nth=0");await app.waitFor("id:source-section-1");}
    const marker="id:"+pane+"-section-2 >> id:footnote-same",back="id:book-list >> id:footnote-back-1";
    await app.waitFor(marker);await app.press(marker);await app.waitFor(back);
    await app.wait(250);
    expect(app.layout(back)!.y>0&&app.layout(back)!.y<650).toBe(true);
    await app.press(back);await app.waitFor(marker);await app.wait(250);
    expect(app.layout(marker)!.y>0&&app.layout(marker)!.y<650).toBe(true);
    expect(app.shows("id:dismiss-note-panel")).toBe(false);
  }
});

test("Markdown disclosure keeps linked images, math and alert icons in one card",async()=>{
  const app=await open("./App.tsx",{ width:1120,height:800 });
  const content=["# Formula","> [!NOTE]","> $E=mc^2$","","<details>","<summary>推导</summary>","",
    "## 例子","","[![图示](image.png)](https://example.org/learn)","","$$","\\frac{1}{2}","$$","","</details>",
    "","> [!TIP]","> Tip body","","> [!IMPORTANT]","> Important body","","> [!CAUTION]","> Careful"].join("\n");
  app.onPick(()=>[{name:"Formula.md",data:new TextEncoder().encode(content)}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("id:alert-icon-Note");
  await app.waitFor("id:fold-1");
  expect(app.shows("id:picture-block-3")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("推导");
  expect(app.shows("id:picture-link-3")).toBe(false);
  await app.press("id:fold-1");
  await app.waitFor("id:picture-link-3");
  expect(app.texts().some(t=>t.includes("https://example.org/learn"))).toBe(true);
  const frame=app.layout("id:fold-frame-1")!, inside=app.layout("id:picture-block-3")!;
  expect(inside.y>frame.y && inside.y+inside.height<frame.y+frame.height).toBe(true);
  app.onPick(()=>[{name:"photo.png",data:png}]);
  await app.press("id:picture-file-3");
  await app.waitFor("id:picture-3");
  await app.press("id:picture-3");
  await app.waitFor("id:zoom-close");
  expect(app.openedUrls()).toEqual([]);
  await app.press("id:zoom-close");
  await app.press("id:picture-link-3");
  expect(app.openedUrls()).toEqual(["https://example.org/learn"]);
  expect(app.shows("id:picture-viewer")).toBe(false);
  await app.press("id:fold-1");
  await app.waitUntil(()=>!app.shows("id:picture-link-3"));
  for(const name of ["Tip","Important","Caution"]) expect(app.shows("id:alert-icon-"+name)).toBe(true);
});

test("Markdown renders offline Mermaid diagrams and GitHub alerts with source fallback", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const content = [
    "# 图文提示",
    "> [!WARNING]",
    "> **请先备份**",
    "> ",
    "> 修改知识库目录前先备份。",
    "```mermaid",
    "flowchart LR",
    "  输入 --> 整理 --> 回顾",
    "```",
    "```mermaid",
    "flowchart LR",
    "  A-->B",
    '  click A "https://example.org"',
    "```",
  ].join("\n");
  app.onPick(() => [{ name: "提示.md", data: new TextEncoder().encode(content) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("id:alert-0");
  expect(app.texts()).toContain("Warning");
  expect(app.shows("id:alert-icon-Warning")).toBe(true);
  expect(app.texts()).toContain("请先备份");
  expect(app.texts()).toContain("修改知识库目录前先备份。");
  await app.waitFor("id:mermaid-1");
  await app.waitFor("无法渲染此图表，已显示源码");
  await app.press("id:mermaid-1");
  await app.waitFor("id:picture-viewer");
  expect(app.shows("id:zoom-in")).toBe(true);
  await app.press("id:zoom-close");
  await app.waitUntil(() => !app.shows("id:picture-viewer"));
  await app.press("id:detail");
  await app.waitFor("id:mermaid-1");
  expect(app.texts().some(t => t.includes("flowchart LR"))).toBe(true);
});

test("long fences and more than 32 Mermaid charts render in a single chapter", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const content = "# Charts\n" + Array.from({length:33}, (_, i) =>
    (i % 2 ? "~~~~" : "````") + "mermaid\ngraph LR\nA-->B\n" + (i % 2 ? "~~~~" : "````")).join("\n\n");
  app.onPick(() => [{ name:"charts.md", data:new TextEncoder().encode(content) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("id:mermaid-0");
  await app.press("id:detail");
  await app.waitFor("id:mermaid-32", {timeout:15000});
  expect(app.texts()).not.toContain("图表渲染中…");
}, 20000);

test("folder imports keep duplicate roots and names separate from loose files", async () => {
  const files = ["docs [1]/甲/a.md","docs [2]/甲/a.md","docs [1]/乙/a.md","notes [3]/a.txt","a.md"];
  const tree = sourceTree(files.map(name => ({name,count:1})));
  expect(tree.files[0].name).toBe("a.md");
  expect(tree.children.get("notes [3]")!.title).toBe("notes");
  for (const label of ["docs [1]", "docs [2]"]) {
    const dir = tree.children.get(label)!;
    expect(dir.title).toBe(label);
    expect(dir.children.get("甲")!.files[0].name).toBe(label + "/甲/a.md");
  }
  expect(tree.children.get("docs [1]")!.children.get("乙")!.files[0].name).toBe(files[2]);
});

test("printed contents skip the page and bookmark until fixed mode is selected", async () => {
  const app = await open("./App.tsx", {width:1120, height:800});
  const data = samplePdf([
    "BT /F 12 Tf 40 750 Td 20 TL (Contents) Tj T* (Setup .... 2) Tj T* (Review .... 3) Tj ET",
    "BT /F 12 Tf 40 750 Td 20 TL (Setup) Tj T* (Body text) Tj ET",
  ], ["Contents", "Setup"]);
  app.onPick(() => [{name:"Index.pdf",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:pdf-card-0");
  expect(app.texts().some(t => t.includes("已跳过目录页 1"))).toBe(true);
  expect(app.shows("id:pdf-card-1")).toBe(false);
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-chapter-0");
  expect(app.texts()).toContain("Setup");
  expect(app.texts()).not.toContain("Contents");
  await app.press("id:pdf-fixed");
  await app.press("id:pdf-apply");
  await app.waitFor("id:pdf-card-1");
  expect(app.texts().some(t => t.includes("已跳过目录页"))).toBe(false);
});

test("a full PDF copy covers repeated pictures in a new library", async () => {
  const app = await open("./App.tsx", {width:1120, height:800});
  const data = samplePdf(Array.from({length:12}, () => "q 540 0 0 710 30 40 cm /Fig Do Q"));
  app.onPick(() => [{name:"Repeated.pdf",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:image-copy");
  await app.press("id:image-copy");
  await app.press("id:save");
  await app.waitFor("id:picture-0");
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
  await app.waitFor("id:note-source-0");
  await app.press("id:note-source-0");
  await app.waitFor("id:note-images-0");
  await app.press("id:note-images-0");
  await app.waitFor("已保存 12 / 12 张");
});

test("Saving an illustrated PDF works without an associated original", async () => {
  const app = await open("./App.tsx", { width:1120,height:800 });
  const data = samplePdf(["q 540 0 0 710 30 40 cm /Fig Do Q"]);
  app.onPick(() => [{name:"Figures.pdf",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:image-copy");
  await app.press("id:image-copy");
  await app.press("id:save");
  await app.waitFor("id:picture-0");
  await app.press("id:detail");
  await app.waitFor("id:zoom-0");
  await app.press("id:reading-source");await app.waitFor("id:pdf-source-state");
  expect(app.texts()).toContain("已保存完整 PDF 副本");
  await app.press("id:dismiss-note-panel");
  expect(app.shows("id:pdf-locate")).toBe(false);
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
  await app.press("id:book-document");
  await app.press("id:close");
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
  await app.waitFor("id:note-source-0");
  await app.press("id:note-source-0");
  await app.waitFor("id:note-images-0");
  await app.press("id:note-images-0");
  await app.waitFor("已保存 1 / 1 张");
  await app.press("id:images-link");
  await app.waitFor("确认改用原件");
  await app.press("id:images-link");
  await app.waitFor("已保存 0 / 1 张");
  await app.press("id:images-back");
  await app.press("id:close");
  await app.press("id:detail");
  await app.waitFor("id:reading-source");await app.press("id:reading-source");
  await app.waitFor("id:pdf-source-state");
  expect(app.texts()).not.toContain("已保存完整 PDF 副本");
  await app.press("id:dismiss-note-panel");
  expect(app.shows("id:pdf-locate")).toBe(false);
  await app.press("id:close");
  await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
  await app.waitFor("id:note-source-0");
  await app.press("id:note-source-0");
  await app.waitFor("id:note-images-0");
  await app.press("id:note-images-0");
  await app.waitFor("当前使用原件");
  let picks=0;
  app.onPick(()=>{picks++;return [];});
  await app.press("id:images-copy");
  await app.waitFor("已保存 1 / 1 张");
  await app.waitFor("当前使用知识库 PDF 副本");
  expect(picks).toBe(0);
});

test("layout preview and offline pages work even without figures",async()=>{
  const app=await open("./App.tsx",{width:1120,height:800});
  const data=samplePdf(["BT /F 12 Tf 30 700 Td (Only text) Tj ET"]);
  app.onPick(()=>[{name:"NoFigures.pdf",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:pdf-options");
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-range");
  expect(app.shows("id:pdf-lopdf")).toBe(false);
  await app.press("id:pdf-apply");
  await app.waitFor("id:pdf-card-0");
  expect(app.texts().some(t=>t.includes("lopdf 原生"))).toBe(false);
  await app.press("id:image-copy");
  await app.press("id:save");
  await app.waitFor("Only text");
  await app.press("id:detail");
  await app.press("id:reading-source");await app.waitFor("id:pdf-source-state");
  expect(app.texts()).toContain("已保存完整 PDF 副本");
  await app.press("id:dismiss-note-panel");
  expect(app.shows("id:pdf-locate")).toBe(false);
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
});

test("PDF link preferences are isolated and forget removed files", async () => {
  const app = await open("./App.tsx", { width: 1050, height: 780, storage: {
    "feedlearn.pdfLinks.v1:": JSON.stringify([["Guide.pdf", "Z:/missing/example.pdf"]]),
  } });
  const data = samplePdf(["BT /F 12 Tf (New revision) Tj ET"]);
  app.onPick(() => [{ name: "Guide.pdf", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("确认导入");
  await app.wait(400);
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  expect(app.shows("id:book-list")).toBe(false);
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
  expect(app.shows("id:pdf-locate")).toBe(false);
  expect(app.storage()["feedlearn.pdfLinks.v1:"]).toBe(undefined);
});

test("PDF section continues across pages without including the next heading", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const data = samplePdf([
    "BT /F 22 Tf 50 730 Td (5.1 Layout) Tj 26 TL /F 12 Tf T* (''') Tj T* (The first part) Tj ET",
    "BT /F 12 Tf 50 730 Td 26 TL (continues here.) Tj T* (''') Tj T* /F 20 Tf (5.2 Another section) Tj T* /F 12 Tf (Separate text) Tj ET",
  ], ["5.1 Layout", "5.2 Another section"]);
  app.onPick(() => [{ name: "Across.pdf", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  // Fixed-size imports join an unfinished passage without a manual toggle.
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-fixed");
  await app.press("id:pdf-fixed");
  await app.press("id:pdf-apply");
  await app.waitFor("id:pdf-card-0");
  await app.press("确认导入");
  await app.wait(350);
  await app.press("id:detail");
  await app.wait(450);
  expect(app.shows("id:book-list")).toBe(false);
  expect(app.texts().some(s => s.includes("The first part") && s.includes("continues here."))).toBe(true);
  expect(app.texts().some(s => s.includes("5.2 Another section") || s.includes("Separate text"))).toBe(false);
  expect(app.texts().some(s => s.includes("第 1–2 页"))).toBe(true);
  expect(app.shows("id:pdf-code-0")).toBe(true);
  const detailColor = app.viewStyle("id:pdf-code-0")?.backgroundColor;
  expect(app.shows("仅看本卡")).toBe(false);
  expect(app.shows("显示续文")).toBe(false);
  await app.press("id:continuous");await app.waitFor("id:book-title-1");await app.waitFor("id:book-title-2");
  await app.press("id:book-section");await app.waitFor("id:detail-scroll");
  expect(app.texts().some(t => t.includes("continues here."))).toBe(true);
  await app.press("id:close");
  expect(app.shows("id:pdf-code-0")).toBe(true);
  expect(app.viewStyle("id:pdf-code-0")?.backgroundColor).toBe(detailColor);
  expect(app.texts()).toContain("5.1 Layout");
  await app.press("id:next");
  expect(app.texts().some(t => t.includes("Separate text"))).toBe(true);
  expect(app.texts()).toContain("5.1 Layout");
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  expect(app.texts()).toContain("5.1 Layout");
  expect(app.texts()).toContain("5.2 Another section");
  expect(app.texts().some(t => t.includes("continues here."))).toBe(true);
});

test("PDF chapter cards really span pages, verify originals and stop at the next bookmark", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const data = samplePdf([
    "BT /F 22 Tf 50 730 Td (5.1 Layout) Tj 26 TL /F 12 Tf T* (Page one ends.) Tj ET",
    "BT /F 12 Tf 50 730 Td 26 TL (Page two continues.) Tj T* /F 20 Tf (5.2 Another section) Tj T* /F 12 Tf (Separate text) Tj ET",
  ], ["5.1 Layout", "5.2 Another section"]);
  app.onPick(() => [{ name: "Chapters.pdf", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("id:pdf-card-0");
  expect(app.texts().some(s => s.includes("按目录分卡"))).toBe(true);
  expect(app.shows("id:pdf-card-1")).toBe(true);
  expect(app.shows("id:pdf-card-2")).toBe(false);
  await app.press("id:pdf-options");
  await app.waitFor("id:pdf-chapter-0");
  await app.press("id:pdf-chapter-0");
  expect(app.texts()).toContain("将解析 2 页");
  await app.press("id:pdf-return");
  await app.waitFor("确认导入");
  await app.press("确认导入");
  await app.wait(400);
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  expect(app.shows("id:pdf-continue")).toBe(false);
  expect(app.texts().some(s => s.includes("Page one ends.") && s.includes("Page two continues."))).toBe(true);
  expect(app.texts().some(s => s.includes("5.2 Another section"))).toBe(false);
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
  await app.type("id:book-number","2");await app.press("id:book-jump");
  await app.waitFor("id:book-image-2");
  await app.waitUntil(()=>Math.abs(app.layout("id:book-image-2")!.y-app.layout("id:book-list")!.y)<3);
  await app.press("id:book-section");await app.waitFor("id:detail-scroll");
  expect(app.texts()).toContain("5.1 Layout");
  await app.press("id:pdf-original");await app.waitFor("id:book-image-2");
  await app.waitUntil(()=>Math.abs(app.layout("id:book-image-2")!.y-app.layout("id:book-list")!.y)<3);
  await app.type("id:book-number","1");await app.press("id:book-jump");
  await app.waitFor("id:book-image-1");
  await app.waitUntil(()=>Math.abs(app.layout("id:book-image-1")!.y-app.layout("id:book-list")!.y)<3);
  await app.press("id:book-back");await app.waitFor("id:reading-card");
  await app.press("id:next");
  expect(app.texts()).toContain("5.2 Another section");
  expect(app.texts()).toContain("Separate text");
  expect(app.texts().some(t => t.includes("Page two continues."))).toBe(false);
});

test("outline jumps to Markdown siblings, collapses parents and switches chapters in full text", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 850 });
  const data = new TextEncoder().encode("# 旅行\n## 地图\n第一段\n### 路线\n第二段\n## 日记\n第三段");
  app.onPick(() => [{ name: "Travel.md", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.wait(350);
  await app.press("id:source-0");
  await app.waitFor("id:toc-4");
  expect(app.texts()).toContain("旅行");
  await app.press("id:toc-toggle-2");
  await app.waitUntil(() => !app.shows("id:toc-4"));
  expect(app.texts()).not.toContain("路线");
  await app.press("id:toc-toggle-2");
  await app.waitFor("id:toc-4");
  await app.press("id:toc-3");
  await app.waitFor("第二段");
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  expect(app.shows("id:sidebar")).toBe(false);
  await app.press("id:chapters");await app.waitFor("id:toc-2");
  await app.press("id:toc-2");
  await app.waitFor("第三段");
  expect(app.shows("id:detail-scroll")).toBe(true);
  await app.press("id:close");
  await app.press("id:source-0");
  await app.waitUntil(() => !app.shows("id:toc-1"));
  expect(app.texts()).toContain("第三段");
});

test("locate expands the current note branch and scrolls its card into view", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  const content = "# 定位\n" + Array.from({ length: 40 }, (_, i) =>
    `## 定位章节 ${i}\n内容 ${i}\n`).join("\n");
  app.onPick(() => [{ name: "定位.md", data: new TextEncoder().encode(content) }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.waitFor("定位章节 0");
  expect(app.shows("id:toc-current-item")).toBe(false);
  for (let i = 0; i < 35; i++) await app.press("id:next");
  await app.waitFor("定位章节 35");
  expect(app.shows("id:toc-current-item")).toBe(false);
  await app.press("id:toc-locate");
  await app.waitFor("id:toc-current-item");
  const list = app.layout("id:source-list")!;
  const target = app.layout("id:toc-current-item")!;
  expect(target.y >= list.y && target.y < list.y + list.height).toBe(true);
});

test("outline opens nested PDF bookmarks and targets the right card by id", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 850 });
  const data = samplePdf([
    "BT /F 22 Tf 50 730 Td (First) Tj 26 TL /F 12 Tf T* (Alpha) Tj ET",
    "BT /F 12 Tf 50 730 Td 26 TL (Continuation) Tj T* /F 20 Tf (Second) Tj T* /F 12 Tf (Beta) Tj ET",
  ], ["First", "Second"], "Part A");
  app.onPick(() => [{ name: "Outline.pdf", data }]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.wait(350);
  await app.press("id:source-0");
  await app.waitFor("id:toc-3");
  expect(app.texts()).toContain("Part A");
  await app.press("id:toc-3");
  await app.waitFor("Beta");
  await app.press("id:toc-2");
  expect(app.texts().some(t => t.includes("Alpha") && t.includes("Continuation"))).toBe(true);
  await app.press("id:detail");
  await app.waitFor("id:pdf-original");
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
  await app.type("id:book-number","2");await app.press("id:book-jump");
  await app.waitFor("id:book-image-2");
  await app.waitUntil(()=>Math.abs(app.layout("id:book-image-2")!.y-app.layout("id:book-list")!.y)<3);
  await app.press("id:book-section");await app.waitFor("id:detail-scroll");
  await app.press("id:chapters");await app.waitFor("id:toc-1");
  await app.press("id:toc-1");await app.waitFor("Beta");
  expect(app.shows("id:book-list")).toBe(false);
  await app.press("id:close");await app.waitFor("id:sidebar");
  await app.press("id:toc-collapse");
  await app.waitUntil(() => !app.shows("id:toc-1"));
});

test("drafts survive navigation in both editors and are discarded only explicitly",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:detail");
  await app.waitFor("id:section-body");
  const body=()=>app.layout("id:section-body")!;
  const before=body();
  await app.press("id:add-memo");
  await app.waitFor("id:memo-input");
  const panel=app.layout("id:card-notes")!;
  expect(panel.x>560&&panel.y>58&&panel.x+panel.width<1120&&panel.y+panel.height<800).toBe(true);
  expect(body().x===before.x&&body().y===before.y&&body().width===before.width).toBe(true);
  await app.drag("id:notes-header",{x:-210,y:-110});
  expect(app.layout("id:card-notes")!.x<panel.x-150&&body().x===before.x&&body().width===before.width).toBe(true);
  await app.type("id:memo-input","First draft");
  await app.press("id:drawer-close");
  await app.press("id:close");
  await app.press("id:next");
  await app.press("id:prev");
  await app.press("id:card-memo");
  await app.waitFor("id:memo-input");
  expect(app.value("id:memo-input")).toBe("First draft");
  await app.press("id:memo-save");
  await app.press("id:all-memos");
  await app.press("id:memo-actions-1");
  await app.press("id:memo-edit-1");
  await app.clear("id:memo-input");
  await app.type("id:memo-input","Second draft");
  await app.press("id:study-stats");
  await app.press("id:study-marks");
  await app.waitFor("继续草稿");
  await app.press("id:memo-edit-1");
  expect(app.value("id:memo-input")).toBe("Second draft");
  await app.press("id:memo-discard");
  await app.waitFor("确认放弃");
  await app.press("id:memo-discard");
  await app.waitFor("First draft");
  expect(app.shows("继续草稿")).toBe(false);
});
test("card and memo filters are independent and hidden picks require explicit resolution",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:library");
  await app.press("id:study-cards");
  await app.press("id:card-multi");await app.press("id:study-all");
  await app.type("id:study-find","No such sample");
  await app.waitFor("移除筛选外 6 项");
  await app.press("id:study-marks");
  expect(app.value("id:memo-find")).toBe("");
  await app.type("id:memo-find","different");
  await app.press("id:study-cards");
  expect(app.value("id:study-find")).toBe("No such sample");
  await app.press("id:study-keep");
  await app.waitFor("0 张");await app.waitFor("已选 0 张");
  await app.press("id:study-marks");
  expect(app.value("id:memo-find")).toBe("different");
});

test("management list returns to its previous scroll position after switching sections",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:890,height:660});
  const text=Array.from({length:40},(_,i)=>"# Chapter "+i+"\nBody "+i).join("\n");
  app.onPick(()=>[{name:"Scroll.md",data:new TextEncoder().encode(text)}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("id:save");
  await app.press("id:library");
  await app.press("id:study-cards");
  await app.type("id:study-find","Scroll.md");
  await app.waitFor("40 张");expect(app.shows("id:batch-tools")).toBe(false);
  const start=app.layout("id:study-card-12")!.y;
  await app.scroll("id:study-rows",244);
  await app.wait(200);
  const before=app.layout("id:study-card-12")!.y;
  expect(before<start-100).toBe(true);
  await app.press("id:study-marks");
  await app.press("id:study-cards");
  await app.wait(200);
  expect(Math.abs(app.layout("id:study-card-12")!.y-before)<2).toBe(true);
  await app.press("id:card-multi");await app.press("id:study-select-11");
  await app.keyboard.down("shift");await app.press("id:study-card-13");await app.keyboard.up("shift");
  await app.waitFor("已选 3 张");await app.press("id:peek-12");
  await app.waitFor("id:detail-scroll");await app.press("id:close");
  await app.waitFor("已选 3 张");expect(app.value("id:study-find")).toBe("Scroll.md");
});
