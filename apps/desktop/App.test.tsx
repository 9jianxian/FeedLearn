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
  let note = "# 新的知识\n第一段\n## 第二节\n第二段";
  app.onPick(() => [{ name: "笔记.md", data: new TextEncoder().encode(note) }]);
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
  await app.press("id:favorite");
  note = "# 插入的前言\n正文\n\n" + note;
  await app.press("导入笔记");
  await app.waitFor("确认更新");
  await app.press("取消");
  await app.wait(350);
  expect(app.texts()).toContain("第二节");
  expect(app.texts()).toContain("已收藏");
  await app.press("导入笔记");
  await app.waitFor("确认更新");
  await app.press("确认更新");
  await app.wait(350);
  expect(app.texts()).toContain("第二节");
  expect(app.texts()).toContain("已收藏");
  await app.press("下一张");
  expect(app.texts()).toContain("插入的前言");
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
    await app.press("导入笔记");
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
