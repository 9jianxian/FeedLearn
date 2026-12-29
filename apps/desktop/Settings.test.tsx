import { expect, open, test } from "nsh/test";
import {createLog} from "./features/backup/log";

test("reader event log strips private data, rotates, persists and clears",async()=>{
  const time=Date.now();
  let saved=JSON.stringify([{time,event:"delta",result:"ok",duration:2,count:3,extra:"private"},
    {time,event:"private",result:"ok",duration:2,count:3}]);
  const prefs={restricted:false,getItem:async()=>saved,setItem:async()=>{},removeItem:async()=>{saved="";}};
  const files=new Map<string,string>();
  const store:import("./features/backup/log").LogStore=(op,_today,date,value)=>{
    if(op==="append")files.set(date,(files.get(date)??"")+value+"\n");
    if(op==="list")return [...files.keys()].join("\n");
    if(op==="clear")files.clear();
    return files.get(date)??"";
  };
  const log=createLog(prefs,"ok",store);
  await log.flush();
  log.error("feeds",new Error("HTTP 403 https://private.invalid/private"));
  log.show();
  expect(log.entries().length).toBe(3);
  expect(saved).toBe("");
  expect(log.dump().includes("private")).toBe(false);
  expect(log.dump().includes("feeds permission")).toBe(true);
  for(let i=0;i<310;i++)log.add("backup","ok",i);
  await log.flush();
  const copy=createLog(prefs,"ok",store);
  await copy.flush();
  copy.show();
  expect(copy.entries().length).toBe(314);
  expect(copy.entries().some(e=>e.count===309)).toBe(true);
  expect(files.size).toBe(1);
  // Older devices used one unscoped list. Migrate recent entries once and discard expired rows.
  const now=new Date();
  const before=(n:number)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()-n,12).getTime();
  saved=JSON.stringify([29,30].map(n=>({time:before(n),event:"backup",result:"ok",duration:4,count:n})));
  const migrated=createLog(prefs,"ok",store);
  await migrated.flush();
  migrated.show();
  expect(migrated.dates().length).toBe(2);
  expect(migrated.dump().includes("backup ok 29 4")).toBe(false);
  migrated.select(migrated.dates()[1]);
  expect(migrated.entries().length).toBe(1);
  expect(migrated.dump().includes("backup ok 29 4")).toBe(true);
  expect(saved).toBe("");
  copy.clear();
  await copy.flush();
  expect(files.size).toBe(0);
});

const key = "feedlearn.appearance.v1";
const screen = { width: 1120, height: 800 };

test("winflow reader bookshelf switches to a source and optional recall gates ratings",async()=>{
  const app=await open("./App.tsx",{...screen,platform:"windows",storage:{[key]:JSON.stringify({recall:1})}});
  await app.press("id:library");
  await app.waitFor("id:bookshelf");
  await app.press("id:bookshelf");
  await app.waitFor("id:book-0");
  await app.press("id:shelf-select");
  await app.press("id:book-0");
  expect(app.shows("id:books-fav")).toBe(false);
  await app.press("id:start-reading");await app.waitFor("id:only-fav");
  await app.press("id:shelf-dismiss");await app.press("id:shelf-select");
  await app.press("id:study-cards");await app.press("id:card-multi");await app.press("id:study-all");
  await app.press("id:batch-flag");await app.chooseMenuItem("收藏");
  expect(app.shows("id:shelf-history")||app.shows("id:shelf-favorite")||app.shows("id:shelf-later")).toBe(false);
  await app.press("id:study-close");await app.press("id:nav-favorite");
  await app.waitFor("id:reading-card");
  await app.press("id:nav-smart");
  await app.waitFor("id:recall-reveal");
  expect(app.shows("id:summary")).toBe(false);
  await app.keyboard.press("3");
  expect(app.shows("id:recall-reveal")).toBe(true);
  await app.press("id:recall-reveal");
  await app.waitFor("id:rate-2");
  await app.press("id:rate-2");
  await app.waitFor("已评 1");
  await app.waitFor("id:recall-reveal");
});

test("settings persist appearance on reopen and reset each field independently", async () => {
  const app = await open("./App.tsx", screen);
  await app.press("id:next");
  await app.press("id:favorite");
  await app.keyboard.press("mod+,");
  await app.wait(350);
  await app.press("id:settings-reading");
  await app.waitFor("17 px");
  await app.wait(350);
  await app.press("id:size-more");
  await app.waitFor("18 px");
  await app.press("id:spacing-2");
  await app.waitUntil(() => app.storage()[key]?.includes('"spacing":2'));
  await app.press("id:paper-1");
  await app.waitUntil(() => app.storage()[key]?.includes('"paper":1'));
  expect(JSON.parse(app.storage()[key])).toEqual({ size: 18, spacing: 2, paper: 1 });
  await app.press("id:close");
  await app.wait(350);
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  expect(app.texts()).toContain("已收藏");
  expect(app.viewStyle("id:reading-card")?.backgroundColor).toBe("#fbf4e4ff");

  const reopened = await open("./App.tsx", { ...screen, storage: app.storage() });
  expect(reopened.viewStyle("id:reading-card")?.backgroundColor).toBe("#fbf4e4ff");
  const text = "A sample sentence for typography.";
  reopened.onPick(() => [{ name: "font.txt", data: new TextEncoder().encode(text) }]);
  await reopened.press("id:import-menu");
  await reopened.press("id:import");
  await reopened.waitFor("确认导入");
  await reopened.press("确认导入");
  await reopened.wait(400);
  expect(reopened.spanStyle("id:summary >> text:" + text).fontSize).toBe(18);
  await reopened.press("id:detail");
  await reopened.wait(350);
  expect(reopened.viewStyle("id:detail-page")?.backgroundColor).toBe("#fbf4e4ff");
  expect(reopened.spanStyle("id:section-body >> text:" + text).lineHeight).toBe(36);
  await reopened.press("id:close");
  await reopened.wait(350);
  await reopened.press("id:settings");
  await reopened.wait(350);
  await reopened.press("id:settings-reading");
  await reopened.press("id:size-reset");
  await reopened.waitFor("17 px");
  expect(JSON.parse(reopened.storage()[key])).toEqual({ size: 17, spacing: 2, paper: 1 });
  await reopened.press("id:spacing-reset");
  await reopened.waitUntil(() => reopened.storage()[key].includes('"spacing":1'));
  await reopened.press("id:paper-reset");
  await reopened.waitUntil(() => reopened.storage()[key].includes('"paper":0'));
  expect(JSON.parse(reopened.storage()[key])).toEqual({ size: 17, spacing: 1, paper: 0 });
}, 60000);

test("settings reject out-of-range values and keep malformed preferences recoverable", async () => {
  const app = await open("./App.tsx", { ...screen, storage: { [key]: '{"size":500,"spacing":-1,"paper":2}' } });
  expect(app.viewStyle("id:reading-card")?.backgroundColor).toBe("#eaf4ebff");
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-reading");
  await app.waitFor("17 px");
  await app.wait(350);
  await app.press("id:size-less");
  await app.waitFor("16 px");
  expect(JSON.parse(app.storage()[key])).toEqual({ size: 16, spacing: 1, paper: 2 });
  const damaged = await open("./App.tsx", { ...screen, storage: { [key]: "{" } });
  await damaged.press("id:settings");
  await damaged.wait(350);
  await damaged.press("id:settings-reading");
  await damaged.waitFor("无法读取本机排版，已使用默认值。");
  await damaged.wait(350);
  await damaged.press("id:size-more");
  await damaged.waitFor("18 px");
  expect(JSON.parse(damaged.storage()[key])).toEqual({ size: 18, spacing: 1, paper: 0 });
});

test("settings separate storage, updates and backups and return from linked pages",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:890,height:660});
  await app.press("id:settings");
  await app.waitFor("id:find-settings");
  await app.type("id:find-settings","运行日志");
  await app.waitFor("id:settings-about");
  expect(app.shows("id:settings-data")).toBe(false);
  await app.press("id:settings-about");
  await app.waitFor("id:check-update");
  await app.press("id:event-log");
  await app.waitFor("id:log-panel");
  await app.press("id:close");
  await app.waitFor("id:event-log");
  await app.press("id:settings-images");
  await app.press("id:manage-cache");
  await app.waitFor("id:refresh-storage");
  expect(app.shows("id:webdav")||app.shows("id:event-log")).toBe(false);
  await app.press("id:close");
  await app.waitFor("id:images-preview");
  await app.press("id:settings-data");
  await app.waitFor("id:webdav");
  expect(app.shows("id:check-update")||app.shows("id:snapshot")).toBe(false);
  await app.press("id:webdav");
  await app.waitFor("id:dav-sync");
  await app.press("id:close");
  await app.waitFor("id:backup-now");
});

test("manual backup failures keep the data page and open section intact",async()=>{
  const app=await open("./App.tsx",{platform:"windows",width:890,height:660});
  await app.press("id:settings");
  await app.waitFor("id:settings-data");
  await app.press("id:settings-data");
  await app.press("id:care-plan");
  await app.waitFor("id:interval-12");
  for(const action of ["backup-images","snapshot"]){
    if(action==="snapshot")await app.press("id:backup-advanced");
    await app.press("id:"+action);
    expect(app.shows("id:interval-12")).toBe(true);
    await app.waitFor("id:local-backup-error");
    await app.press("id:local-backup-dismiss");
    expect(app.shows("id:webdav")).toBe(true);
  }
});

test("settings reuse refresh and backup, and editing a future mix preserves the current card", async () => {
  const app = await open("./App.tsx", screen);
  await app.press("id:next");
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-mix");
  await app.press("id:quota-more");
  await app.press("id:quota-save");
  await app.wait(350);
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-mix");
  expect(app.texts()).toContain("笔记 6    /    订阅 4");
  expect(app.shows("id:settings-refresh")).toBe(false);
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:library");
  await app.press("id:library-feeds");
  await app.press("id:feed-auto");
  await app.press("id:auto-30");
  await app.waitFor("已开启自动刷新，每 30 分钟更新");
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-data");
  expect(app.shows("id:settings-feeds")).toBe(false);
  expect(app.shows("id:settings-notes")).toBe(false);
  await app.press("id:close");
  await app.press("id:library");
  await app.press("id:library-feeds");
  await app.waitFor("自动刷新 · 30 分钟");
  await app.press("id:feed-auto");
  await app.press("id:auto-0");
  await app.waitFor("自动刷新 · 关");
  await app.press("id:close");
  await app.wait(350);
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:settings-data");
  await app.waitFor("id:webdav");
  expect(app.shows("id:settings-backup")).toBe(false);
  expect(app.shows("导入 JSON")).toBe(false);
  expect(app.shows("id:settings-reading")).toBe(true);
}, 60000);

const deviceKey = "feedlearn.desktop.v1";
const windows = { ...screen, platform: "windows" } as const;

test("settings main window restores its saved Windows position and normal size", async () => {
  const bounds = { origin: { x: 64, y: 48 }, size: { width: 940, height: 688 } };
  const app = await open("./App.tsx", {
    ...windows,
    storage: { "nsh.window:main": JSON.stringify({ mode: "normal", bounds }) },
  });
  expect(app.window("main").state()?.placement.bounds).toEqual(bounds);
});

test("settings restores a maximized window with its normal bounds on a connected display", async () => {
  const old = { mode: "maximized", bounds: { origin: { x: -4800, y: 80 }, size: { width: 940, height: 688 } } };
  const app = await open("./App.tsx", {
    ...windows,
    storage: { "nsh.window:main": JSON.stringify(old) },
  });
  const state = app.window("main").state()!;
  expect(state.mode).toBe("maximized");
  const { origin, size } = state.placement.bounds;
  expect(size).toEqual(old.bounds.size);
  // The test display's work area is the maximized frame, not the initial viewport.
  const area = state.bounds;
  expect(origin.x >= area.origin.x && origin.y >= area.origin.y).toBe(true);
  expect(origin.x + size.width <= area.origin.x + area.size.width).toBe(true);
  expect(origin.y + size.height <= area.origin.y + area.size.height).toBe(true);
});

test("settings close prompt cancels above an open dialog and remembers only explicit choices", async () => {
  const app = await open("./App.tsx", windows);
  const win = app.window("main");
  await app.press("id:detail");
  await app.wait(350);
  await win.pressClose();
  await app.waitFor("id:close-prompt");
  await app.press("id:close-remember");
  await app.press("id:close-cancel");
  await app.wait(350);
  expect(app.shows("id:detail-scroll")).toBe(true);
  expect(app.storage()[deviceKey]).toBe(undefined);
  await win.pressClose();
  await app.wait(350);
  await app.press("id:close-tray");
  expect(app.quit()).toBe(false);
  expect(win.state()?.visible).toBe(false);
  await app.reopen();
  await app.wait(350);
  expect(win.state()?.visible).toBe(true);
  expect(app.shows("id:detail-scroll")).toBe(true);
  await win.pressClose();
  await app.wait(350);
  await app.press("id:close-remember");
  await app.press("id:close-tray");
  expect(win.state()?.visible).toBe(false);
  expect(JSON.parse(app.storage()[deviceKey]).close).toBe("tray");

  const next = await open("./App.tsx", { ...windows, storage: app.storage() });
  await next.window("main").pressClose();
  expect(next.window("main").state()?.visible).toBe(false);
  expect(next.quit()).toBe(false);
  await next.reopen();
  await next.press("id:settings");
  await next.wait(350);
  await next.press("id:behavior-ask");
  expect(JSON.parse(next.storage()[deviceKey]).close).toBe("ask");
  await next.window("main").pressClose();
  await next.wait(350);
  await next.press("id:close-quit");
  expect(next.quit()).toBe(true);
}, 60000);

test("settings dark palette and exit policy persist independently of paper and reset on request", async () => {
  const app = await open("./App.tsx", { ...windows, storage: { [key]: '{"size":19,"spacing":1,"paper":1}' } });
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:theme-dark");
  await app.waitUntil(() => app.viewStyle("id:dialog-panel")?.backgroundColor === "#191a1cff");
  await app.press("id:behavior-quit");
  expect(JSON.parse(app.storage()[deviceKey])).toEqual({ scheme: "dark", close: "quit" });
  await app.press("id:close");
  await app.wait(350);
  expect(app.viewStyle("id:reading-card")?.backgroundColor).toBe("#302b24ff");
  const next = await open("./App.tsx", { ...windows, storage: app.storage() });
  expect(next.viewStyle("id:reading-card")?.backgroundColor).toBe("#302b24ff");
  await next.press("id:detail");
  await next.wait(350);
  expect(next.viewStyle("id:detail-page")?.backgroundColor).toBe("#302b24ff");
  await next.window("main").pressClose();
  expect(next.quit()).toBe(true);
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:theme-system");
  expect(JSON.parse(app.storage()[deviceKey])).toEqual({ scheme: "system", close: "quit" });
  await app.press("id:theme-light");
  await app.press("id:close");
  await app.wait(350);
  expect(app.viewStyle("id:reading-card")?.backgroundColor).toBe("#fbf4e4ff");
  expect(JSON.parse(app.storage()[key])).toEqual({ size: 19, spacing: 1, paper: 1 });
}, 60000);

test("settings invalid saved close action defaults to ask and can remember exit", async () => {
  const app = await open("./App.tsx", { ...windows, storage: { [deviceKey]: '{"close":"unexpected"}' } });
  await app.window("main").pressClose();
  await app.wait(350);
  await app.keyboard.press("down");
  await app.keyboard.press("f");
  await app.press("id:close-cancel");
  await app.wait(350);
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  expect(app.texts()).toContain("收藏");
  await app.window("main").pressClose();
  await app.wait(350);
  await app.press("id:close-remember");
  await app.press("id:close-quit");
  expect(app.quit()).toBe(true);
  expect(JSON.parse(app.storage()[deviceKey])).toEqual({ scheme: "light", close: "quit" });
});

test("settings language and sidebar persist, full text replaces the cards", async () => {
  const app = await open("./App.tsx", screen);
  await app.press("id:settings");
  await app.wait(350);
  await app.press("id:lang-en");
  await app.waitFor("General");
  await app.press("id:settings-data");
  await app.waitFor("Change folder");
  await app.press("id:close");
  await app.wait(350);
  expect(app.shows("id:toggle-sidebar")).toBe(false);
  expect(app.shows("id:restore-sidebar")).toBe(false);
  await app.keyboard.press("mod+b");
  await app.waitUntil(() => !app.shows("id:sidebar"));
  await app.press("id:detail");
  await app.waitFor("Back to cards");
  expect(app.shows("id:dialog-panel")).toBe(false);
  expect(app.layout("id:detail-page")?.width).toBe(screen.width);
  await app.keyboard.press("escape");
  await app.waitFor("id:reading-card");
  await app.waitUntil(() => JSON.parse(app.storage()[deviceKey]).collapsed === true);
  const next = await open("./App.tsx", { ...screen, storage: app.storage() });
  expect(next.shows("id:sidebar")).toBe(false);
  await next.waitFor("id:restore-sidebar");
  await next.keyboard.press("mod+b");
  await next.waitFor("id:sidebar");
  expect(next.shows("id:restore-sidebar")).toBe(false);
  await next.press("id:settings");
  await next.waitFor("General");
  await next.wait(350);
  await next.press("id:lang-zh");
  await next.waitFor("通用");
});

// A decorated Windows window also needs the non-client frame above the
// minimum client height. Keep the smaller headless boundary fixtures above.
test("winflow settings main window restores its saved Windows position and normal size", async () => {
  const bounds = { origin: { x: 64, y: 48 }, size: { width: 940, height: 740 } };
  const app = await open("./App.tsx", {
    ...windows,
    storage: { "nsh.window:main": JSON.stringify({ mode: "normal", bounds }) },
  });
  expect(app.window("main").state()?.placement.bounds).toEqual(bounds);
});

test("winflow settings restores a maximized window with its normal bounds on a connected display", async () => {
  const old = { mode: "maximized", bounds: { origin: { x: -4800, y: 80 }, size: { width: 940, height: 740 } } };
  const app = await open("./App.tsx", {
    ...windows,
    storage: { "nsh.window:main": JSON.stringify(old) },
  });
  const state = app.window("main").state()!;
  expect(state.mode).toBe("maximized");
  const { origin, size } = state.placement.bounds;
  expect(size).toEqual(old.bounds.size);
  // The test display's work area is the maximized frame, not the initial viewport.
  const area = state.bounds;
  expect(origin.x >= area.origin.x && origin.y >= area.origin.y).toBe(true);
  expect(origin.x + size.width <= area.origin.x + area.size.width).toBe(true);
  expect(origin.y + size.height <= area.origin.y + area.size.height).toBe(true);
});

test("winflow settings close prompt cancellation keeps full text open",async()=>{
  const app=await open("./App.tsx",windows);
  await app.press("id:detail");
  await app.waitFor("id:detail-scroll");
  await app.window("main").pressClose();
  await app.waitFor("id:close-prompt");
  await app.press("id:close-remember");
  await app.press("id:close-cancel");
  await app.wait(350);
  expect(app.shows("id:detail-scroll")).toBe(true);
  expect(app.shows("id:close-prompt")).toBe(false);
  expect(app.storage()[deviceKey]).toBe(undefined);
});

test("winflow settings invalid saved close always asks before exit",async()=>{
  const app=await open("./App.tsx",{...windows,storage:{[deviceKey]:'{"close":"unknown"}'}});
  await app.window("main").pressClose();
  await app.waitFor("id:close-prompt");
  expect(app.shows("id:close-quit")).toBe(true);
  await app.press("id:close-cancel");
  await app.wait(350);
  expect(app.window("main").state()?.visible).toBe(true);
});
