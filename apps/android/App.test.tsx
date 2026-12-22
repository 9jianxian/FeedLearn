import { expect,open,test } from "nsh/test";
import { createPosition } from "../shared/position";
import { decodeShelf } from "../shared/library";

test("Android import preview, reading, marks, source and chapters",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:780});
  await app.waitFor("id:import");
  const data=new TextEncoder().encode("# 移动阅读\n## 第一节\n这是第一段。\n## 第二节\n这是第二段。");
  app.onPick(()=>[{name:"便携.md",data}]);
  await app.press("id:import");
  await app.waitFor("id:confirm");
  expect(app.texts()).toContain("1.  第一节");
  await app.press("id:cancel");
  await app.press("id:tab-library");
  expect(app.texts()).not.toContain("便携.md");
  await app.press("id:import");
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("第一节");
  await app.press("id:next");
  await app.waitFor("第二节");
  await app.press("id:favorite");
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
  await app.press("id:filter-favorite");
  await app.waitFor("第二节");
  await app.press("id:favorite");
  await app.waitFor("这里还没有卡片");
  await app.press("id:filter-later");
  await app.waitFor("第二节");
});

test("Android narrow screen, library, review and settings",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:320,height:640,colorScheme:"dark"});
  await app.waitFor("id:tab-library");
  expect(app.layout("id:next")!.x+app.layout("id:next")!.width<=320).toBe(true);
  await app.press("id:tab-library");
  await app.press("id:doc-0");
  await app.press("id:chapter-1");
  await app.waitFor("id:sequence");
  await app.press("id:tab-review");
  await app.waitFor("id:reveal");
  expect(app.shows("id:rate-2")).toBe(false);
  await app.press("id:reveal");
  await app.press("id:rate-2");
  await app.waitFor("本轮已完成 1 / 6");
  await app.press("id:tab-settings");
  await app.press("id:font-21");
  await app.back();
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("Aa 21");
});

test("Android rejects malformed UTF-8 without changing the current note",async()=>{
  const app=await open("./App.tsx",{platform:"android",width:360,height:720});
  app.onPick(()=>[{name:"bad.md",data:new Uint8Array([255,254,245])}]);
  await app.press("id:import");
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
  await app.waitFor("id:confirm");
  await app.press("id:confirm");
  await app.waitFor("First");
  source="# First\n第一段";
  await app.press("id:import");
  await app.waitFor("同名更新涉及归档或匹配冲突，已保留旧卡。请改名后另行导入。");
  expect(app.shows("id:confirm")).toBe(false);
  await app.back();
  await app.press("id:next");
  await app.press("id:detail");
  await app.waitFor("保留第二段");
});
