import { expect, open, test } from "nsh/test";

const controls = [
  "import-menu",
  "library",
  "feed-feed",
  "feed-notes",
  "tree-menu",
  "source-list",
  "nav-feed",
  "nav-smart",
  "nav-later",
  "later",
  "nav-history",
  "settings",
  "card-source",
  "sidebar",
  "card-tags",
  "search",
  "detail",
  "favorite",
  "brand",
  "card-memo",
  "dismissed",
  "prev",
  "next",
  "shuffle",
];

function assertInside(app: any, ids: string[], width: number, height: number) {
  for (const id of ids) {
    const box = app.layout("id:" + id);
    expect({ id, present: box !== null }).toEqual({ id, present: true });
    expect({ id, hidden: box.hidden }).toEqual({ id, hidden: false });
    expect({ id, clipped: box.clipped }).toEqual({ id, clipped: false });
    expect({ id, inside: box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5 })
      .toEqual({ id, inside: true });
  }
}

function stressNote() {
  const title =
    "一个非常长的中文标题用于检查两行截断、来源显示和阅读操作不会被推挤" + "长标题".repeat(12);
  const code = "~~~text\nconst_value_without_spaces=" + "x".repeat(250) + "\n~~~";
  const table = "|" + Array.from({ length: 12 }, (_, i) => `第${i + 1}列表头`).join("|") +
    "|\n|" + Array.from({ length: 12 }, () => "---").join("|") +
    "|\n|" + Array.from({ length: 12 }, (_, i) => `单元格${i + 1}内容`).join("|") + "|";
  return `# ${title}\n${"超长正文和代码表格应该保留。".repeat(80)}\n\n${code}\n\n${table}\n\n` +
    `~~~rust\n${Array.from({ length: 45 }, (_, i) => `let item_${i} = ${i}; // 保留缩进并检查长代码块滚动`).join("\n")}\n~~~\n`;
}

test("card controls stay inside default and minimum windows at 100-150 percent UI scale", async () => {
  for (const [width, height] of [[1120, 800], [890, 660]] as const) {
    for (const uiScale of [1, 1.25, 1.5]) {
      const app = await open("../App.tsx", { platform: "windows", width, height, uiScale });
      assertInside(app, controls, width, height);
      expect(app.shows("id:archives")).toBe(false);
      const nav=app.layout("id:nav-feed")!,side=app.layout("id:sidebar")!;
      expect(nav.width>side.width*.8).toBe(true);
      await app.hover("id:nav-feed");
      expect(app.shows("id:reading-ranges")||app.shows("id:toggle-sidebar")).toBe(false);
      await app.press("id:library");await app.waitFor("id:bookshelf");
      assertInside(app,["study-cards","study-stats","bookshelf","library-notes","shelf-filter","shelf-query","shelf-select"],width,height);
      expect(app.shows("id:shelf-ranges")).toBe(false);
      await app.press("id:shelf-sort");
      assertInside(app,["sort-name","sort-arrival","sort-recent"],width,height);
      expect(app.layout("id:shelf-panel-sort")!.y>=app.layout("id:shelf-sort")!.y+app.layout("id:shelf-sort")!.height).toBe(true);
      await app.press("id:sort-recent");await app.press("id:study-cards");
      await app.press("id:status-mastered");assertInside(app,["nav-mastered"],width,height);
      await app.press("id:status-dismissed");assertInside(app,["nav-dismissed"],width,height);
      await app.press("id:study-close");
      expect(app.shows("id:feed-mixed")||app.shows("id:feed-articles")).toBe(false);
      await app.press("id:library");await app.press("id:library-feeds");
      await app.type("id:feed-url","https://example.org/test.xml");await app.press("id:feed-add");
      await app.waitFor("已添加，点击刷新获取内容");await app.press("id:close");
      assertInside(app,[...controls,"feed-mixed","feed-articles"],width,height);
      const favorite = app.layout("id:favorite");
      const next = app.layout("id:next");
      const memo=app.layout("id:card-memo");
      const prev=app.layout("id:prev");
      if(!favorite||!memo||!prev||!next)throw new Error("Missing card controls");
      assertInside(app,["card-memo"],width,height);
      expect(favorite.x+favorite.width<=memo.x && memo.x+memo.width<=prev.x && prev.x+prev.width<=next.x).toBe(true);
      expect(Math.abs(favorite.y+favorite.height/2-next.y-next.height/2)<2).toBe(true);
    }
  }
}, 120000);

test("long content and dialogs remain usable at minimum window and 150 percent UI scale", async () => {
  for (const uiScale of [1, 1.25, 1.5]) {
    const app = await open("../App.tsx", { platform: "windows", width: 890, height: 660, uiScale });
    app.onPick(() => [
      { name: "界面压力测试.md", data: new TextEncoder().encode(stressNote()) },
    ]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("确认导入");
    assertInside(app, ["dialog-panel", "close", "save"], 890, 660);
    await app.press("id:save");
    await app.wait(350);
    assertInside(app, controls, 890, 660);
    expect((app.layout("id:source-list")?.height ?? 0) >= 34).toBe(true);
    await app.press("id:library");await app.waitFor("id:shelf-query");await app.press("id:library-notes");
    await app.waitFor("id:note-source-0");
    assertInside(app, ["source-add", "library-notes", "library-archive", "source-multi", "note-source-0"], 890, 660);
    await app.press("id:source-add");assertInside(app,["note-file","source-add-folder"],890,660);await app.keyboard.press("escape");
    await app.press("id:source-multi");assertInside(app,["note-select-0","note-remove"],890,660);await app.press("id:source-multi");
    await app.press("id:note-source-0");
    await app.press("id:source-more");await app.waitFor("id:note-reimport-0");await app.waitFor("id:note-delete-0");
    assertInside(app, ["note-images-0","note-reimport-0"], 890, 660);
    if(app.layout("id:note-delete-0")?.clipped)await app.scroll("id:source-scroll",500);
    assertInside(app, ["note-delete-0"], 890, 660);
    await app.press("id:note-delete-0");
    await app.waitFor("id:note-confirm");
    assertInside(app, ["note-cancel", "note-confirm"], 890, 660);
    await app.press("id:note-cancel");
    await app.press("id:close");
    await app.wait(350);

    await app.press("id:detail");
    await app.wait(350);
    assertInside(app, ["detail-page", "close", "detail-scroll", "section-title"], 890, 660);
    expect(app.shows("id:toggle-sidebar")).toBe(false);
    expect(app.shows("id:dialog-panel")).toBe(false);
    await app.keyboard.press("escape");
    await app.wait(350);

    await app.press("id:search");
    await app.wait(350);
    assertInside(app, ["dialog-panel", "close", "query","search-more"], 890, 660);
    expect(app.shows("id:search-options")).toBe(false);
    await app.press("id:search-more");
    assertInside(app, ["dialog-panel","query","search-options"],890,660);
    await app.keyboard.press("escape");
    await app.wait(350);
    assertInside(app, controls, 890, 660);
  }
}, 120000);

test("system text scaling keeps card controls inside the minimum window", async () => {
  for (const fontScale of [1.25, 1.5]) {
    const app = await open("../App.tsx", { platform: "windows", width: 890, height: 660, fontScale });
    assertInside(app, controls, 890, 660);
    await app.press("id:detail");
    await app.wait(350);
    assertInside(app, ["detail-page", "close", "detail-scroll", "section-title"], 890, 660);
    expect(app.shows("id:toggle-sidebar")).toBe(false);
    expect(app.shows("id:dialog-panel")).toBe(false);
  }
}, 120000);

test("conflict and archive panels stay bounded at minimum window and 150 percent UI scale", async () => {
  for (const uiScale of [1.25, 1.5]) {
    const app = await open("../App.tsx", { platform: "windows", width: 890, height: 660, uiScale });
    app.onPick(() => [
      { name: "缩放冲突.md", data: new TextEncoder().encode("# 同名\n旧一\n# 同名\n旧二") },
    ]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("确认导入");
    await app.press("id:save");
    await app.wait(350);
    app.onPick(() => [
      { name: "缩放冲突.md", data: new TextEncoder().encode("# 同名\n新一\n# 同名\n新二") },
    ]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("更新预览");
    assertInside(app, ["dialog-panel", "close", "save", "review-item-0", "review-item-1"], 890, 660);
    await app.press("id:review-item-0");
    await app.waitFor("id:conflict-panel");
    assertInside(app, ["dialog-panel", "close", "save", "review-back"], 890, 660);
    await app.scroll("id:review-scroll", 40);
    await app.wait(350);
    assertInside(app, ["choose-new"], 890, 660);
    assertInside(app, ["save"], 890, 660);
    await app.press("id:close");
    await app.wait(350);

    app.onPick(() => [
      { name: "缩放归档.md", data: new TextEncoder().encode("# 甲\n甲正文\n# 乙\n乙正文") },
    ]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("确认导入");
    await app.press("id:save");
    await app.wait(350);
    app.onPick(() => [
      { name: "缩放归档.md", data: new TextEncoder().encode("# 甲\n甲正文") },
    ]);
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("更新预览");
    await app.press("id:save");
    await app.wait(450);
    await app.press("id:library");
    await app.waitFor("id:library-archive");
    await app.press("id:library-archive");
    await app.waitFor("id:archive-query");
    await app.waitFor("归档卡片");
    assertInside(app, ["dialog-panel", "close", "archive-query", "archive-item-10", "archive-close"], 890, 660);
    await app.press("id:archive-item-10");
    await app.waitFor("恢复到当前笔记");
    assertInside(app, ["dialog-panel", "close", "archive-back", "restore", "archive-scroll"], 890, 660);
    await app.press("id:restore");
    await app.wait(450);
    assertInside(app, controls, 890, 660);
    expect(app.texts()).toContain("乙正文");
  }
}, 120000);

test("settings fit minimum windows with large fonts and display scaling", async () => {
  for (const scale of [{ uiScale: 1.5 }, { fontScale: 1.5 }]) {
    const app = await open("../App.tsx", {
      width: 890, height: 660, platform: "windows", ...scale,
      storage: { "feedlearn.appearance.v1": '{"size":24,"spacing":2,"paper":2}' },
    });
    await app.press("id:settings");
    await app.wait(350);
    assertInside(app, ["settings-general", "theme-light", "theme-dark", "theme-system", "general-options"], 890, 660);
    await app.press("id:settings-data");
    assertInside(app, ["webdav","backup-images","backup-advanced"], 890, 660);
    await app.press("id:backup-advanced");
    assertInside(app, ["webdav","backup-images","snapshot"], 890, 660);
    await app.press("id:settings-reading");
    assertInside(app, ["dialog-panel", "close", "settings-reading", "settings-mix", "settings-data", "reading-options"], 890, 660);
    await app.press("id:settings-mix");
    assertInside(app, ["quota-more", "quota-less", "quota-default", "quota-save"], 890, 660);
    await app.press("id:close");
    await app.wait(350);
    assertInside(app, controls, 890, 660);
  }
}, 60000);

test("English controls fit the minimum window and expanded full text", async () => {
  for (const uiScale of [1, 1.5]) {
    const app = await open("../App.tsx", {
      platform: "windows", width: 890, height: 660, uiScale,
      storage: { "feedlearn.desktop.v1": '{"lang":"en"}' },
    });
    await app.waitFor("Settings");
    await app.press("id:nav-smart");
    assertInside(app,["review-scope","review-stats","rate-0","rate-1","rate-2","next","shuffle"],890,660);
    await app.press("id:review-stats");
    await app.waitFor("id:period-30");
    assertInside(app,["study-close","stats-scroll","period-30","start-due","start-weak"],890,660);
    await app.press("id:study-close");
    await app.wait(350);
    await app.press("id:nav-feed");
    expect(app.shows("id:tasks")).toBe(false);
    await app.keyboard.press("mod+shift+t");await app.waitFor("id:task-popup");
    assertInside(app,["brand","library","tasks","task-popup"],890,660);
    await app.press("id:tasks-close");
    expect(app.layout("id:brand")!.height<35).toBe(true);
    assertInside(app, controls, 890, 660);
    expect(app.shows("id:toggle-sidebar")||app.shows("id:restore-sidebar")).toBe(false);
    await app.press("id:settings");
    await app.wait(350);
    assertInside(app, ["lang-en", "lang-zh", "settings-data", "close"], 890, 660);
    await app.press("id:settings-data");
    await app.waitFor("Change folder");
    if(app.layout("id:change-storage")?.clipped)await app.scroll("id:data-scroll",600);
    assertInside(app, ["change-storage", "close"], 890, 660);
    await app.press("id:close");
    await app.wait(350);
    await app.press("id:detail");
    assertInside(app,["close","add-memo","mode-section","continuous","chapters","detail-actions"],890,660);
    expect(app.shows("id:toggle-sidebar")||app.shows("id:prev-chapter")||app.shows("id:next-chapter")).toBe(false);
    await app.press("id:detail-actions");
    const options=app.menu()?.filter(entry=>!entry.disabled).map(entry=>entry.label)??[];
    expect(options).toContain("Focus");
    expect(options).toContain("Toggle full screen");
    await app.chooseMenuItem("Focus");
    expect(app.shows("id:sidebar")).toBe(false);
    await app.press("id:detail-actions");
    await app.chooseMenuItem("Exit focus");
    await app.press("id:chapters");await app.waitFor("id:section-sidebar");
    assertInside(app, ["section-sidebar","toc-query","close","detail-scroll"], 890, 660);
    await app.press("id:chapters");await app.waitUntil(()=>!app.shows("id:section-sidebar"));
    assertInside(app, ["chapters", "close", "detail-scroll"], 890, 660);
    await app.press("id:close");await app.waitFor("id:sidebar");
  }
}, 60000);
