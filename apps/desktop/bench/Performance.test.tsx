import { expect, open, test } from "nsh/test";

// Run through scripts/perf.ps1. Without a seeded Windows test library it is a
// quick smoke test. The per-step timings below include the NSH test agent's
// quiet wait, not just application work; they are not input-to-paint latency.
// The Windows run waits briefly so the launcher can place the seeded database
// into the fresh data directory provided by NSH's Windows test host.

test("benchmark preloaded mixed library", async () => {
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const started = performance.now();
  const app = await open("../App.tsx", { width: 1120, height: 800 });
  const opened = performance.now();
  console.log("PERF", JSON.stringify({ step: "open", ms: opened - started }));
  if (!app.texts().includes("10006")) {
    console.log("PERF", JSON.stringify({ step: "skip", reason: "the synthetic library was not seeded" }));
    return;
  }
  expect(app.texts()).toContain("10006");
  expect(app.texts()).toContain("笔记2第0节" + "中文长标题".repeat(20));

  const latencies: number[] = [];
  for (let i = 1; i <= 500; i++) {
    const t = performance.now();
    await app.keyboard.press("Down");
    latencies.push(performance.now() - t);
    if (i === 1 || i === 100 || i === 300 || i === 500) {
      console.log("PERF", JSON.stringify({ step: "checkpoint", flips: i }));
      await app.wait(1100);
    }
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  console.log("PERF", JSON.stringify({
    step: "agent-steps",
    count: latencies.length,
    note: "includes NSH test agent quiet wait; not in-app latency",
    avgMs: latencies.reduce((a, b) => a + b, 0) / latencies.length,
    p50Ms: sorted[Math.floor(sorted.length * 0.5)],
    p95Ms: sorted[Math.floor(sorted.length * 0.95)],
    maxMs: sorted[sorted.length - 1],
  }));

  const resized = performance.now();
  await app.setViewport(890, 660);
  console.log("PERF", JSON.stringify({ step: "resize", ms: performance.now() - resized }));
}, 180000);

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
    await app.press("导入笔记");
    await app.waitFor("确认导入");
    const previewed = performance.now();
    await app.press("确认导入");
    await app.wait(350);
    console.log("PERF", JSON.stringify({ step: "import", file, previewMs: previewed - t, totalMs: performance.now() - t }));
  }
  expect(app.texts()).toContain("10006");
}, 180000);
