import { expect, open, test } from "nsh/test";

test("benchmark cold import", async () => {
  const started = performance.now();
  const app = await open("../App.tsx", { width: 1120, height: 800 });
  console.log("PERF", JSON.stringify({ step: "sample-open", ms: performance.now() - started }));
  const bodies = ["短句", "~~~js\nconst x = 1;\n~~~", "|甲|乙|\n|---|---|\n|1|2|", "一段正文。".repeat(180)];
  const title = (file: number, i: number) =>
    `合成笔记${file}第${i}节` + (i % 10 === 0 ? "中文长标题".repeat(20) : "");
  let file = 0;
  app.onPick(() => {
    const text = Array.from({ length: 5000 }, (_, i) =>
      `# ${title(file, i)}\n${bodies[i % bodies.length]}\n`,
    ).join("\n");
    return [{ name: `合成笔记${file}.md`, data: new TextEncoder().encode(text) }];
  });
  for (file = 1; file <= 2; file++) {
    const t = performance.now();
    await app.press("id:import-menu");
    await app.press("id:import");
    await app.waitFor("确认导入");
    const previewed = performance.now();
    await app.press("确认导入");
    await app.wait(350);
    console.log("PERF", JSON.stringify({ step: "import", file, previewMs: previewed - t, totalMs: performance.now() - t }));
  }
  expect(app.texts()).toContain("10006");
}, 180000);
