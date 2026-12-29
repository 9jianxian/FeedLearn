import { registry } from "./reader";
import { canCheckTextLink, createOriginal } from "../desktop/features/reader/original";
import { samplePdf } from "../desktop/pdfFixture";
import { expect,open,test } from "nsh/test";
import { createPosition } from "../shared/position";
import { decodeShelf } from "../shared/library";

test("Android management list opens local note actions beside the trigger and back keeps the list",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  app.onPick(()=>[{name:"example.md",data:new TextEncoder().encode("# Test\nSource details")}]);
  await app.press("id:import");await app.press("id:import-file");
  await app.waitFor("id:confirm");await app.press("id:confirm");await app.waitFor("Test");
  await app.press("id:tab-library");await app.press("id:library-manage");await app.press("id:library-notes");
  await app.waitFor("id:note-source-0");
  await app.press("id:note-source-0");await app.waitFor("id:source-popup");
  const popup=app.layout("id:source-popup")!;
  expect(popup.x>=0&&popup.y>=0&&popup.x+popup.width<=361&&popup.y+popup.height<=721).toBe(true);
  await app.waitFor("id:source-state");
  await app.back();await app.waitFor("id:note-list");
  expect(app.shows("id:source-popup")).toBe(false);
  await app.press("id:note-open-0");await app.waitFor("id:source-close");
  await app.press("id:source-close");
  expect(app.shows("id:note-source-0")).toBe(true);
});

test("Android context reading checks file grants only for standalone text notes",()=>{
  for(const name of ["docs [1]/a.md","docs [1]/sub/a.TXT","docs [2]/sub/b.markdown","docs\\sub\\c.md"]){
    expect(canCheckTextLink(name,true)).toBe(false);
    expect(canCheckTextLink(name,false)).toBe(true);
  }
  for(const name of ["a.md","b.MARKDOWN","笔记.txt"])expect(canCheckTextLink(name,true)).toBe(true);
  for(const name of ["Clips/片段.md","a.pdf"])expect(canCheckTextLink(name,true)).toBe(false);
});

test("Android search jumps through literal matches and returns to the result and original card",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:820});
  const data=new TextEncoder().encode("# StartHere\nOriginal\n# FoundHere\n"+("行文。".repeat(500))+" --path=a+b 中间 --path=a+b 结束");
  app.onPick(()=>[{name:"lookup.md",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("StartHere");
  await app.wait(350);
  await app.press("id:search");
  await app.waitFor("id:query");
  expect(app.shows("id:search-words")||app.shows("id:search-history")).toBe(false);
  await app.type("id:query","--path=a+b");
  await app.waitFor("FoundHere");
  await app.press("id:search-range");await app.waitFor("id:scope-search-favorite");
  await app.press("id:scope-search-favorite");await app.waitFor("id:search-widen");
  await app.press("id:search-widen");await app.waitFor("FoundHere");
  expect(app.value("id:query")).toBe("--path=a+b");
  await app.press("FoundHere");
  await app.waitFor("id:match-next");
  await app.wait(500);
  expect(app.texts().some(v=>/^[1-9]\d?%$|^100%$/.test(v))).toBe(true);
  expect(app.shows("id:open-note")).toBe(false);
  await app.press("id:match-next");
  await app.waitFor("2 / 2");
  await app.press("id:match-prev");
  await app.waitFor("1 / 2");
  await app.press("id:return-search");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("--path=a+b");
  await app.waitFor("FoundHere");
  await app.press("id:search-clear");await app.waitFor("id:recent-0");
  await app.press("id:recent-0");await app.waitFor("FoundHere");
  await app.press("id:search-clear");await app.press("id:forget-recent-0");
  await app.waitUntil(()=>!app.shows("id:search-history"));
  await app.back();
  await app.waitFor("StartHere");
});

test("Android search keeps code copy and cycles repeated literal matches",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.press("id:search");
  await app.waitFor("id:query");
  await app.type("id:query","a");
  await app.waitFor("用代码验证一个猜想");
  await app.press("用代码验证一个猜想");
  await app.waitFor("id:code-copy");
  await app.waitFor("id:code-hits");
  await app.waitFor("1 / 5");
  await app.press("id:match-next");
  await app.waitFor("2 / 5");
  await app.press("id:code-copy");
  await app.waitFor("已复制");
});

test("Android widget routes only change the main tab",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:740});
  await app.waitFor("id:tab-read");
  await app.openWithUrl("feedlearn://widget/review");
  await app.waitFor("id:review-range");
  await app.openWithUrl("feedlearn://widget/read");
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("id:full");
  await app.openWithUrl("feedlearn://widget/review");
  expect(app.shows("id:full")).toBe(true);
});

test("Android settings filter and clear on a narrow screen",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:340,height:680});
  await app.press("id:tab-settings");
  await app.type("id:find-settings","日志");
  expect(app.shows("id:about")).toBe(true);
  expect(app.shows("id:data")).toBe(false);
  expect(app.shows("id:reading")).toBe(false);
  await app.press("id:clear-settings");
  await app.waitFor("id:reading");
  await app.type("id:find-settings","浮窗");
  await app.waitFor("id:reading");
  expect(app.shows("id:data")).toBe(false);
  await app.press("id:reading");
  await app.waitFor("id:shortcut-option-0");
});

test("Android immersive feedback is centered above the safe area and bottom controls",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:740,safeArea:{top:24,bottom:22,left:0,right:0}});
  for(let i=0;i<2;i++){
    await app.press("id:card-more");
    await app.press("id:favorite");
  }
  await app.waitFor("id:undo-flag");
  const bar=app.layout("id:flag-feedback")!;
  expect(Math.abs(bar.x+bar.width/2-180)<2).toBe(true);
  expect(Math.abs(bar.y+bar.height-(740-22-72))<2).toBe(true);
  await app.press("id:undo-flag");
  expect(app.shows("id:flag-feedback")).toBe(false);
});

test("Android immersive text follows scroll, restores buttons and keeps progress",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:700,storage:{"feedlearn.appearance.v1":'{"hide":1,"indent":1,"font":1}'}});
  const data=new TextEncoder().encode("# 阅读\n\n"+"散步时记得观察身边熟悉的地方。\n\n".repeat(100));
  app.onPick(()=>[{name:"long.md",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.scroll("id:detail-scroll",500);
  await app.wait(300);
  expect(app.shows("id:focus")).toBe(false);
  expect(app.texts().some(v=>/^[1-9]\d?%$/.test(v))).toBe(true);
  await app.press("id:read-percent");
  await app.waitFor("id:focus");
  await app.back();
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.wait(300);
  expect(app.texts().some(v=>/^[1-9]\d?%$/.test(v))).toBe(true);
});

test("Android reading tools and shelf folders can be configured",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:760});
  await app.longPress("id:detail");
  await app.waitFor("id:shortcut-option-1");
  await app.press("id:shortcut-option-1");
  await app.waitUntil(()=>app.storage()["feedlearn.appearance.v1"]?.includes('"shortcut":1'));
  await app.back();
  await app.press("id:detail");
  expect(app.shows("id:full")).toBe(false);
  await app.press("id:card-more");
  await app.waitFor("id:menu-detail");
  await app.press("id:menu-detail");
  await app.waitFor("id:full");
  await app.back();
  await app.press("id:tab-library");
  await app.press("id:bookshelf");
  await app.longPress("id:book-0");await app.press("id:book-collect");
  await app.press("id:group-new");await app.type("id:range-name","学习写作");
  await app.press("id:range-save");await app.waitFor("id:book-0");
  await app.press("id:shelf-folders");await app.waitFor("id:group-path-0");
  await app.press("id:edit-group-0");await app.waitFor("已选 1 份资料");
  await app.press("id:group-note-0");await app.waitFor("已选 0 份资料");
  await app.press("id:shelf-dismiss");await app.waitFor("id:book-0");
  await app.press("id:shelf-folders");await app.press("id:group-path-0");await app.waitFor("id:book-0");
});
test("Android bookshelf supports long press, filters, bulk changes and goals",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:760,colorScheme:"dark"});
  await app.press("id:tab-library");
  const left=app.layout("id:bookshelf")!.x;
  await app.press("id:bookshelf");
  await app.waitFor("id:book-0");
  expect(app.layout("id:bookshelf")!.x).toBe(left);
  await app.setViewport(760,380);await app.wait(140);
  expect(app.layout("id:books")!.height>90).toBe(true);
  await app.setViewport(360,760);await app.wait(140);
  await app.press("id:shelf-sort");await app.press("id:sort-name");
  await app.press("id:shelf-filter");await app.press("id:filter-advanced");
  await app.press("id:shelf-age-1");await app.press("id:filter-reset");await app.press("id:filter-results");
  await app.longPress("id:book-0");await app.press("id:book-select");
  expect(app.shows("id:books-later")).toBe(false);
  await app.back();await app.waitFor("id:shelf-query");
  await app.press("id:library-manage");await app.press("id:study-cards");
  await app.press("id:card-multi");await app.press("id:study-all");await app.press("id:batch-flag");
  await app.press("id:batch-choice-2");await app.back();
  await app.press("id:library-records");await app.press("id:record-later");
  await app.waitFor("id:source");
  await app.press("id:tab-library");
  await app.press("id:library-records");
  await app.press("id:study-stats");
  await app.waitFor("id:daily-goals");
  await app.press("id:daily-goals");
  await app.press("id:readGoal1");
  await app.waitUntil(()=>app.storage()["feedlearn.appearance.v1"]?.includes('"readGoal":11'));
  expect(app.shows("id:daily-report")).toBe(true);
});

test("Android quick import skips a chapter and selects a reading range",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:760});
  app.onPick(()=>[{name:"sections.md",data:new TextEncoder().encode("# SkipMe\nIntroduction\n# KeepMe\nContent")}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.press("id:skip-chapter-0");
  await app.press("id:confirm");
  await app.waitFor("KeepMe");
  await app.press("id:more-filters");
  await app.press("id:choose-scope");
  await app.waitFor("id:books");
  await app.press("id:book-0");await app.press("id:start-reading");await app.press("id:books-random");
  await app.waitFor("所选资料");
  expect(app.shows("SkipMe")).toBe(false);
});

test("Android import preview, reading, marks, source and chapters",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("id:import");
  const data=new TextEncoder().encode("# 移动阅读\n## 第一节\n这是第一段。\n## 第二节\n这是第二段。");
  app.onPick(()=>[{name:"便携.md",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  expect(app.texts()).toContain("1 张卡片");
  expect(app.texts()).toContain("1.  移动阅读");
  await app.press("id:cancel");
  await app.press("id:tab-library");
  expect(app.texts()).not.toContain("便携.md");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:advanced");
  await app.waitFor("id:heading-2");
  await app.press("id:heading-2");
  // Selecting a level replaces the draft and returns to the quick preview.
  await app.waitFor("id:confirm");
  await app.waitFor("2 张卡片");
  expect(app.texts()).toContain("便携.md");
  expect(app.texts()).toContain("1.  第一节");
  expect(app.texts()).toContain("2.  第二节");
  await app.press("id:confirm");
  await app.waitFor("第一节");
  await app.press("id:card-more");
  await app.press("id:next");
  await app.back();
  await app.waitFor("第二节");
  await app.press("id:card-more");
  await app.press("id:favorite");
  await app.press("id:card-more");
  await app.press("id:later");
  await app.press("id:detail");
  await app.waitFor("id:full");
  expect(app.texts()).toContain("这是第二段。");
  await app.back();
  await app.waitFor("id:source");
  await app.press("id:source");
  await app.press("id:to-chapters");
  await app.waitFor("id:chapter-0");
  await app.press("id:chapter-0");
  await app.waitFor("第一节");
  await app.press("id:more-filters");
  await app.press("id:filter-favorite");
  await app.waitFor("第二节");
  expect(app.shows("id:collection-search")).toBe(false);
  await app.press("id:collection-filter");await app.waitFor("id:collection-query");
  await app.type("id:collection-query","missing-test-file");await app.waitFor("没有匹配的资料");
  await app.press("id:collection-close");await app.waitFor("第二节");
  await app.press("id:card-more");
  await app.press("id:favorite");
  await app.waitFor("这里还没有卡片");
  await app.press("id:more-filters");
  await app.press("id:filter-later");
  await app.waitFor("第二节");
});

test("Android review full text is reachable from both sides without rating",async()=>{
  const app=await open("./App.tsx",{storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})},platform:"android",width:360,height:800});
  await app.press("id:tab-review");
  await app.waitFor("id:reveal");
  expect(app.shows("id:detail")).toBe(false);
  await app.press("id:reveal");
  const full=app.layout("id:detail")!,first=app.layout("id:rate-0")!,last=app.layout("id:rate-2")!;
  expect(full.height>=48&&full.y>480).toBe(true);
  expect(full.x<=first.x+1&&full.x+full.width>=last.x+last.width-1).toBe(true);
  expect(full.y+full.height+8<=first.y).toBe(true);
  await app.press("id:detail");
  await app.waitFor("id:full");
  await app.back();
  await app.waitFor("id:rate-0");
  expect(app.shows("本轮已完成 0 / 6")).toBe(true);
});

test("Android narrow screen, library, review and settings",async()=>{
  const app=await open("./App.tsx",{storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})},platform:"android",width:320,height:640,colorScheme:"dark"});
  await app.waitFor("id:tab-library");
  expect(app.shows("id:favorite")).toBe(false);
  const floating=app.layout("id:floating-tools")!;
  expect(floating.width<150&&floating.x+floating.width<=320&&floating.y<app.layout("id:tab-library")!.y).toBe(true);
  await app.press("id:card-more");
  expect(app.layout("id:next")!.x+app.layout("id:next")!.width<=320).toBe(true);
  await app.back();
  await app.press("id:tab-library");
  await app.press("id:doc-0");
  await app.waitFor("id:chapter-current");
  await app.press("id:chapter-1");
  await app.press("id:more-filters");
  await app.waitFor("id:document-contents");
  await app.back();
  await app.press("id:tab-review");
  await app.waitFor("id:reveal");
  expect(app.shows("id:rate-2")).toBe(false);
  await app.press("id:reveal");
  const ratings=[0,1,2].map(i=>app.layout("id:rate-"+i)!);
  for(const [i,rect] of ratings.entries()){
    expect(rect.height>=44 && rect.width>=80 && rect.x>=0 && rect.x+rect.width<=320.5).toBe(true);
    if(i)expect(rect.x>=ratings[i-1].x+ratings[i-1].width).toBe(true);
  }
  await app.press("id:rate-2");
  await app.waitFor("本轮已完成 1 / 6");
  expect(Math.abs(app.layout("id:reading-progress")!.width*6-app.layout("id:reading-track")!.width)<4).toBe(true);
  await app.press("id:tab-settings");
  for(const id of ["theme-system","lang-zh","font-21"])expect(app.shows("id:"+id)).toBe(false);
  expect(app.shows("阅读字号")).toBe(false);
  await app.press("id:appearance");
  await app.waitFor("id:theme-dark");
  await app.press("id:lang-en");
  await app.waitFor("General");
  await app.waitFor("Language");
  await app.press("id:lang-zh");
  await app.waitFor("通用");
  await app.waitFor("语言");
  await app.back();
  await app.press("id:reading");
  await app.press("id:font-21");
  await app.back();
  await app.back();
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("Aa 21");
});

test("Android rejects malformed UTF-8 without changing the current note",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  app.onPick(()=>[{name:"bad.md",data:new Uint8Array([255,254,245])}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("请使用 UTF-8 编码保存笔记");
  expect(app.shows("id:confirm")).toBe(false);
  await app.press("id:dismiss");
  expect(app.texts()).toContain("学习手记.md");
});

test("shared flags, saved position and content changes",async()=>{
  const shelf=decodeShelf(JSON.stringify({value:{current:7,documents:[[3,"memo.md",false]],subscriptions:[],
    cards:[[7,3,"标题","父级",9,null]]}}));
  const card=shelf.cards[0];
  expect(card.favorite&&card.later&&!card.mastered&&!card.dismissed).toBe(true);
  let raw="";
  const prefs={getItem:async()=>raw,setItem:async(_:string,v:string)=>{raw=v;}};
  const make=()=>createPosition(prefs,"mobile",()=>{throw Error("save");});
  const p=make();
  p.enter(card,"正文",true,true);
  p.scroll(270);
  p.flush();
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  const other=make();
  let id=0;
  await other.load(entry=>{id=entry.id;});
  expect(id).toBe(7);
  other.enter(card,"正文",true,true);
  expect(other.y()).toBe(270);
  other.enter(card,"更新",true,true);
  expect(other.y()).toBe(0);
});

test("Android preview blocks removal of a chapter and keeps the original body",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:780});
  let source="# First\n第一段\n# Second\n保留第二段";
  app.onPick(()=>[{name:"draft.md",data:new TextEncoder().encode(source)}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("First");
  source="# First\n第一段";
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("同名更新涉及归档或匹配冲突，已保留旧卡。请进入更新审查。");
  expect(app.shows("id:confirm")).toBe(false);
  await app.back();
  await app.press("id:card-more");
  await app.press("id:next");
  await app.back();
  await app.press("id:detail");
  await app.waitFor("保留第二段");
});

test("Android only activates known private libraries",()=>{
  for(const name of ["../library","/absolute","other","feedlearn-7.restored/..","feedlearn-12.restored"]){
    let blocked=false;
    try{registry(JSON.stringify({active:name,copies:name==="feedlearn-12.restored"?[]:[name]}));}
    catch{blocked=true;}
    expect(blocked).toBe(true);
  }
  const name="feedlearn-7.restored";
  expect(registry(JSON.stringify({active:name,copies:[name]})).active).toBe(name);
});

test("Android opens all library sections and batch actions without desktop menus",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:812});
  await app.waitFor("id:tab-library");
  await app.press("id:tab-library");
  await app.press("id:library-records");
  for(const [section,target] of [["study-marks","memo-find"],["study-stats","stats-scroll"]]){
    await app.press("id:"+section);
    await app.waitFor("id:"+target);
    await app.back();
  }
  await app.press("id:library-manage");
  expect(app.shows("id:study-marks")).toBe(false);
  expect(app.shows("id:study-stats")).toBe(false);
  expect(app.shows("id:library-folder")).toBe(false);
  for(const [section,target] of [["library-notes","source-add"],
    ["library-feeds","feed-url"],["study-labels","label-new"]]){
    await app.press("id:"+section);
    await app.waitFor("id:"+target);
    await app.back();
  }
  await app.press("id:study-cards");
  expect(app.shows("id:batch-tools")).toBe(false);
  await app.longPress("id:study-card-1");await app.waitFor("已选 1 张");
  await app.press("id:peek-1");await app.waitFor("id:full");await app.back();await app.waitFor("已选 1 张");
  await app.press("id:study-all");await app.press("id:batch-flag");
  await app.waitFor("id:batch-choice-0");
  await app.back();
  await app.waitFor("id:study-find");
  await app.press("id:batch-flag");
  await app.waitFor("id:batch-choice-0");
  await app.press("id:batch-choice-0");
  await app.back();
  await app.press("id:tab-read");
  await app.press("id:more-filters");
  await app.press("id:filter-favorite");
  expect(app.texts()).toContain("1 / 6");
  app.onPick(()=>[{name:"managed.md",data:new TextEncoder().encode("# Managed\nThis is imported.")}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.press("id:tab-library");
  await app.press("id:library-notes");
  await app.waitFor("id:note-list");
  await app.waitFor("managed.md");
});

test("Android settings keep refresh, storage, backups and diagnostics separate",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640});
  await app.press("id:tab-settings");
  await app.type("id:find-settings","订阅刷新");
  await app.press("id:mix");
  await app.waitFor("id:quota-save");
  await app.press("id:refresh-every-30");
  await app.waitFor("已开启自动刷新，每 30 分钟更新");
  await app.back();
  await app.type("id:find-settings","回收站");
  await app.waitFor("id:space");
  expect(app.shows("id:data")||app.shows("id:images")).toBe(false);
  await app.press("id:space");
  await app.waitFor("id:refresh-storage");
  expect(app.shows("id:backup-now")||app.shows("id:check-update")).toBe(false);
  await app.back();
  await app.press("id:about");
  await app.press("id:care-release");
  await app.waitFor("id:release-notes");
  expect(app.texts().join(" ")).toContain("GNU GPL 第 3 版");
  expect(app.shows("id:older-releases")).toBe(false);
  await app.press("id:care-release");
  expect(app.shows("id:release-notes")).toBe(false);
  await app.waitFor("id:event-log");
  expect(app.shows("id:dav")).toBe(false);
});

test("Android edits cache limits in storage and retains unlimited on the images page",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:340,height:680});
  await app.press("id:tab-settings");
  await app.press("id:space");
  await app.waitFor("id:care-files");
  await app.waitFor("id:edit-cache");
  await app.press("id:edit-cache");
  await app.type("id:cache-limit","93");
  await app.press("id:save-cache-limit");
  await app.waitFor("缓存上限 · 93 MiB");
  await app.press("id:cache-0");
  await app.waitFor("缓存上限 · 不限制");
  await app.back();
  await app.press("id:images");
  await app.waitFor("缓存上限 · 不限制");
  await app.waitFor("暂无缓存");
  expect(app.shows("id:clear-images")).toBe(false);
  await app.press("id:manage-cache");
  await app.waitFor("id:edit-cache");
  await app.back();
  await app.waitFor("id:images-auto");
});

test("Android data controls, image privacy, search and annotations",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("id:tab-settings");
  await app.press("id:tab-settings");
  await app.press("id:images");
  await app.waitFor("id:images-preview");
  await app.back();
  expect(app.shows("id:keys")).toBe(false);
  await app.press("id:data");
  await app.waitFor("id:restore");
  expect(app.shows("id:export")).toBe(true);
  await app.waitFor("id:backup-now");
  expect(app.shows("id:check-update")||app.shows("id:clear-images")).toBe(false);
  await app.back();
  await app.press("id:about");
  await app.waitFor("id:check-update");
  await app.press("id:event-log");
  await app.press("id:log-errors");
  await app.waitFor("id:log-export");
  expect(app.shows("id:event-log")).toBe(false);
  await app.press("id:back");
  await app.waitFor("id:event-log");
  await app.back();
  await app.press("id:data");
  await app.press("id:dav");
  await app.waitFor("id:dav-delta");
  await app.type("id:dav-address","http://example.org/dav/");
  await app.waitFor("id:dav-http-warning");
  await app.back();
  await app.back();
  await app.press("id:tab-read");
  await app.press("id:search");
  await app.waitFor("id:query");
  await app.type("id:query","学习");
  await app.press("id:search-range");
  await app.press("id:search-words");await app.press("id:group-results");
  await app.press("id:scope-search-notes");
  await app.waitFor("本地笔记 · 包含所有词 · 按资料分组");
  await app.press("id:reset-options");expect(app.value("id:query")).toBe("学习");
  await app.press("id:search-clear");
  await app.back();
  await app.press("id:detail");
  await app.press("id:add-memo");
  await app.type("id:memo-input","Remember this");
  await app.press("id:memo-save");
  await app.waitFor("Remember this");
});

test("Android note editor keeps save above the keyboard in both entry points",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:340,height:700,keyboardHeight:280,safeArea:{top:24,bottom:16,left:0,right:0}});
  await app.press("id:detail");
  await app.press("id:add-memo");
  await app.waitFor("id:memo-input");
  await app.type("id:memo-input","One idea");
  const sheet=app.layout("id:card-notes")!,title=app.layout("id:section-title")!;
  expect(sheet.y>title.y+title.height&&sheet.y+sheet.height<=420).toBe(true);
  await app.setKeyboardHeight(0);await app.wait(120);
  const resting=app.layout("id:card-notes")!;
  expect(Math.abs(resting.height-(700-24-16)/2)<2&&resting.y>title.y+title.height).toBe(true);
  await app.setKeyboardHeight(280);await app.wait(120);
  function check(){
    const save=app.layout("id:memo-save")!;
    expect(save.height>=48&&save.width>=120).toBe(true);
    expect(Math.abs(save.x+save.width/2-170)<3).toBe(true);
    expect(save.y+save.height<=420&&save.y+save.height>=380).toBe(true);
    expect(app.layout("id:memo-input")!.height>64).toBe(true);
    expect(app.shows("id:insert-blank")).toBe(false);
    expect(app.shows("id:insert-link")).toBe(false);
    expect(app.shows("id:memo-tools")).toBe(false);
    expect(app.texts().some(t=>t.includes("/ 4096"))).toBe(false);
  }
  check();
  await app.waitFor("id:memo-discard");
  expect(app.value("id:memo-input")).toBe("One idea");
  await app.back();
  await app.press("id:draft-0");
  await app.press("id:memo-save");
  await app.waitFor("One idea");
  await app.press("id:all-memos");
  await app.press("id:memo-actions-1");
  await app.press("id:memo-edit-1");
  await app.waitFor("id:memo-input");
  check();
  await app.clear("id:memo-input");await app.type("id:memo-input","Unsaved edit");
  expect(app.value("id:memo-input")).toBe("Unsaved edit");
  await app.press("id:memo-discard");
  await app.waitFor("确认放弃");
  await app.press("id:memo-discard");
  await app.waitFor("One idea");
});

test("Android picture pinch zooms about the fingers and hold closes without saving",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:740});
  const data=samplePdf(["BT /F 12 Tf 40 700 Td (Before) Tj ET q 200 0 0 320 30 350 cm /Fig Do Q BT /F 12 Tf 40 300 Td (After) Tj ET"]);
  app.onPick(()=>[{name:"Crops.pdf",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:image-link");
  await app.press("id:save");
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("id:zoom-1");
  await app.press("id:zoom-1");
  await app.waitFor("id:zoom-image");
  expect(app.shows("id:photo-save")).toBe(false);
  await app.drag("id:zoom-stage",{y:165});
  await app.waitUntil(()=>!app.shows("id:picture-viewer"));
  await app.press("id:zoom-1");
  await app.waitFor("id:zoom-image");
  const before=app.layout("id:zoom-image")!.width;
  await app.touch([{id:1,actions:[{type:"down",target:"id:zoom-stage",position:{x:140,y:240}},{type:"move",position:{x:80,y:240}},{type:"pause",duration:720},{type:"up"}]},
    {id:2,actions:[{type:"down",target:"id:zoom-stage",position:{x:200,y:240}},{type:"move",position:{x:260,y:240}},{type:"pause",duration:720},{type:"up"}]}]);
  await app.waitUntil(()=>app.layout("id:zoom-image")!.width>before*1.5);
  const enlarged=app.layout("id:zoom-image")!;
  await app.touch([{id:1,actions:[{type:"down",target:"id:zoom-stage",position:{x:80,y:240}},{type:"move",position:{x:160,y:240}},{type:"up"}]},
    {id:2,actions:[{type:"down",target:"id:zoom-stage",position:{x:260,y:240}},{type:"move",position:{x:180,y:240}},{type:"up"}]}]);
  await app.waitUntil(()=>app.layout("id:zoom-image")!.width<enlarged.width);
  expect(Math.abs(app.layout("id:zoom-image")!.width-before)<1).toBe(true);
  await app.touch([{id:1,actions:[{type:"down",target:"id:zoom-stage"},{type:"pause",duration:750},{type:"up"}]}]);
  await app.waitUntil(()=>!app.shows("id:picture-viewer"));
  expect(app.shows("id:detail-scroll")).toBe(true);
});

test("Android PDF uses shared page navigation and returns directly to the reading card",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:412,height:840});
  const data=samplePdf(["BT /F 12 Tf (First page) Tj ET","BT /F 12 Tf (Final page) Tj ET"]);
  app.onPick(()=>[{name:"mobile.pdf",data}]);
  await app.waitFor("id:import");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:pdf-card-0");
  await app.press("id:save");
  await app.waitFor("mobile.pdf");
  await app.press("id:detail");
  await app.waitFor("id:pdf-original");
  await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");
  const pageWidth=()=>app.layout("id:book-image-1")!.width;
  const start=pageWidth();
  await app.touch([{id:1,actions:[{type:"down",target:"id:book-list",position:{x:130,y:190}},{type:"move",position:{x:50,y:190}},{type:"pause",duration:480},{type:"up"}]},
    {id:2,actions:[{type:"down",target:"id:book-list",position:{x:215,y:190}},{type:"move",position:{x:295,y:190}},{type:"pause",duration:480},{type:"up"}]}]);
  await app.waitUntil(()=>pageWidth()>start*1.5);
  await app.press("id:book-fit");await app.waitUntil(()=>pageWidth()<=start+1);
  await app.press("id:book-number");
  await app.waitFor("id:jump-key-2");await app.press("id:jump-key-2");await app.press("id:book-jump");
  await app.waitFor("id:book-image-2");await app.press("id:book-section");
  await app.waitFor("Final page");await app.back();await app.waitFor("First page");
  await app.press("id:detail");await app.waitFor("id:pdf-original");await app.press("id:pdf-original");
  await app.waitFor("id:book-image-1");await app.press("id:book-back");await app.waitFor("First page");
  expect(app.shows("id:detail-scroll")).toBe(false);
  expect(app.shows("id:book-list")).toBe(false);
});

test("Android PDF reopens through a document grant and forgets an unlinked grant",async()=>{
  type Args=Parameters<typeof createOriginal>;
  const handle="saf:verified";
  let grant:string|null=handle,lookups=0,reads=0;
  const db={
    storagePath:()=>"/private/library",
    hasPdfCopy:()=>false,
    noteSource:(op:string,name:string)=>{
      expect(name).toBe("mobile.pdf");
      if(op==="pdfUnlink")grant=null;
      if(op==="pdfPath")lookups++;
      return JSON.stringify({value:op==="pdfPath"?grant:true});
    },
    linkedPage:(id:number,path:string)=>{
      expect(id).toBe(42);
      expect(path).toBe(handle);
      reads++;
      return JSON.stringify({value:true});
    },
    cancelPage:()=>{},
    pollPage:()=>JSON.stringify({value:false})
  } as unknown as Args[0];
  const card={id:42,name:"mobile.pdf",rss:false,trail:"PDF · 第 1 页"} as NonNullable<ReturnType<Args[1]>>;
  const storage={restricted:false,getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}};
  const restart=()=>createOriginal(db,()=>card,storage,{page:()=>{},lastPage:()=>0});
  const reader=restart();
  await reader.checkLink();
  expect(reader.linked()).toBe(true);
  await reader.open();
  expect(reads).toBe(1);
  await reader.unlink();
  const next=restart();
  await next.checkLink();
  expect(next.linked()).toBe(false);
  expect(lookups).toBe(3);
  await next.open();
  expect(next.error()).toContain("未找到 PDF 原件");
  expect(next.busy()).toBe(false);
  expect(reads).toBe(1);
  await next.open(false,0,true);
  expect(next.error()).toBe("");
  expect(reads).toBe(1);
});

test("Android narrow screen tags are shared across summary and detail",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640});
  await app.waitFor("id:card-tags");
  await app.press("id:card-tags");
  await app.waitFor("id:tag-popup");
  expect(app.layout("id:tag-popup")!.width<=320).toBe(true);
  await app.type("id:tag-name","Practice");
  await app.press("id:tone-2");
  await app.press("id:tag-create");
  await app.waitFor("id:tag-1");
  await app.press("id:tags-close");
  await app.press("id:detail");
  await app.press("id:card-tags");
  await app.waitFor("Practice");
  expect(app.accessibility("id:tag-1")?.selected).toBe(true);
  await app.press("id:tag-1");
  expect(app.accessibility("id:tag-1")?.selected).toBe(false);
  await app.press("id:tags-close");
  await app.back();
  expect(app.shows("Practice")).toBe(false);
});

test("Android confirms a chapter removal only in detailed review and restores from archive",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:844});
  let body="# One\nFirst section\n# Two\nSecond section";
  app.onPick(()=>[{name:"restore.md",data:new TextEncoder().encode(body)}]);
  await app.waitFor("id:import");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("One");
  body="# One\nFirst section";
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:advanced");
  expect(app.shows("id:confirm")).toBe(false);
  await app.press("id:advanced");
  await app.waitFor("id:save");
  await app.press("id:save");
  await app.waitFor("id:tab-library");
  await app.press("id:tab-library");
  await app.press("id:library-manage");
  await app.press("id:library-archive");
  await app.waitFor("Two");
  await app.press("id:archive-all");
  await app.press("id:archive-restore-many");
  await app.press("id:archive-restore-many");
  await app.waitFor("id:archive-empty");
  await app.back();
  await app.press("id:tab-read");
  await app.press("id:card-more");
  await app.press("id:next");
  await app.back();
  await app.waitFor("Two");
});

test("Android management panels and confirmation buttons fit a narrow phone",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640});
  const inside=(id:string)=>{
    const rect=app.layout("id:"+id)!;
    expect(rect.width>0&&rect.height>0&&rect.x>=0&&rect.x+rect.width<=320.5).toBe(true);
  };
  await app.waitFor("id:tab-library");
  await app.press("id:tab-library");
  await app.press("id:library-records");
  await app.press("id:study-stats");
  await app.waitFor("id:mobile-panel");
  inside("mobile-panel");
  for(const id of ["stats-time","stats-count","period-7","period-30"])inside(id);
  await app.back();
  await app.press("id:library-manage");
  for(const [entry,targets] of [
    ["library-notes","source-add note-filter-folder"],["library-feeds","feed-url feed-add feed-auto"],
    ["study-labels","label-new label-query"],["study-cards","study-find card-filter card-multi status-excluded"],
    ["library-archive","archive-query"],
  ]){
    await app.press("id:"+entry);
    await app.waitFor("id:mobile-panel");
    inside("mobile-panel");
    for(const id of targets.split(" "))inside(id);
    if(entry==="study-labels"){
      await app.press("id:label-new");inside("label-name");inside("label-save");await app.press("id:label-cancel");
    }
    if(entry==="library-notes"){
      await app.press("id:source-add");inside("note-file");await app.press("id:source-add-folder");inside("folder-browse");await app.back();
    }
    if(entry==="study-cards"){
      await app.press("id:card-multi");inside("study-all");inside("batch-add");await app.back();
    }
    if(entry==="library-feeds"){
      await app.press("id:feed-auto");
      await app.back();
      await app.waitFor("id:feed-url");
    }
    await app.back();
  }
  await app.press("id:tab-read");
  await app.press("id:more-filters");
  await app.press("id:filter-history");
  expect(app.shows("id:filter-dismissed")).toBe(false);
  await app.press("id:more-filters");
  await app.press("id:filter-feed");
  app.onPick(()=>[{name:"narrow.md",data:new TextEncoder().encode("# Example\nOnly a sample.")}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:advanced");
  await app.press("id:advanced");
  inside("save");
  await app.press("id:save");
  await app.waitFor("id:tab-library");
  await app.press("id:tab-library");
  await app.press("id:library-notes");
  await app.waitFor("id:note-source-0");
  for(const id of ["note-open-0","note-source-0","source-multi"])inside(id);
  await app.press("id:source-multi");inside("note-remove");await app.press("id:source-multi");
  await app.press("id:note-source-0");
  await app.waitFor("id:note-reimport-0");await app.press("id:source-more");await app.waitFor("id:note-delete-0");
  for(const id of ["note-images-0","note-reimport-0","note-delete-0"])inside(id);
  await app.press("id:note-images-0");
  await app.back();
  await app.waitFor("id:note-list");
});

test("Android card gestures, reading actions and type controls",async()=>{
  const app=await open("./App.tsx",{storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})},platform:"android",width:320,height:580});
  await app.waitFor("id:card-swipe");
  await app.scroll("id:excerpt",1000);
  const body=app.layout("id:excerpt-content")!;
  expect(body.y+body.height<=app.layout("id:floating-tools")!.y).toBe(true);
  await app.drag("id:card-swipe",{x:-115,y:2});
  await app.waitFor("2 / 6");
  expect(Math.abs(app.layout("id:excerpt-content")!.y-app.layout("id:excerpt")!.y)<1).toBe(true);
  await app.drag("id:card-swipe",{x:115,y:-5});
  await app.waitFor("1 / 6");
  await app.drag("id:card-swipe",{x:25,y:92});
  await app.drag("id:card-swipe",{x:-36,y:2});
  expect(app.shows("1 / 6")).toBe(true);
  await app.press("id:card-more");
  await app.press("id:order-tools");await app.press("id:card-font");
  await app.press("id:font-19");
  await app.back();
  await app.touch([{id:1,actions:[{type:"down",target:"id:excerpt"},{type:"up"}]}]);
  await app.touch([{id:1,actions:[{type:"down",target:"id:swipe-heading"},{type:"up"}]}]);
  expect(app.shows("id:full")).toBe(false);
  await app.drag("id:detail",{x:12,y:1});
  expect(app.shows("id:full")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("Aa 19");
  await app.back();
  await app.press("id:tab-review");
  await app.drag("id:card-swipe",{x:-116,y:5});
  expect(app.shows("id:reveal")).toBe(true);
  expect(app.shows("本轮已完成 0 / 6")).toBe(true);
  await app.press("id:review-range");
  await app.press("id:scope-favorites");
  await app.waitFor("这里还没有卡片");
});

test("Android reading preference survives scopes and review",async()=>{
  const app=await open("./App.tsx",{storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})},platform:"android",width:360,height:780});
  await app.waitFor("id:card-more");
  await app.press("id:card-more");
  await app.press("id:shuffle");
  await app.back();
  await app.press("id:more-filters");
  await app.press("id:filter-notes");
  await app.press("id:card-more");
  expect(app.shows("id:shuffle-on")).toBe(true);
  await app.back();
  await app.press("id:tab-review");
  await app.waitFor("id:reveal");
  await app.press("id:tab-read");
  await app.waitFor("本地笔记");
  await app.press("id:card-more");
  expect(app.shows("id:shuffle-on")).toBe(true);
  await app.waitUntil(()=>app.storage()["feedlearn.android.shuffle.v1"]==="1");
  await app.press("id:shuffle");
  await app.waitUntil(()=>app.storage()["feedlearn.android.shuffle.v1"]==="0");
});

test("Android reading preference returns on launch",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780,storage:{"feedlearn.android.shuffle.v1":"1"}});
  await app.waitFor("id:card-more");
  await app.press("id:card-more");
  await app.waitFor("id:shuffle-on");
});

test("Android restores the stored order and original range across review",async()=>{
  const saved={mode:"notes",ordered:false,id:1,ids:[1,3,5,2,6,4],prior:[]};
  const app=await open("./App.tsx",{platform:"android",width:360,height:780,
    storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1}),"feedlearn.android.shuffle.v1":"1","feedlearn.round.v2:mobile":JSON.stringify(saved)}});
  await app.waitFor("本地笔记");
  await app.waitFor("1 / 6");
  await app.drag("id:swipe-heading",{x:-112,y:0});
  await app.waitFor("2 / 6");
  const second=app.texts();
  expect(second.map(s=>s.replace(/\n/g,""))).toContain("用代码验证一个猜想");
  await app.press("id:tab-review");
  await app.waitFor("id:reveal");
  await app.press("id:tab-read");
  await app.waitFor("2 / 6");
  expect(app.texts()).toEqual(second);
  await app.drag("id:swipe-heading",{x:112,y:0});
  await app.waitFor("1 / 6");
  expect(app.texts().map(s=>s.replace(/\n/g,""))).toContain("费曼学习法，用自己的话讲清楚");
});

test("Android reading edges turn only after scrolling the block",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  const data=new TextEncoder().encode("# Before\nText\n# Grid\n\n| First | Second | Third | Fourth | Fifth | Sixth | Seventh | Eighth | Ninth | Tenth |\n|---|---|---|---|---|---|---|---|---|---|\n| aaa | bbb | ccc | ddd | eee | fff | ggg | hhh | iii | jjj |\n\n# Script\n\n~~~js\nconst message = '"+ "long code ".repeat(12) +"';\n~~~\n\n# After\nEnd");
  app.onPick(()=>[{name:"edges.md",data}]);
  await app.waitFor("id:import");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("Before");
  await app.drag("id:swipe-heading",{x:-105,y:0});
  const block="id:horizontal-block-0";
  const content=()=>app.layout("id:horizontal-content-0")!;
  const right=(id:string)=>app.layout(id)!.x+app.layout(id)!.width;
  for(const full of [false,true]){
    if(full)await app.press("id:detail");
    for(const [name,next] of [["Grid","Script"],["Script","After"]]){
      await app.waitFor(name);
      await app.drag(block,{x:-95,y:0});
      expect(app.shows(name)).toBe(true);
      expect(content().x<app.layout(block)!.x).toBe(true);
      for(let i=0;i<16&&right("id:horizontal-content-0")>right(block)+1;i++){
        await app.drag(block,{x:-135,y:0});
        expect(app.shows(name)).toBe(true);
      }
      expect(Math.abs(right("id:horizontal-content-0")-right(block))<2).toBe(true);
      await app.drag(block,{x:-30,y:0});
      await app.drag(block,{x:-65,y:92});
      expect(app.shows(name)).toBe(true);
      await app.drag(block,{x:-105,y:-4});
      if(full){
        const number=name==="Grid"?2:3;
        await app.waitFor("id:book-focus-"+number);
        await app.drag("id:book-title-"+number,{x:96,y:1});
        await app.waitUntil(()=>!app.shows("id:book-list"));
        expect(app.shows(name)&&app.shows("id:full")).toBe(true);
        await app.press("id:chapters");await app.waitFor("id:toc-"+number);await app.press("id:toc-"+number);
      }
      await app.waitFor(next);
      expect(app.shows("id:full")).toBe(full);
    }
    if(full){
      await app.drag("id:detail-scroll",{x:105,y:0});
      expect(app.shows("After")&&!app.shows("id:book-list")).toBe(true);
      await app.press("id:chapters");await app.waitFor("id:toc-2");await app.press("id:toc-2");
    }else await app.drag("id:swipe-heading",{x:105,y:0});
    await app.waitFor("Script");
    for(let i=0;i<16&&content().x<app.layout(block)!.x-1;i++)await app.drag(block,{x:135,y:0});
    await app.drag(block,{x:105,y:4});
    if(full){
      expect(app.shows("Script")&&!app.shows("id:book-list")).toBe(true);
      await app.press("id:chapters");await app.waitFor("id:toc-1");await app.press("id:toc-1");
    }
    await app.waitFor("Grid");
    await app.drag(block,{x:105,y:4});
    if(full){
      expect(app.shows("Grid")&&!app.shows("id:book-list")).toBe(true);
      continue;
    }
    await app.waitFor("Before");
    await app.drag("id:swipe-heading",{x:-105,y:0});
    await app.waitFor("Grid");
  }
});

test("Android horizontal content keeps wide Markdown formulas local and exposes formula actions",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:740});
  const tex="a_0"+Array.from({length:22},(_,i)=>"+a_{"+(i+1)+"}").join("");
  const data=new TextEncoder().encode("# Algebra\n\n$$\n"+tex+"\n$$\n\n# NextCard\nOther text");
  app.onPick(()=>[{name:"formula.md",data}]);
  await app.waitFor("id:import");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("id:horizontal-block-0");
  const x=()=>app.layout("id:horizontal-content-0")!.x;
  const original=x();
  await app.drag("id:horizontal-block-0",{x:-90,y:0});
  expect(x()<original).toBe(true);
  expect(app.shows("Algebra")).toBe(true);
  expect(app.shows("id:zoom-stage")).toBe(false);
  await app.press("id:formula-0");
  await app.waitFor("id:zoom-formula");
  expect(app.shows("id:formula-copy")).toBe(true);
  expect(app.shows("id:photo-save")).toBe(false);
  await app.press("id:formula-cover");
  await app.waitFor("取消遮挡");
  await app.press("id:formula-memo");
  await app.waitFor("id:memo-input");
  await app.waitFor("id:formula-quote");
});

test("Android horizontal content keeps the swipe and the title still changes cards",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640});
  const data=new TextEncoder().encode("# Table\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n# Text\nOther text");
  app.onPick(()=>[{name:"table.md",data}]);
  await app.waitFor("id:import");
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("Table");
  await app.waitFor("id:horizontal-block-0");
  expect(app.shows("id:table-expand")).toBe(false);
  await app.drag("id:horizontal-block-0",{x:-112,y:0});
  expect(app.shows("Table")).toBe(true);
  await app.drag("id:horizontal-block-0",{x:-112,y:0});
  await app.waitFor("Text");
  await app.drag("id:excerpt",{x:112,y:0});
  await app.waitFor("Table");
  await app.drag("id:swipe-heading",{x:-112,y:0});
  await app.waitFor("Text");
  await app.drag("id:excerpt",{x:112,y:0});
  await app.waitFor("Table");
  await app.touch([{id:1,actions:[{type:"down",target:"id:swipe-heading"},{type:"up"}]}]);
  expect(app.shows("id:full")).toBe(false);
  await app.press("id:detail");
  await app.waitFor("id:full");
});

test("Android swipe from body on a card with code, then in full text",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("id:import");
  const data=new TextEncoder().encode("# First\nBefore\n\n~~~js\nconst x = 1;\n~~~\n\nAfter\n# Second\nSome text");
  app.onPick(()=>[{name:"code.md",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("First");
  await app.press("id:card-more");
  await app.press("id:shuffle");
  expect(app.shows("First")&&app.shows("id:shuffle-on")).toBe(true);
  await app.press("id:next");
  expect(app.shows("Second")).toBe(true);
  await app.press("id:shuffle");
  expect(app.shows("Second")&&app.shows("2 / 2")).toBe(true);
  await app.press("id:prev");
  await app.back();
  await app.drag("id:excerpt",{x:-95,y:25});
  expect(app.shows("Second")).toBe(true);
  await app.press("id:detail");
  await app.drag("id:detail-scroll",{x:110,y:15});
  expect(app.shows("Second")&&app.shows("id:full")&&!app.shows("id:book-list")).toBe(true);
  await app.drag("id:detail-scroll",{x:-120,y:-8});
  await app.waitFor("id:book-focus-2");
  await app.drag("id:book-body-2",{x:112,y:3});
  await app.waitUntil(()=>!app.shows("id:book-list"));
  expect(app.shows("Second")&&app.shows("id:full")).toBe(true);
});

test("Android dock follows either button and snaps inside the reading area",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("id:detail");
  const tool=()=>app.layout("id:floating-tools")!;
  const initial=tool();
  const before=app.layout('id:excerpt')!;
  expect(initial.x>180).toBe(true);
  await app.drag("id:detail",{x:-191,y:-203});
  expect(app.shows("id:full")).toBe(false);
  expect(tool().x===16&&tool().y<initial.y-130).toBe(true);
  const left=tool();
  const unchanged=()=>{
    const after=app.layout("id:excerpt")!;
    expect([after.x,after.y,after.width,after.height]).toEqual([before.x,before.y,before.width,before.height]);
  };
  expect(left.width<=40).toBe(true);
  unchanged();
  await app.press("id:detail");
  await app.waitFor("id:full");
  expect(app.shows("id:tasks")).toBe(false);
  await app.back();
  expect(Math.abs(tool().y-left.y)<1&&tool().x===16).toBe(true);
  await app.drag("id:card-more",{x:169,y:148});
  expect(tool().x>180&&tool().x+tool().width===344).toBe(true);
  unchanged();
  expect(app.shows("id:pager")).toBe(false);
  await app.press("id:card-more");
  await app.waitFor("id:pager");
});

test("Android home keeps two actions and opens import destinations",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640});
  await app.waitFor("id:search");
  expect(app.shows("id:tasks")||app.shows("id:shuffle")).toBe(false);
  await app.press("id:card-more");
  await app.waitFor("id:shuffle");
  await app.waitFor("id:shuffle-off");
  await app.press("id:shuffle");
  await app.waitFor("id:shuffle-on");
  await app.press("id:shuffle");
  await app.waitFor("id:shuffle-off");
  await app.back();
  for(const [choice,target] of [["folder","folder-browse"],["feed","feed-url"]]){
    await app.press("id:import");
    for(const id of ["file","folder","feed","backup"])expect(app.shows("id:import-"+id)).toBe(true);
    await app.press("id:import-"+choice);
    await app.waitFor("id:"+target);
    await app.back();
  }
  await app.press("id:import");
  await app.back();
  expect(app.shows("id:import-file")).toBe(false);
  await app.press("id:tab-library");
  expect(app.shows("id:tasks")).toBe(false);
  await app.press("id:tab-settings");
  expect(app.shows("id:tasks")).toBe(false);
  await app.press("id:data");
  expect(app.shows("id:dialog-tasks")).toBe(false);
  await app.keyboard.press("mod+shift+t");
  await app.waitFor("id:task-popup");
});

test("Android chapter sheet finds the parent context and returns to reading",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  const data=new TextEncoder().encode("# 运维\n## 缓存\n### 常见错误\n目录无法写入\n## 服务\n### 常见错误\n端口占用");
  app.onPick(()=>[{name:"ops.md",data}]);
  await app.press("id:import");
  await app.press("id:import-file");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("id:chapters");
  await app.press("id:chapters");
  await app.waitFor("id:toc-query");
  await app.type("id:toc-query","不存在");
  await app.waitFor("id:toc-reset");
  await app.press("id:toc-reset");
  await app.waitFor("id:toc-1");
  await app.type("id:toc-query","服务");
  await app.waitUntil(()=>!app.shows("id:toc-0"));
  await app.press("id:toc-1");
  await app.waitFor("端口占用");
  await app.press("id:chapters");
  await app.press("id:toc-resume");
  await app.waitFor("id:detail-scroll");
});

test("finished review resumes the exact reading card on android",async()=>{
  const app=await open("./App.tsx",{storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})},platform:"android",width:360,height:800});
  await app.waitFor("1 / 6");
  await app.drag("id:swipe-heading",{x:-132,y:0});
  await app.waitFor("2 / 6");
  await app.press("id:tab-review");
  for(let n=0;n<6;n++){
    await app.waitFor("id:reveal");
    if(n){
      const feedback=app.layout("id:flag-feedback")!;
      expect(feedback.y+feedback.height<app.layout("id:reveal")!.y).toBe(true);
    }
    await app.press("id:reveal");
    await app.waitFor("id:rate-1");
    await app.press("id:rate-1");
  }
  await app.waitFor("id:review-resume");
  await app.press("id:review-resume");
  await app.waitFor("2 / 6");
  expect(app.shows("id:review-resume")).toBe(false);
});

test("Android library swipes between adjacent tabs without changing tabs on short or vertical drags",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:844});
  await app.press("id:tab-library");await app.waitFor("id:documents");
  await app.drag("id:documents",{x:-12,y:-94});expect(app.shows("id:documents")).toBe(true);
  await app.drag("id:documents",{x:-25,y:3});expect(app.shows("id:documents")).toBe(true);
  await app.drag("id:documents",{x:97,y:4});expect(app.shows("id:documents")).toBe(true);
  await app.drag("id:documents",{x:-106,y:5});await app.waitFor("id:record-history");
  await app.drag("id:record-history",{x:-112,y:2});await app.waitFor("id:manage-duplicates");
  await app.drag("id:library-pages",{x:-112,y:2});expect(app.shows("id:manage-duplicates")).toBe(true);
  await app.drag("id:library-pages",{x:112,y:2});await app.waitFor("id:record-history");
  await app.drag("id:library-pages",{x:112,y:2});await app.waitFor("id:documents");
  await app.press("id:library-records");await app.waitFor("id:record-history");
  await app.press("id:library-manage");await app.waitFor("id:manage-duplicates");
});

test("Android context reading leaves the shuffle and card intact after a chapter jump",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  const data=new TextEncoder().encode("# S1\nFirst line\n# S2\nSecond line\n# S3\nThird line");
  app.onPick(()=>[{name:"Sections.md",data}]);
  await app.press("id:import");await app.press("id:import-file");await app.waitFor("id:confirm");
  await app.press("id:confirm");await app.waitFor("id:detail");await app.press("id:detail");
  await app.waitFor("id:section-title");
  expect(app.shows("id:section-context")).toBe(false);
  await app.press("id:reading-source");await app.waitFor("id:note-facts");
  await app.press("id:note-facts");await app.waitFor("id:source-facts");
  await app.press("id:dismiss-note-panel");await app.waitUntil(()=>!app.shows("id:note-panel"));
  await app.press("id:reading-source");await app.waitUntil(()=>!app.shows("id:note-facts"));
  const single=app.layout("id:section-body")!,heading=app.layout("id:section-title")!;
  await app.waitFor("id:continuous");await app.press("id:continuous");await app.waitFor("id:book-list");
  const back=app.layout("id:book-back")!;
  expect(back.y+back.height<=708).toBe(true);
  await app.waitFor("id:book-title-1");
  const title=app.layout("id:book-title-1")!,body=app.layout("id:book-body-1")!;
  expect(Math.abs(heading.x-title.x)+Math.abs(heading.y-title.y)+Math.abs(heading.width-title.width)<2).toBe(true);
  expect(Math.abs(single.x-body.x)+Math.abs(single.y-body.y)+Math.abs(single.width-body.width)<2).toBe(true);
  expect(Math.abs(title.x-body.x)<1).toBe(true);
  expect(app.shows("id:book-origin")&&app.shows("id:book-focus-1")).toBe(true);
  expect(app.shows("id:book-focus-2")||app.shows("id:pin-toc")).toBe(false);
  expect(app.layout("id:book-title-2")!.y>body.y+body.height+32).toBe(true);
  await app.press("id:book-number");await app.press("id:jump-key-2");await app.press("id:book-jump");
  await app.waitUntil(()=>!app.shows("id:jump-key-2"));await app.waitFor("id:book-focus-2");
  expect(app.shows("id:book-focus-1")).toBe(false);
  await app.press("id:book-return");await app.waitFor("id:book-focus-1");
  await app.press("id:book-back");
  await app.waitFor("id:detail-scroll");
  expect(app.shows("id:prev-chapter")||app.shows("id:next-chapter")).toBe(false);
  await app.drag("id:detail-scroll",{x:-118,y:2});await app.waitFor("id:book-focus-1");
  await app.drag("id:book-list",{x:-118,y:2});await app.waitFor("id:source-section-1");
  expect(app.shows("id:book-focus-1")).toBe(false);
  expect(app.shows("id:source-search")).toBe(true);
  await app.drag("id:book-list",{x:118,y:2});await app.waitFor("id:book-focus-1");
  expect(app.shows("id:source-section-1")).toBe(false);
  await app.drag("id:book-list",{x:118,y:2});await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.waitFor("S1");
  expect(app.shows("id:full")&&!app.shows("id:book-list")).toBe(true);
  await app.back();await app.waitFor("id:card-more");
  expect(app.texts()).toContain("S1");
  await app.drag("id:swipe-heading",{x:-118,y:0});await app.waitFor("S2");
  expect(app.shows("id:card-swipe")&&!app.shows("id:book-list")).toBe(true);
  await app.press("id:detail");await app.waitFor("id:detail-scroll");await app.wait(250);
  expect(app.shows("id:book-list")).toBe(false);
  await app.press("id:continuous");await app.waitFor("id:book-focus-2");await app.back();
  await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.drag("id:detail-scroll",{x:118,y:0});await app.waitFor("S2");await app.wait(250);
  expect(app.shows("id:full")&&!app.shows("id:book-list")).toBe(true);
  await app.press("id:continuous");await app.waitFor("id:book-focus-2");
  await app.press("id:book-title-3");await app.waitUntil(()=>!app.shows("id:book-list"));
  await app.waitFor("S3");expect(app.shows("id:section-title")).toBe(true);
});

test("Android snooze persists across restart and can be restored from the range sheet",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.waitFor("1 / 6");
  await app.press("id:card-more");await app.press("id:order-tools");await app.press("id:snooze");
  await app.press("id:delay-week");await app.waitFor("1 / 5");
  const key="feedlearn.snooze.v1:mobile";
  await app.waitUntil(()=>!!app.storage()[key]);
  const saved=app.storage()[key]!;
  expect(JSON.parse(saved)[0][1]>Date.now()+6*86400000).toBe(true);
  const next=await open("./App.tsx",{platform:"android",width:360,height:800,storage:{[key]:saved}});
  await next.waitFor("1 / 5");
  await next.press("id:more-filters");await next.press("id:restore-delay");
  await next.waitUntil(()=>next.storage()[key]==="[]");
  await next.press("id:card-more");await next.waitFor("2 / 6");
});

async function readSelectionFromShelf(app:Awaited<ReturnType<typeof open>>){
  expect(app.shows("id:follow")||app.shows("id:follow-document")).toBe(false);
  await app.back();await app.press("id:more-filters");await app.press("id:choose-scope");
  await app.waitFor("id:book-0");await app.press("id:book-0");await app.press("id:start-reading");await app.press("id:books-read");
}

test("Android follows a document and returns to the previous feed position",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.waitFor("1 / 6");await app.press("id:card-more");
  await readSelectionFromShelf(app);
  await app.waitFor("id:more-filters");await app.press("id:more-filters");
  await app.press("id:exit-selection");await app.waitFor("1 / 6");
});

test("Android path tools reopen local draft and clear after save", async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.press("id:detail");await app.press("id:add-memo");await app.type("id:memo-input","Draft survives");
  const key="feedlearn.memo-drafts.v1:mobile";
  await app.waitUntil(()=>!!app.storage()[key]?.includes("Draft survives"));
  const next=await open("./App.tsx",{platform:"android",width:360,height:800,storage:{[key]:app.storage()[key]!}});
  await next.press("id:detail");await next.press("id:add-memo");await next.waitFor("id:memo-input");
  expect(next.value("id:memo-input")).toBe("Draft survives");
  await next.press("id:memo-save");await next.waitUntil(()=>!next.storage()[key]);
});

test("Android path tools use context and clips without changing the original card",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.waitFor("1 / 6");await app.press("id:card-more");await app.press("id:order-tools");await app.press("id:context");await app.waitFor("id:nearby");
  await app.back();await app.waitFor("1 / 6");
  await app.press("id:import");await app.press("id:import-text");await app.type("id:clip-text","Small note");
  await app.press("id:save-clip");await app.waitFor("2 / 7");expect(app.texts().map(v=>v.replace(/\n/g,""))).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("id:tab-library");await app.press("id:bookshelf");await app.press("id:shelf-filter");
  await app.press("id:clip-list");await app.press("id:filter-results");await app.waitFor("id:clip-export");
  await app.press("id:group-read");await app.waitFor("Small note");
});

test("Android answer covers keep the normal review controls and save no grades before reveal",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.press("id:card-more");await app.press("id:favorite");await app.press("id:detail");
  await app.press("id:add-memo");await app.type("id:memo-input","季节是{{春天}}，下一季是{{夏天}}");
  await app.press("id:memo-save");await app.waitFor("季节是春天，下一季是夏天");
  await app.back();await app.back();await app.press("id:tab-review");
  await app.press("id:review-range");await app.press("id:scope-covers");
  await app.waitFor("id:answer-line-0");await app.waitFor("遮挡回顾");
  await app.press("id:review-range");await app.press("id:scope-favorites");
  await app.waitFor("id:answer-line-0");
  expect(app.texts().some(t=>t.includes("春天")||t.includes("夏天"))).toBe(false);
  expect(app.shows("id:rate-1")).toBe(false);
  await app.press("id:answer-blank-0",{position:{x:22,y:12}});
  await app.waitUntil(()=>app.texts().some(t=>t.includes("春天")));
  expect(app.texts().some(t=>t.includes("夏天"))).toBe(false);
  expect(app.shows("id:rate-1")).toBe(false);
  await app.press("id:reveal");await app.waitFor("季节是春天，下一季是夏天");
  await app.waitFor("本轮已完成 0 / 1");await app.press("id:rate-1");await app.waitFor("本轮已完成 1 / 1");
});

test("Android context reading jumps between a superscript and the end of a long section",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  const text="# 示例\n\n这里有一个注释[^long]。\n\n> [!NOTE]\n> 请注意 **格式**。\n\n"+
    "一段用来隔开正文与脚注的文字。\n\n".repeat(22)+"[^long]: 脚注内容很长，在窄屏上应该能换行，第二行应从正文开始。";
  app.onPick(()=>[{name:"Footnotes.md",data:new TextEncoder().encode(text)}]);
  await app.press("id:import");await app.press("id:import-file");await app.waitFor("id:confirm");await app.press("id:confirm");
  await app.waitFor("id:footnote-long");await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.waitFor("id:alert-icon-Note");
  const ref="id:section-body >> id:footnote-long",back="id:section-body >> id:footnote-back-1";
  expect(app.layout(back)!.y>720).toBe(true);
  await app.press(ref);await app.wait(220);
  expect(app.layout(back)!.y<710&&app.layout(back)!.y>0).toBe(true);
  expect(app.layout(back)!.x+app.layout(back)!.width<=360).toBe(true);
  await app.press(back);await app.wait(220);
  expect(app.layout(ref)!.y>0&&app.layout(ref)!.y<710).toBe(true);
  expect(app.shows("id:dismiss-note-panel")).toBe(false);
});

test("Android context reading previews a wiki link and a footnote without leaving the original card",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:390,height:812});
  const data=new TextEncoder().encode("---\nversion: 3.12\n---\n# 起点\n先看 [[示例#终点|下一节]] 和说明[^1]。\n# 终点\n读完后返回。\n\n[^1]: 跨章节注释");
  await app.waitFor("id:import");app.onPick(()=>[{name:"示例.md",data}]);
  await app.press("id:import");await app.press("id:import-file");await app.waitFor("id:confirm");await app.press("id:confirm");
  const link="id:note-link-示例#终点";
  await app.waitFor(link);await app.longPress(link);await app.waitFor("id:linked-note-0");
  await app.press("id:dismiss-note-panel");await app.waitFor(link);
  await app.press("id:footnote-1");await app.waitFor("跨章节注释");await app.press("id:dismiss-note-panel");
  await app.press(link);await app.waitFor("读完后返回。");await app.press("id:back");await app.waitFor(link);
  await app.press("id:source");await app.waitFor("3.12");
});

test("Android related reading opens imported links and returns to the first document",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780,storage:{"feedlearn.appearance.v1":JSON.stringify({recall:1})}});
  async function add(name:string,text:string){
    app.onPick(()=>[{name,data:new TextEncoder().encode(text)}]);
    await app.press("id:import");await app.press("id:import-file");await app.waitFor("id:confirm");
    await app.press("id:confirm");await app.waitFor("id:detail");
  }
  await add("Network.md","# 握手\n建立连接。");
  await add("Topic.md","# 另一个主题\n[正文](Network.md)");
  await app.waitFor("另一个主题");await app.press("id:detail");await app.waitFor("id:related-toggle");
  expect(app.shows("id:related-0")).toBe(false);
  const trigger=app.layout("id:related-toggle")!,container=app.layout("id:related-notes")!;
  expect(Math.abs(trigger.x+trigger.width-container.x-container.width)<2).toBe(true);
  await app.press("id:related-toggle");await app.waitFor("id:related-0");
  expect(app.shows("id:related-list")).toBe(true);
  expect(app.layout("id:related-toggle")!.y).toBe(trigger.y);
  // The Android popover covers the trigger. Back should dismiss only the popover.
  await app.back();
  await app.waitUntil(()=>!app.shows("id:related-0"));
  expect(app.shows("id:full")&&app.shows("另一个主题")).toBe(true);
  expect(app.layout("id:related-toggle")!.y).toBe(trigger.y);
  await app.press("id:related-toggle");await app.waitFor("id:related-0");
  await app.press("id:related-0");await app.waitFor("id:full");
  expect(app.shows("id:reading-source")).toBe(true);
  expect(app.texts()).toContain("Network.md");expect(app.texts()).toContain("握手");
  await app.back();await app.waitFor("id:full");
  expect(app.shows("id:reading-source")).toBe(true);
  expect(app.texts()).toContain("Topic.md");expect(app.texts()).toContain("另一个主题");
  await app.back();await app.press("id:card-more");await app.press("id:favorite");
  await app.press("id:tab-review");await app.press("id:review-range");await app.press("id:scope-favorites");
  await app.press("id:reveal");await app.press("id:detail");await app.press("id:related-toggle");await app.press("id:related-0");
  await app.back();await app.waitFor("id:full");await app.back();await app.waitFor("id:rate-1");
  await app.waitFor("本轮已完成 0 / 1");
});

test("temporary reading never changes shuffle preference or the main round",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.waitFor("id:card-more");await app.press("id:card-more");
  await app.press("id:shuffle");await app.waitUntil(()=>!!app.storage()["feedlearn.round.v2:mobile"]);
  const round=app.storage()["feedlearn.round.v2:mobile"];
  await readSelectionFromShelf(app);
  await app.press("id:more-filters");await app.waitFor("id:exit-selection");
  expect(app.storage()["feedlearn.android.shuffle.v1"]).toBe("1");
  expect(app.storage()["feedlearn.round.v2:mobile"]).toBe(round);
  await app.waitUntil(()=>!!app.storage()["feedlearn.round.v2:mobile:return"]);
  await app.press("id:exit-selection");await app.waitUntil(()=>!app.storage()["feedlearn.round.v2:mobile:return"]);await app.press("id:card-more");await app.waitFor("id:shuffle-on");
});
test("reopening after temporary reading restores the parked card in the original shuffled order",async()=>{
  const round="feedlearn.round.v2:mobile";
  const app=await open("./App.tsx",{platform:"android",width:360,height:800,storage:{
    "feedlearn.android.shuffle.v1":"1",
    [round]:JSON.stringify({mode:"notes",ordered:false,id:1,ids:[1,3,5,2,6,4],prior:[]}),
  }});
  await app.waitFor("本地笔记");await app.waitFor("1 / 6");
  await app.drag("id:swipe-heading",{x:-112,y:0});await app.waitFor("2 / 6");
  await app.press("id:card-more");await readSelectionFromShelf(app);
  await app.waitUntil(()=>app.storage()[round+":return"]==="3");
  const reopened=await open("./App.tsx",{platform:"android",width:360,height:800,storage:{
    "feedlearn.android.shuffle.v1":app.storage()["feedlearn.android.shuffle.v1"]!,
    [round]:app.storage()[round]!,[round+":return"]:app.storage()[round+":return"]!,
  }});
  await reopened.waitFor("本地笔记");await reopened.waitFor("2 / 6");
  expect(reopened.texts().map(v=>v.replace(/\n/g,""))).toContain("用代码验证一个猜想");
  await reopened.drag("id:swipe-heading",{x:112,y:0});await reopened.waitFor("1 / 6");
  expect(reopened.texts().map(v=>v.replace(/\n/g,""))).toContain("费曼学习法，用自己的话讲清楚");
});

test("ordinary review opens immediately without requiring a rating",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:800});
  await app.waitFor("id:tab-review");await app.press("id:tab-review");
  await app.waitFor("id:rate-0");expect(app.shows("id:reveal")).toBe(false);
  await app.press("id:skip-review");await app.waitFor("本轮已完成 0 / 6");
  await app.press("id:detail");await app.waitFor("id:full");await app.back();
  await app.press("id:review-range");expect(app.shows("id:scope-covers")).toBe(false);
  await app.back();await app.press("id:tab-read");await app.waitFor("id:card-more");
});

test("Android remembers shuffle exclusions across launches and keeps the source in order",async()=>{
  const key="feedlearn.reference-only.v1:mobile";
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("1 / 6");await app.press("id:card-more");await app.press("id:order-tools");
  await app.waitFor("不参与随机阅读");
  for(const action of ["reference-only","hidden"]){
    const box=app.layout("id:"+action)!;
    expect(box.height>=48&&!box.clipped&&box.y+box.height<=780).toBe(true);
  }
  await app.press("id:reference-only");await app.waitUntil(()=>!!app.storage()[key]);
  const next=await open("./App.tsx",{platform:"android",width:360,height:780,storage:{
    [key]:app.storage()[key]!,"feedlearn.android.shuffle.v1":"1"}});
  await next.waitUntil(()=>next.texts().some(s=>s.endsWith(" / 5")));
  await next.press("id:card-more");await next.press("id:shuffle");
  await next.waitUntil(()=>next.texts().some(s=>s.endsWith(" / 6")));
});

test("Android secondary reading actions and history filters stay inside their sheets",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:760});
  await app.waitFor("id:card-more");await app.press("id:card-more");
  await app.waitFor("id:order-tools");expect(app.shows("id:context")).toBe(false);
  await app.press("id:order-tools");await app.waitFor("id:context");
  expect(app.shows("id:favorite")).toBe(false);await app.back();await app.waitFor("id:favorite");
  await app.press("id:order-tools");await app.press("id:context");
  await app.waitFor("id:nearby");await app.press("id:detail");await app.waitFor("id:full");
  await app.back();await app.waitFor("id:card-more");
  await app.press("id:search");await app.press("id:search-range");await app.press("id:scope-search-history");
  await app.waitFor("1 张匹配的卡片");
  await app.back();await app.waitFor("id:tab-library");await app.press("id:tab-library");
  await app.press("id:library-records");await app.press("id:record-history");
  await app.press("id:shelf-insights");await app.waitFor("id:insight-item-0");
  expect(app.shows("id:insight-close")).toBe(false);
  expect(app.shows("id:insight-weak")).toBe(false);
  await app.press("id:insight-item-0");await app.waitFor("id:full");
  await app.back();await app.waitFor("id:insight-item-0");
  await app.press("id:paths-close");await app.waitFor("id:record-history");
});

test("fresh sample reading keeps the whole table scrollable after copying the code example",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:760});
  await app.waitFor("1 / 6");
  for(const n of [2,3]){
    await app.drag("id:swipe-heading",{x:-116,y:0});await app.waitFor(n+" / 6");
  }
  await app.press("id:detail");await app.waitFor("id:code-copy");await app.press("id:code-copy");
  await app.waitFor("已复制");
  expect(app.clipboardItem()?.text.trim()).toBe('mine = ["山海经"]\nshared = mine\nshared.append("水经注")\nprint(mine, mine is shared)');
  await app.back();await app.waitFor("3 / 6");
  await app.drag("id:swipe-heading",{x:-116,y:0});await app.waitFor("4 / 6");
  await app.press("id:detail");await app.waitFor("id:horizontal-block-1");
  await app.drag("id:horizontal-block-1",{x:-84,y:0});
  expect(app.layout("id:horizontal-content-1")!.x<app.layout("id:horizontal-block-1")!.x).toBe(true);
  await app.back();await app.waitFor("4 / 6");
});

test("rating undo restores the same card, queue and prediction",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.press("id:tab-review");await app.waitFor("id:rate-2");
  await app.waitFor("本轮已完成 0 / 6");
  const before=app.texts().filter(s=>s.length>8);
  await app.press("id:rate-2");await app.waitFor("id:undo-rating");
  await app.press("id:undo-rating");await app.waitFor("id:rate-0");
  expect(app.shows("id:undo-rating")).toBe(false);
  await app.waitFor("本轮已完成 0 / 6");
  expect(before.every(s=>app.texts().includes(s))).toBe(true);
  await app.waitFor("3 天后");await app.press("id:rate-1");
  await app.waitFor("id:undo-rating");await app.press("id:undo-rating");
  await app.waitFor("明天");
});

test("returning to an unfinished wide block preserves its horizontal position",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  const code="const line = '"+"read slowly ".repeat(16)+"';\n\nconsole.log(line);";
  const data=new TextEncoder().encode("# Code\n\n~~~js\n"+code+"\n~~~\n\n# Next\nEnd");
  app.onPick(()=>[{name:"offset.md",data}]);
  await app.waitFor("id:import");await app.press("id:import");await app.press("id:import-file");
  await app.waitFor("id:confirm");await app.press("id:confirm");await app.waitFor("Code");
  const block="id:horizontal-block-0",content="id:horizontal-content-0";
  const offset=()=>app.layout(block)!.x-app.layout(content)!.x;
  await app.drag(block,{x:-125,y:0});
  const saved=offset();
  expect(saved>0&&saved+app.layout(block)!.width<app.layout(content)!.width).toBe(true);
  await app.drag("id:swipe-heading",{x:-105,y:0});await app.waitFor("Next");
  await app.drag("id:swipe-heading",{x:105,y:0});await app.waitFor("Code");
  expect(Math.abs(offset()-saved)<2).toBe(true);
  await app.press("id:detail");await app.waitFor("id:code-wrap");
  const height=app.layout("id:code-viewport")!.height;
  await app.press("id:code-wrap");await app.waitFor("id:code-continuation");
  expect(app.layout("id:code-viewport")!.height>height).toBe(true);
  expect(app.texts().some(t=>/^1\n\n+2\n3$/.test(t))).toBe(true);
  await app.press("id:code-copy");await app.waitFor("已复制");
  expect(app.clipboardItem()?.text).toBe(code);
  await app.press("id:code-wrap");await app.waitFor("id:code-extent");
  expect(app.shows("id:code-continuation")).toBe(false);
});

test("Android archive manager folds many sources and filters interrupted searches",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  for(let i=1;i<=3;i++){
    const keep="# Keep "+i+"\nFirst section";
    let body=keep+"\n# Old "+i+"\nSaved text "+i;
    app.onPick(()=>[{name:"source-"+i+".md",data:new TextEncoder().encode(body)}]);
    await app.waitFor("id:import");await app.press("id:import");await app.press("id:import-file");
    await app.waitFor("id:confirm");await app.press("id:confirm");await app.waitFor("Keep "+i);
    body=keep;
    await app.press("id:import");await app.press("id:import-file");
    await app.waitFor("id:advanced");await app.press("id:advanced");
    await app.waitFor("id:save");await app.press("id:save");await app.waitFor("id:tab-library");
  }
  await app.press("id:tab-library");await app.press("id:library-manage");await app.press("id:library-archive");
  await app.waitFor("3 张归档卡片");
  expect(app.shows("id:archive-source-0")).toBe(false);
  await app.press("id:archive-source-picker");await app.waitFor("id:archive-source-search");
  await app.type("id:archive-source-search","source-2");
  await app.press("id:archive-source-0");
  await app.waitFor("1 张归档卡片");expect(app.texts()).toContain("Old 2");
  await app.press("id:archive-source-all");
  await app.type("id:archive-query","text 3");await app.clear("id:archive-query");
  await app.wait(280);
  expect(app.texts()).toContain("3 张归档卡片");
  await app.type("id:archive-query","text 1");
  await app.waitFor("1 张归档卡片");expect(app.texts()).toContain("Old 1");
},60000);
