import { expect, open, test } from "nsh/test";
test("reader navigation and marks", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("收藏");
  expect(app.texts()).toContain("已收藏");
  await app.press("下一张");
  expect(app.texts()).toContain("给未来的自己留一点上下文");
  await app.press("我的收藏");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("阅读全文");
  await app.wait(300);
  await app.press("id:close");
  await app.wait(300);
  await app.press("id:mastered");
  await app.press("id:nav-mastered");
  expect(app.texts()).toContain("费曼学习法，用自己的话讲清楚");
  await app.press("id:dismissed");
  await app.press("id:nav-dismissed");
  expect(app.texts()).toContain("恢复显示");
  await app.press("恢复显示");
  expect(app.texts()).toContain("这里还没有卡片");
});
test("reader keyboard and search", async () => {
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
// NSH's onPick is headless-only. A Windows target opens a real system dialog.
test("import a local note", async () => {
  const app = await open("./App.tsx", { width: 1120, height: 800 });
  app.onPick(() => [
    { name: "笔记.md", data: new TextEncoder().encode("# 新的知识\n第一段\n## 第二节\n第二段") },
  ]);
  await app.press("导入笔记");
  await app.wait(350);
  expect(app.texts()).toContain("导入预览");
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).not.toContain("新的知识");
  await app.press("导入笔记");
  await app.wait(350);
  await app.press("确认导入");
  await app.waitFor("新的知识");
  await app.wait(350);
  await app.press("下一张");
  expect(app.texts()).toContain("第二节");
});
