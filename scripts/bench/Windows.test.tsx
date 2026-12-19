import { expect, open, test } from "nsh/test";

// Includes NSH agent wait time. The separate Walk scenario times the reader.
test("benchmark preloaded library", async () => {
  const started = performance.now();
  const app = await open("../App.tsx", { width: 1120, height: 800 });
  const opened = performance.now();
  console.log("PERF", JSON.stringify({ step: "open", ms: opened - started }));
  expect(app.texts()).toContain("10006");
  expect(app.texts()).toContain("笔记2第0节" + "中文长标题".repeat(20));

  const latencies: number[] = [];
  for (let i = 1; i <= 500; i++) {
    const t = performance.now();
    await app.keyboard.press("Down");
    latencies.push(performance.now() - t);
    if (i === 1 || i === 100 || i === 300 || i === 500) {
      expect(app.texts()).toContain(`笔记2第${i}节` + (i % 10 === 0 ? "中文长标题".repeat(20) : ""));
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
  console.log("BENCH_OK windows 500");
}, 180000);
