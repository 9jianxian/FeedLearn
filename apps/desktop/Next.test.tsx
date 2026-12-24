import {expect,open,test} from "nsh/test";
import {cleanPath,renameTree} from "./features/notes/Folders";
import {mask,markdown,neighbors,reference} from "./features/study/Practice";
import {pieces} from "./features/search/Matches";

test("nested shelves preserve assignments and prevent collisions",async()=>{
  const old={paths:["A","A/B","AB","D"],items:[["note","A/B"],["other","AB"]] as [string,string][]};
  expect(cleanPath(" / C // E ")).toBe("C/E");
  expect(renameTree(old,"A","D")).toBe(null);
  expect(renameTree(old,"A","A/B/new")).toBe(null);
  expect(renameTree(old,"A","C")?.items).toEqual([["note","C/B"],["other","AB"]]);
});
test("cloze and references work both ways without resolving reused ids",async()=>{
  const a={name:"notes",id:1,title:"title",sample:false,rss:false,summary:"",trail:"",mastered:false,later:false,dismissed:false,lastRead:null,favorite:false};
  const b={...a,id:2,title:"target"};
  const cards=new Map([[1,a],[2,b]]);
  const m={card:1,id:1,quote:"![sample](remote)",memo:"{{key}} "+reference(b),start:0,anchor:""};
  expect(mask(m.memo).includes("key")).toBe(false);
  expect(neighbors(1,[m],cards)).toEqual([b]);
  expect(neighbors(2,[m],cards)).toEqual([a]);
  cards.set(2,{...b,title:"changed"});
  expect(neighbors(1,[m],cards)).toEqual([]);
  expect(markdown([m],cards).includes(m.quote)).toBe(false);
  expect(pieces("Red, blue, red","red blue",true).filter(x=>x.hit).map(x=>x.value)).toEqual(["Red","blue","red"]);
});
test("reader can browse chapters and view dated activity",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  await app.press("id:detail");
  await app.press("id:chapters");
  await app.waitFor("id:toc-1");
  await app.press("id:toc-1");
  await app.waitFor("id:detail-scroll");
  await app.press("id:close");
  await app.press("id:library");
  await app.press("id:bookshelf");
  await app.press("id:shelf-insights");
  await app.waitFor("id:insight-item-0");
  await app.press("id:insight-texts");
  await app.waitFor("id:insight-close");
});
test("recall practice hides the answer and returns after grading",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  await app.press("id:detail");
  await app.press("id:add-memo");
  await app.type("id:memo-input","我的答案是{{春天}}");
  await app.press("id:memo-save");
  await app.press("id:all-memos");
  await app.press("id:marks-practice");
  await app.waitFor("id:practice-show");
  expect(app.texts().some(x=>x.includes("春天"))).toBe(false);
  await app.press("id:practice-show");
  await app.waitFor("我的答案是春天");
  await app.press("id:practice-rate-1");
  await app.waitFor("本轮练习完成");
});

test("dual controls remember only opened multiword searches and clear history",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:820});
  await app.press("id:search");
  await app.wait(350);
  await app.press("id:search-words");
  await app.type("id:query","猜想 代码");
  await app.waitFor("用代码验证一个猜想");
  await app.press("用代码验证一个猜想");
  await app.wait(350);
  await app.press("id:search");
  await app.waitFor("id:recent-0");
  await app.press("id:forget-search");
  await app.waitUntil(()=>!app.shows("id:recent-0"));
});

test("custom image cache limits are validated and shared with storage management",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1200,height:880});
  await app.press("id:settings");
  await app.waitFor("id:settings-images");
  await app.press("id:settings-images");
  await app.waitFor("缓存上限 · 256 MiB");
  expect(app.shows("id:cache-limit")).toBe(false);
  expect(app.shows("id:clear-images")).toBe(false);
  await app.press("id:manage-cache");
  await app.press("id:edit-cache");
  for(const value of ["-1","1.5","2147483648","1e3"]){
    await app.type("id:cache-limit",value);
    await app.waitFor("id:cache-invalid");
    await app.press("id:save-cache-limit");
    expect(app.shows("缓存上限 · 256 MiB")).toBe(true);
    await app.clear("id:cache-limit");
  }
  await app.type("id:cache-limit","137");
  await app.press("id:save-cache-limit");
  await app.waitFor("缓存上限 · 137 MiB");
  await app.press("id:settings-data");
  expect(app.shows("id:clear-images")).toBe(false);
  await app.press("id:settings-space");
  await app.waitFor("id:care-files");
  await app.waitFor("缓存上限 · 137 MiB");
  await app.press("id:edit-cache");
  await app.type("id:cache-limit","0");
  await app.press("id:save-cache-limit");
  await app.waitFor("缓存上限 · 不限制");
  await app.press("id:refresh-storage");
  await app.press("id:clear-images");
  expect(app.shows("id:cache-confirm")).toBe(false);
  expect(app.shows("id:empty-trash")).toBe(false);
  await app.press("id:settings-images");
  await app.waitFor("缓存上限 · 不限制");
  await app.press("id:manage-cache");
  await app.press("id:edit-cache");
  await app.press("id:cache-64");
  await app.waitFor("缓存上限 · 64 MiB");
});

test("dual controls save backup policy and guard remote cleanup behind confirmation",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1200,height:880});
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-data");
  await app.waitFor("id:care-plan");
  await app.press("id:care-plan");
  await app.press("id:interval-12");
  await app.press("id:keep-7");
  await app.press("id:vault");
  await app.waitUntil(()=>Object.entries(app.storage()).some(([key,value])=>key.startsWith("feedlearn.maintenance")&&value.includes('"vault":true')&&value.includes('"keep":7')&&value.includes('"hours":12')));
  await app.press("id:settings-space");
  await app.waitFor("回收站为空");
  await app.press("id:settings-data");
  await app.press("id:webdav");
  await app.type("id:dav-address","https://example.invalid/dav/");
  await app.type("id:dav-user","test");
  await app.type("id:dav-password","example");
  expect(app.shows("id:dav-clean")).toBe(false);
  await app.press("id:dav-advanced");
  await app.press("id:dav-clean");
  await app.waitFor("清理远端未引用的数据块？");
  await app.press("id:dav-cancel");
  await app.waitFor("id:dav-address");
  expect(app.shows("id:dav-confirm")).toBe(false);
});
