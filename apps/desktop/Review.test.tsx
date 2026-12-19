import { expect, open, test } from "nsh/test";

async function chooseText(app: any, name: string, text: string) {
  app.onPick(() => [{ name, data: new TextEncoder().encode(text) }]);
  await app.press("导入笔记");
}

test("update preview counts, lazy details, cancel and cache refresh", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1120, height: 800 });
  const name = "差异笔记.md";
  const v1 = "# 甲\n旧甲正文ALPHA\n# 乙\n乙正文BETA\n# 丙\n丙正文GAMMA";
  await chooseText(app, name, v1);
  await app.waitFor("导入预览");
  await app.press("确认导入");
  await app.wait(400);
  expect(app.texts()).toContain("旧甲正文ALPHA");
  await app.press("id:favorite");
  await app.press("id:next");
  await app.press("id:mastered");
  await app.press("id:next");
  await app.press("id:detail");
  await app.wait(300);
  await app.keyboard.press("escape");
  await app.wait(300);

  const v2 =
    "# 新增\n新正文ADDED\n# 甲\n甲正文ALPHA（修改）\n# 乙\n乙正文BETA\n# 丙\n丙正文GAMMA";
  await chooseText(app, name, v2);
  await app.waitFor("更新预览");
  for (const label of ["新增 1", "内容修改 1", "保持不变 2", "即将归档 0"]) {
    expect(app.texts()).toContain(label);
  }
  expect(app.texts().some((text) => text.startsWith("待确认"))).toBe(false);
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).toContain("丙正文GAMMA");
  expect(app.texts()).not.toContain("新正文ADDED");

  await chooseText(app, name, v2);
  await app.waitFor("更新预览");
  await app.press("id:review-item-0");
  await app.waitFor("id:review-detail");
  expect(app.texts()).toContain("新正文ADDED");
  expect(app.shows("id:review-old")).toBe(false);
  await app.press("id:review-back");
  await app.press("id:review-item-1");
  await app.waitFor("id:review-old");
  expect(app.texts()).toContain("旧甲正文ALPHA");
  expect(app.texts()).toContain("甲正文ALPHA（修改）");
  expect(app.texts()).toContain("已收藏");
  expect(app.texts()).toContain("未读");
  await app.press("id:review-back");
  await app.press("id:save");
  await app.wait(450);
  expect(app.texts().some((text) => text.startsWith("已更新“差异笔记.md”"))).toBe(true);
  await app.press("id:nav-favorite");
  expect(app.texts()).toContain("甲正文ALPHA（修改）");
  expect(app.texts()).toContain("已收藏");
  expect(app.texts()).not.toContain("旧甲正文ALPHA");
  await app.press("id:nav-mastered");
  expect(app.texts()).toContain("乙正文BETA");
  expect(app.texts()).toContain("已掌握");
  await app.press("id:search");
  await app.wait(300);
  await app.type("id:query", "旧甲正文ALPHA");
  expect(app.texts()).toContain("0 张匹配的卡片");
  expect(app.texts()).not.toContain("旧甲正文ALPHA");
  await app.clear("id:query");
  await app.type("id:query", "ALPHA（修改）");
  await app.waitFor("1 张匹配的卡片");
  expect(app.texts()).toContain("1 张匹配的卡片");
  await app.press("甲");
  await app.wait(350);
  expect(app.texts()).not.toContain("1 张匹配的卡片");
  expect(app.texts()).toContain("甲正文ALPHA（修改）");
}, 120000);

test("conflicts stay pending, show old bodies and commit explicit choices atomically", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1120, height: 800 });
  const name = "冲突笔记.md";
  await chooseText(app, name, "# 同名\n第一版一\n# 同名\n第一版二");
  await app.waitFor("导入预览");
  await app.press("确认导入");
  await app.wait(400);
  await app.press("id:favorite");
  await app.press("id:next");
  await app.press("id:mastered");
  const v2 = "# 同名\n第二版一\n# 同名\n第二版二";
  await chooseText(app, name, v2);
  await app.waitFor("更新预览");
  expect(app.texts()).toContain("待确认 2");
  expect(app.texts()).toContain("即将归档 2");
  expect(app.texts()).toContain("请先处理冲突");
  await app.press("id:save");
  expect(app.texts()).toContain("待确认 2");

  await app.press("id:review-item-0");
  await app.waitFor("id:conflict-panel");
  expect(app.texts()).toContain("“同名”有 2 张候选旧卡，无法可靠确定应由哪一张继承");
  expect(app.texts()).toContain("第一版一");
  expect(app.texts()).toContain("第一版二");
  expect(app.texts()).toContain("已收藏");
  expect(app.texts()).toContain("已掌握");
  await app.press("id:inherit-7");
  await app.wait(250);
  expect(app.texts()).toContain("内容修改 1");
  expect(app.texts()).toContain("待确认 1");
  expect(app.texts()).toContain("即将归档 1");

  await app.press("id:review-item-1");
  await app.waitFor("id:conflict-panel");
  await app.waitFor("已由第 1 项继承");
  await app.press("id:inherit-7");
  expect(app.texts()).toContain("请先处理冲突");
  expect(app.texts()).toContain("已由第 1 项继承");
  await app.press("id:inherit-8");
  await app.wait(250);
  expect(app.texts()).toContain("内容修改 2");
  expect(app.texts()).toContain("即将归档 0");
  expect(app.texts()).toContain("确认更新");

  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).toContain("第一版二");
  expect(app.texts()).not.toContain("第二版一");

  await chooseText(app, name, v2);
  await app.waitFor("更新预览");
  await app.press("id:review-item-0");
  await app.waitFor("id:conflict-panel");
  await app.press("id:inherit-7");
  await app.wait(250);
  await app.press("id:review-item-1");
  await app.waitFor("id:conflict-panel");
  await app.press("id:choose-new");
  await app.wait(250);
  expect(app.texts()).toContain("内容修改 1");
  expect(app.texts()).toContain("新增 1");
  expect(app.texts()).toContain("即将归档 1");
  await app.press("id:save");
  await app.wait(450);
  expect(app.texts().some((text) => text.includes("新增 1、修改 1、归档 1"))).toBe(true);
  expect(app.texts()).toContain("第二版一");
  expect(app.texts()).toContain("已收藏");
  expect(app.texts().some((text) => text.startsWith("归档 "))).toBe(true);
  expect(app.texts()).toContain("归档 1");
  await app.press("id:archives");
  await app.waitFor("1 张归档卡片");
  await app.press("id:archive-item-8");
  await app.waitFor("恢复到当前笔记");
  expect(app.texts()).toContain("第一版二");
  expect(app.texts()).toContain("已掌握");
  await app.press("id:restore");
  await app.waitFor("当前笔记已有同名章节，不能直接恢复");
  expect(app.texts()).toContain("归档 1");
  await app.press("id:close");
  await app.wait(350);
  expect(app.texts()).toContain("归档 1");
  expect(app.texts()).not.toContain("归档卡片");
}, 120000);

test("archive manager filters, searches, shows original state and restores without losing histories", async () => {
  const app = await open("./App.tsx", { platform: "windows", width: 1120, height: 800 });
  const first = "归档甲.md";
  await chooseText(app, first, "# 旧甲\n旧甲正文UNIQUE\n");
  await app.waitFor("导入预览");
  await app.press("确认导入");
  await app.wait(400);
  await app.press("id:favorite");
  await app.press("id:detail");
  await app.wait(300);
  await app.keyboard.press("escape");
  await app.wait(300);
  await chooseText(app, first, "# 新甲\n新甲正文\n");
  await app.waitFor("更新预览");
  expect(app.texts()).toContain("待确认 1");
  await app.press("id:review-item-0");
  await app.waitFor("id:conflict-panel");
  expect(app.texts()).toContain("旧甲正文UNIQUE");
  expect(app.texts()).toContain("新甲正文");
  await app.press("id:choose-new");
  await app.wait(250);
  expect(app.texts()).toContain("新增 1");
  expect(app.texts()).toContain("即将归档 1");
  await app.press("id:save");
  await app.wait(450);
  expect(app.texts()).toContain("归档 1");

  const second = "归档乙.md";
  await chooseText(app, second, "# 乙一\n乙正文一\n# 乙二\n乙正文二\n");
  await app.waitFor("导入预览");
  await app.press("确认导入");
  await app.wait(400);
  await app.press("id:next");
  await app.press("id:mastered");
  await app.press("id:dismissed");
  expect(app.texts()).toContain("恢复显示");
  expect(app.texts()).toContain("归档 1");
  await chooseText(app, second, "# 乙一\n乙正文一\n");
  await app.waitFor("更新预览");
  expect(app.texts()).toContain("保持不变 1");
  expect(app.texts()).toContain("即将归档 1");
  expect(app.texts()).not.toContain("待确认 1");
  await app.press("id:save");
  await app.wait(450);
  expect(app.texts()).toContain("归档 2");

  await app.press("id:archives");
  await app.waitFor("归档卡片");
  expect(app.texts()).toContain("2 张归档卡片");
  expect(app.texts().some((text) => text.includes("不是“已隐藏”"))).toBe(true);
  await app.type("id:archive-query", "旧甲正文");
  await app.waitFor("1 张归档卡片");
  expect(app.texts()).toContain("旧甲");
  expect(app.texts()).not.toContain("乙二");
  await app.clear("id:archive-query");
  await app.press("id:archive-source-0");
  expect(app.texts()).toContain("1 张归档卡片");
  expect(app.texts()).toContain("乙二");
  expect(app.texts()).not.toContain("旧甲");
  await app.press("id:archive-source-all");
  expect(app.texts()).toContain("2 张归档卡片");
  await app.type("id:archive-query", "不存在的关键词XYZ");
  await app.waitFor("没有匹配的归档卡片");
  await app.press("id:archive-clear");
  expect(app.texts()).toContain("2 张归档卡片");

  await app.press("id:archive-item-7");
  await app.waitFor("恢复到当前笔记");
  expect(app.texts()).toContain("旧甲正文UNIQUE");
  for (const label of ["归档旧卡", "已收藏", "已读", "未掌握", "未隐藏"]) {
    expect(app.texts()).toContain(label);
  }
  await app.press("id:restore");
  await app.wait(450);
  expect(app.texts().some((text) => text.startsWith("已恢复“旧甲”"))).toBe(true);
  expect(app.texts()).toContain("归档 1");
  expect(app.texts()).toContain("旧甲正文UNIQUE");
  expect(app.texts()).toContain("已收藏");

  await app.press("id:archives");
  await app.waitFor("1 张归档卡片");
  await app.press("id:archive-item-10");
  await app.waitFor("恢复到当前笔记");
  expect(app.texts()).toContain("乙正文二");
  for (const label of ["归档旧卡", "已掌握", "已隐藏", "未读"]) {
    expect(app.texts()).toContain(label);
  }
  await app.press("id:restore");
  await app.wait(450);
  expect(app.texts().some((text) => text.startsWith("已恢复“乙二”"))).toBe(true);
  expect(app.texts()).toContain("归档 0");
  expect(app.texts()).toContain("乙正文二");
  expect(app.texts()).toContain("已掌握");
  expect(app.texts()).toContain("恢复显示");

  await app.press("id:archives");
  await app.waitFor("还没有归档卡片");
  expect(app.texts()).toContain("0 张归档卡片");
  await app.press("id:archive-close");
  expect(app.texts()).not.toContain("归档卡片");
}, 120000);
