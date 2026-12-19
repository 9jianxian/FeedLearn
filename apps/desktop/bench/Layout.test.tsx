import { expect, open, test } from "nsh/test";

const controls = [
  "import",
  "nav-feed",
  "nav-dismissed",
  "backup",
  "search",
  "detail",
  "favorite",
  "mastered",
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
      const favorite = app.layout("id:favorite");
      const next = app.layout("id:next");
      expect(favorite.y + favorite.height <= next.y).toBe(true);
    }
  }
}, 120000);

test("long content and dialogs remain usable at minimum window and 150 percent UI scale", async () => {
  for (const uiScale of [1, 1.25, 1.5]) {
    const app = await open("../App.tsx", { platform: "windows", width: 890, height: 660, uiScale });
    app.onPick(() => [
      { name: "界面压力测试.md", data: new TextEncoder().encode(stressNote()) },
    ]);
    await app.press("id:import");
    await app.waitFor("确认导入");
    assertInside(app, ["dialog-panel", "close", "save"], 890, 660);
    await app.press("id:save");
    await app.wait(350);
    assertInside(app, controls, 890, 660);

    await app.press("id:detail");
    await app.wait(350);
    assertInside(app, ["dialog-panel", "close", "detail-scroll"], 890, 660);
    await app.keyboard.press("escape");
    await app.wait(350);

    await app.press("id:search");
    await app.wait(350);
    assertInside(app, ["dialog-panel", "close", "query"], 890, 660);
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
    assertInside(app, ["dialog-panel", "close", "detail-scroll"], 890, 660);
  }
}, 120000);
