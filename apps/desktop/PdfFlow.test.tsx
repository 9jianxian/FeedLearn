import { test, expect } from "nsh/test";
import { pdfReadingTitle, pdfRuns, pdfSection } from "./features/reader/pdfFlow";

function page(id: number, part = "") {
  return { id, name: "example.pdf", trail: "PDF · 第 " + id + " 页" + part, dismissed: false, rss: false };
}

test("PDF keeps Chinese fallback lines and continued prose inside one block", async () => {
  const start = ["## 5.1 示例 ##", "    '''", "    设备驱动", "程序的", "    运行需要相关配"].join("\n");
  const end = ["置和状态信息。", "    示例结束。", "    ’’’", "## 5.2 下一节 ##", "另一段正文"].join("\n");
  const section = pdfSection([page(1), page(2)], page(1), start, () => end);
  const runs = pdfRuns(section.text, "5.1 示例");
  expect(runs.length).toBe(1);
  expect(runs[0].kind).toBe("code");
  expect(runs[0].text.includes("相关配置和状态信息。")).toBe(true);
  expect(section.text.includes("5.2")).toBe(false);
  const second = pdfRuns(end, "");
  expect(second[0].kind).toBe("code");
  expect(second[1].kind).toBe("heading");
  expect(second[2].kind).toBe("body");
});

test("PDF limits joins to adjacent visible parts of the same document", async () => {
  const first = page(1);
  let reads = 0;
  for (const next of [page(3), { ...page(2), name: "other.pdf" }, { ...page(2), dismissed: true },
    page(2, " · 2/2"), { ...page(2), rss: true }]) {
    const result = pdfSection([first, next], first, "句子未完", () => { reads++; return "整"; });
    expect(result.text).toBe("句子未完");
  }
  pdfSection([first, page(2)], first, "已经结束。", () => { reads++; return "下一页"; });
  expect(reads).toBe(0);
  const parts = [page(1, " · 1/2"), { ...page(1, " · 2/2"), id: 2 }, { ...page(2), id: 3 }];
  const joined = pdfSection(parts, parts[0], "句子未", id => id === 2 ? "完" : "整。\n5.2 新节");
  expect(joined.text).toBe("句子未完整。");
  expect(joined.last).toBe(2);
  expect(pdfSection(parts, parts[0], "句子未", () => "完整。", 4).text).toBe("句子未完");
  expect(pdfRuns("# Literal", "")[0].text).toBe("# Literal");
});

test("PDF legacy continuation titles follow the last real heading without replacing saved chapters", async () => {
  const second = { ...page(2, " · 1/2"), title: "置与示例", summary: "置与示例\n    ’’’\n## 5.2 下一节 ##\n片段" };
  const third = { ...page(2, " · 2/2"), id: 3, title: "后续内容", summary: "后续内容" };
  const cards = [page(1), second, third];
  const body = (id: number) => id === 1 ? "# 5 目录 #\n## 5.1 本节 ##\n    '''\n    第一段配" : second.summary;
  expect(pdfReadingTitle(cards, second, body)).toBe("5.1 本节");
  expect(pdfReadingTitle(cards, third, body)).toBe("5.2 下一节");
  expect(pdfReadingTitle(cards, { ...second, title: "已有目录名" }, body)).toBe("已有目录名");
  expect(pdfReadingTitle([{ ...page(1), dismissed: true }, second], second, body)).toBe(second.title);
  expect(pdfReadingTitle(cards, { ...second, summary: "## 5.2 下一节 ##", title: "5.2 下一节" }, body)).toBe("5.2 下一节");
});
