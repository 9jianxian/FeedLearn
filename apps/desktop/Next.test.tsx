import {expect,open,test} from "nsh/test";
import {cleanPath,renameTree} from "./features/notes/Folders";
import {related,keywords} from "./features/reader/suggestions";
import {mask,markdown,neighbors,reference,questions,coverPrefix,displayMemo} from "./features/study/Practice";
import {pieces} from "./features/search/Matches";

test("Windows search jumps through literal matches and returns to the result and original card",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1200,height:820});
  const data=new TextEncoder().encode("# StartHere\nOriginal\n# FoundHere\n"+("行文。".repeat(500))+" --path=a+b 中间 --path=a+b 结束");
  app.onPick(()=>[{name:"lookup.md",data}]);
  await app.press("id:import-menu");
  await app.press("id:import");
  await app.waitFor("确认导入");
  await app.press("确认导入");
  await app.waitFor("StartHere");
  await app.wait(350);
  await app.press("id:search");
  await app.waitFor("id:query");
  await app.type("id:query","--path=a+b");
  await app.waitFor("FoundHere");
  await app.press("FoundHere");
  await app.waitFor("id:match-next");
  await app.wait(500);
  expect(app.texts().some(v=>/^[1-9]\d?%$|^100%$/.test(v))).toBe(true);
  await app.waitFor("id:open-note");
  await app.waitFor("id:results-pane");
  await app.press("id:match-next");
  await app.waitFor("2 / 2");
  await app.press("id:match-prev");
  await app.waitFor("1 / 2");
  await app.press("id:return-search");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("--path=a+b");
  await app.waitFor("FoundHere");
  await app.press("id:close");
  await app.waitFor("StartHere");
});

test("favorite filters apply to reading and searching the same cards",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1140,height:820});
  await app.press("id:favorite");await app.press("id:detail");await app.press("id:add-memo");
  await app.type("id:memo-input","Recall later");await app.press("id:memo-save");await app.waitFor("Recall later");
  await app.keyboard.press("escape");await app.keyboard.press("escape");await app.waitFor("id:reading-card");
  await app.press("id:next");await app.press("id:favorite");await app.press("id:nav-favorite");
  await app.press("id:collection-filter");await app.waitFor("id:collection-query");
  await app.type("id:collection-query","no-such-source");await app.waitFor("没有匹配的资料");
  await app.press("id:collection-close");
  await app.press("id:collection-sort");await app.waitFor("按收藏时间");
  await app.press("id:collection-notes");await app.waitFor("1 / 1");
  await app.waitFor("费曼学习法，用自己的话讲清楚");
  await app.press("id:collection-search");await app.waitFor("1 张匹配的卡片");
  await app.type("id:query","Recall");await app.waitFor("1 张匹配的卡片");
  await app.waitFor("批注");await app.press("费曼学习法，用自己的话讲清楚");
  await app.waitFor("id:matched-note");await app.press("id:matched-note");await app.waitFor("Recall later");
  expect(app.shows("标题或来源命中")).toBe(false);
  await app.press("id:drawer-close");await app.press("id:return-search");await app.waitFor("id:query");
  await app.press("id:close");await app.waitFor("1 / 1");
  await app.press("id:collection-notes");await app.waitFor("1 / 2");
});

test("manual removal is reversible from an empty collection",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  await app.press("id:favorite");
  await app.press("id:nav-favorite");
  await app.waitFor("id:remove-current");
  await app.press("id:remove-current");
  await app.waitFor("id:undo-flag");
  await app.press("id:undo-flag");
  await app.waitFor("id:remove-current");
  expect(app.shows("id:undo-flag")).toBe(false);
});

test("browsing waits for dwell and clearing it leaves full text history intact",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.waitFor("id:detail");
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.press("id:close");
  await app.press("id:next");
  await app.waitFor("给未来的自己留一点上下文");
  await app.wait(3150);
  await app.press("id:nav-history");
  await app.waitFor("id:history-visits");
  await app.press("id:history-visits");
  await app.waitFor("给未来的自己留一点上下文");
  await app.press("id:clear-visits");
  await app.waitFor("id:empty-return");
  await app.press("id:history-read");
  await app.waitFor("费曼学习法，用自己的话讲清楚");
});
test("reading position is opt in and the shelf can reopen a shared card",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  await app.press("id:library");
  await app.press("id:bookshelf");
  expect(app.shows("id:resume-shared")).toBe(false);
  await app.press("id:shelf-filter");
  await app.press("id:share-position");
  await app.waitFor("已共享阅读位置");
  await app.press("id:close");
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.press("id:close");
  await app.press("id:next");
  await app.press("id:library");
  await app.press("id:bookshelf");
  await app.waitFor("id:resume-shared");
  await app.press("id:resume-shared");
  await app.waitFor("id:detail-scroll");
  await app.waitFor("费曼学习法，用自己的话讲清楚");
  await app.press("id:close");await app.waitFor("id:resume-shared");
  await app.press("id:close");await app.waitFor("2 / 6");
});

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
  await app.type("id:toc-query","missing-xyz");
  await app.waitFor("id:toc-reset");
  await app.press("id:toc-reset");
  await app.waitFor("id:toc-1");
  await app.press("id:toc-1");
  await app.waitFor("id:detail-scroll");
  await app.press("id:close");
  await app.press("id:library");
  await app.press("id:bookshelf");
  await app.press("id:shelf-history");await app.press("id:shelf-insights");
  await app.waitFor("id:insight-item-0");
  expect(app.shows("id:insight-texts")).toBe(false);
  expect(app.shows("id:insight-close")).toBe(false);
  expect(app.shows("id:insight-weak")).toBe(false);
  await app.press("id:paths-close");
  await app.press("id:manage-duplicates");
  await app.press("id:insight-texts");
  await app.waitFor("id:insight-close");
});
test("answer covers preserve legacy cloze and use normal review for grading",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  await app.press("id:detail");
  await app.press("id:add-memo");
  await app.type("id:memo-input","我的答案是{{春天}}");
  await app.keyboard.press("ctrl+enter");
  await app.waitFor("我的答案是春天");
  await app.press("id:drawer-close");await app.press("id:close");
  await app.press("id:favorite");await app.press("id:nav-smart");
  await app.press("id:review-scope");await app.chooseMenuItem("收藏回顾");
  await app.waitFor("id:answer-line-0");
  expect(app.texts().some(x=>x.includes("春天"))).toBe(false);
  expect(app.shows("id:rate-1")).toBe(false);
  await app.press("id:recall-reveal");
  await app.waitFor("我的答案是春天");
  await app.press("id:rate-1");
  await app.waitFor("已评 1");await app.waitFor("id:review-resume");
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

test("answer covers group close ranges and never guess after a conflicting edit",()=>{
  const original="TCP 建立连接需要三次握手，释放连接需要四次挥手。";
  const item=(quote:string)=>({id:1,card:1,quote,anchor:coverPrefix+"plain",start:original.indexOf(quote),memo:""});
  const both=[item("四次挥手"),item("三次握手")];
  const prompt=questions(both,()=>original);
  expect(prompt.count).toBe(2);
  expect(prompt.rows.length).toBe(1);
  expect(prompt.rows[0].filter(p=>p.answer===undefined).map(p=>p.text).join("")).toBe("TCP 建立连接需要，释放连接需要。");
  expect(prompt.rows[0].map(p=>p.text).join("")).toBe(original);
  expect(questions(both,()=>"三次握手 三次握手").count).toBe(0);
  expect(questions(both,()=>"已更改").missing.has(1)).toBe(true);
  expect(questions([...both,item("连接需要四次")],()=>original).count).toBe(2);
  expect(displayMemo("{{A}} [[4|B]]")).toBe("A B");
});

test("answer covers from a selection appear in review without changing notes or text",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  const data=new TextEncoder().encode("# Selection\n"+"读书摘记".repeat(9));
  app.onPick(()=>[{name:"Selection.md",data}]);
  await app.press("id:import-menu");await app.press("id:import");await app.waitFor("确认导入");
  await app.press("id:save");await app.waitFor("Selection");await app.press("id:favorite");
  await app.press("id:detail");await app.waitFor("id:text-md-0");await app.drag("id:text-md-0",{x:-130});
  await app.waitFor("id:cover-answer");await app.press("id:cover-answer");
  await app.press("id:try-answer");await app.waitFor("id:answer-line-0");
  await app.press("id:try-reveal");await app.waitFor("id:answer-text-0");
  expect(app.shows("id:rate-0")).toBe(false);
  await app.press("id:drawer-close");
  await app.press("id:add-memo");await app.waitFor("id:uncover-1");await app.waitFor("回顾时遮挡  1");
  expect(app.shows("本卡批注  0")).toBe(false);
  expect(app.shows("id:edit-1")).toBe(false);
  await app.press("id:drawer-close");await app.press("id:close");await app.press("id:nav-smart");
  await app.press("id:review-scope");await app.chooseMenuItem("收藏回顾");
  await app.waitFor("id:answer-line-0");
  await app.press("id:review-scope");await app.chooseMenuItem("遮挡回顾");await app.waitFor("id:answer-line-0");
  await app.keyboard.press("1");await app.waitFor("已评 0");
  await app.press("id:recall-reveal");await app.waitFor("id:answer-text-0");await app.waitFor("id:rate-1");
  await app.press("id:detail");await app.press("id:add-memo");await app.press("id:uncover-1");
  expect(app.shows("id:uncover-1")).toBe(false);
});

test("answer covers reveal a single selection by tapping the blank",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1000,height:720});
  await app.press("id:favorite");await app.press("id:detail");await app.press("id:add-memo");
  await app.type("id:memo-input","{{Spring}} follows winter");
  await app.press("id:memo-save");await app.press("id:drawer-close");await app.press("id:close");
  await app.press("id:nav-smart");await app.press("id:review-scope");await app.chooseMenuItem("收藏回顾");
  await app.waitFor("id:answer-line-0");await app.press("  ▰ ▰ ▰  ",{position:{x:24,y:13}});
  await app.waitFor("Spring follows winter");await app.waitFor("id:rate-1");await app.waitFor("已评 0");
});

test("related reading prioritizes explicit and legacy references over ordinary text",()=>{
  const make=(id:number,title:string)=>({name:id+".md",id,title,sample:false,rss:false,summary:"",trail:"",mastered:false,later:false,dismissed:false,lastRead:null,favorite:false});
  const start=make(1,"TCP 握手过程"),link=make(2,"Network"),target=make(3,"TCP 连接"),old=make(4,"协议"),hidden={...make(5,"TCP 隐藏"),dismissed:true};
  const all=new Map([start,link,target,old,hidden].map(c=>[c.id,c]));
  const marks=[{card:1,id:1,quote:"",memo:reference(old),start:0,anchor:""}];
  const hits=related(start,"[network](2.md)",all,marks,()=>link,()=>({tags:[5],incoming:[],hits:[[1,3,5]]}));
  expect(hits.map(c=>c.id)).toEqual([4,2,3]);
  const chinese=[make(7,"缓存 · 读写"),make(8,"缓存 · 淘汰"),make(9,"示例"),make(10,"示例")];
  const titles=new Map(chinese.map(c=>[c.id,c]));
  const none=()=>({tags:[],incoming:[],hits:[]});
  expect(related(chinese[0],"",titles,[],()=>undefined,none).map(c=>c.id)).toEqual([8]);
  expect(related(chinese[2],"",titles,[],()=>undefined,none)).toEqual([]);
  expect(keywords("A","TCP TCP TCP").terms).toEqual(["tcp"]);
  expect(related(start,"",all,[],()=>undefined,()=>({tags:[],incoming:[],hits:[]}))).toEqual([]);
});

test("related reading finds a different note and returns to the exact chapter",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  async function add(name:string,text:string){
    app.onPick(()=>[{name,data:new TextEncoder().encode(text)}]);
    await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");
    await app.press("id:save");await app.waitFor("id:reading-card");
  }
  await add("Transport.md","# TCP 握手\n创建网络连接。");
  await add("Control.md","# TCP 关闭\n释放网络连接。");
  await app.waitFor("TCP 关闭");await app.press("id:detail");await app.waitFor("id:related-0");
  await app.press("id:related-0");await app.waitFor("id:detail-scroll");
  expect(app.shows("id:reading-source")).toBe(true);
  expect(app.texts()).toContain("Transport.md");expect(app.texts()).toContain("TCP 握手");
  await app.press("id:close");await app.waitFor("id:detail-scroll");
  expect(app.shows("id:reading-source")).toBe(true);
  expect(app.texts()).toContain("Control.md");expect(app.texts()).toContain("TCP 关闭");
});

test("removing a saved card reports folder membership and undo restores it",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1100,height:780});
  await app.press("id:library");await app.waitFor("id:shelf-view");
  await app.press("id:study-labels");await app.press("id:label-folder");
  await app.type("id:label-name","Books");await app.press("id:label-save");await app.waitFor("Books");
  await app.press("id:study-cards");await app.press("id:study-all");
  await app.press("id:batch-add");await app.chooseMenuItem("▸ Books");await app.press("id:study-close");
  await app.waitFor("已收藏");
  for(let n=0;n<2;n++){
    await app.press("id:favorite");await app.waitFor("已取消收藏，同时移出 1 个收藏夹");
    await app.press("id:undo-flag");await app.waitFor("已收藏");
  }
});

test("library reading flows group search hits on the page and keep the search after reading",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  for(const [name,text] of [["Protocol.md","# Open\npackettrace one\n# Close\npackettrace two"],["Signals.md","# Signal\npackettrace three"]]){
    app.onPick(()=>[{name,data:new TextEncoder().encode(text)}]);
    await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");
    await app.press("id:save");await app.waitFor("id:reading-card");
  }
  await app.press("id:search");await app.type("id:query","packettrace");
  await app.waitFor("3 张匹配的卡片");await app.press("id:group-results");
  await app.waitFor("2 条 · Protocol.md");
  expect(app.texts().filter(x=>x==="2 条 · Protocol.md").length).toBe(1);
  await app.press("Close");
  await app.waitFor("id:detail-scroll");await app.press("id:return-search");
  await app.waitFor("id:group-results");expect(app.value("id:query")).toBe("packettrace");
  expect(app.texts()).toContain("2 条 · Protocol.md");
});

test("library reading flows expand older chapters without starting a temporary selection",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:1120,height:800});
  const text=Array.from({length:9},(_,i)=>"# Topic "+i+"\nBody "+i).join("\n");
  app.onPick(()=>[{name:"Manual.md",data:new TextEncoder().encode(text)}]);
  await app.press("id:import-menu");await app.press("id:import");await app.waitFor("id:save");
  await app.press("id:save");await app.waitFor("1 / 9");
  for(let i=0;i<9;i++){
    await app.press("id:detail");await app.waitFor("id:detail-scroll");await app.press("id:close");
    if(i<8)await app.press("id:next");
  }
  await app.press("id:library");await app.press("id:shelf-history");
  await app.press("id:history-group-0");await app.waitFor("id:more-history");
  expect(app.shows("id:history-entry-8")).toBe(false);
  await app.press("id:more-history");await app.waitFor("id:history-entry-8");
  await app.press("id:paths-close");await app.press("id:close");await app.waitFor("9 / 9");
  expect(app.shows("id:exit-selection")).toBe(false);
});
