import { expect, test } from "nsh/test";
import { Notebook } from "feedlearn-native";
import { dataDir } from "../fixture";

type Counts = {
  added: number;
  modified: number;
  unchanged: number;
  restored: number;
  toArchive: number;
  conflicts: number;
};
type Review = { revision: number; counts: Counts };

function read<T>(json: string): T {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
}

function mixed(file: number, changed: Set<number>) {
  const bodies = ["短句", "~~~js\nconst x = 1;\n~~~", "|甲|乙|\n|---|---|\n|1|2|", "一段正文。".repeat(180)];
  const sections: string[] = [];
  for (let i = 0; i < 5000; i++) {
    const title = `笔记${file}第${i}节` + (i % 10 === 0 ? "中文长标题".repeat(20) : "");
    const body = changed.has(i) ? bodies[i % 4] + "\n本次更新补充了一段说明。" : bodies[i % 4];
    sections.push(`# ${title}\n${body}\n`);
  }
  return sections.join("\n");
}

test("update preview and commit for two 5000-card documents", () => {
  const db = new Notebook(dataDir);
  const times: { name: string; previewMs: number; commitMs: number }[] = [];
  const changed = new Set(Array.from({ length: 500 }, (_, i) => i * 10));
  for (let file = 1; file <= 2; file++) {
    const name = `合成笔记${file}.md`;
    const text = mixed(file, changed);
    const previewStart = performance.now();
    const preview = read<Review>(db.review(name, text, "[]"));
    const previewMs = performance.now() - previewStart;
    expect(preview.counts).toEqual({
      added: 0,
      modified: 500,
      unchanged: 4500,
      restored: 0,
      toArchive: 0,
      conflicts: 0,
    });
    const commitStart = performance.now();
    const current = read<number>(db.saveSelected(name, text, preview.revision, "[]", "[]"));
    const commitMs = performance.now() - commitStart;
    expect(current).toBeGreaterThan(6);
    times.push({ name, previewMs, commitMs });
  }
  const index = read<{ cards: unknown[] }>(db.index());
  expect(index.cards.length).toBe(10006);
  expect(read<number>(db.archiveCount())).toBe(0);
  console.log("UPDATE", JSON.stringify({ dataset: "mixed", documents: 2, cards: 10000, times }));
  console.log("BENCH_OK update 10000");
  db.dispose();
}, 180000);
