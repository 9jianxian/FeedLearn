import { noteTree } from "./features/notes/outline";
import { test, expect } from "nsh/test";
import { pdfCardAt, pdfPages, pdfCodeSpans, pdfReadingTitle, pdfRuns, pdfSection } from "./features/reader/pdfFlow";

test("PDF indentation, wraps, blank lines and quoted code survive styling",async()=>{
  const input="    ’’’\n        示例\n    续行\n                下一段\n    ’’’\n\n    ## 说明";
  const runs=pdfRuns(input,"");
  expect(runs.length).toBe(1);
  const spans=pdfCodeSpans(runs[0].text);
  expect(spans[0].tone).toBe("quote");
  expect(spans[1].tone).toBe("comment");
  expect(spans.map(span=>span.text).join("")).toBe("’’’\n    示例\n续行\n            下一段\n’’’\n\n## 说明");
});

function page(id: number, part = "") {
  return { id, name: "example.pdf", trail: "PDF · 第 " + id + " 页" + part, dismissed: false, rss: false };
}

test("PDF page mapping respects split selections, shared pages and unimported gaps",()=>{
  const ranges=[page(1," · 1/2"),page(1," · 2/2"),{trail:"PDF · 第 3–6 页 · 章节"}, {trail:"PDF · 第 6-8 页"}];
  expect(pdfPages(ranges[2].trail)?.last).toBe(6);
  expect(pdfPages("PDF · 第 8–2 页")).toBe(undefined);
  expect(pdfCardAt(ranges,1,1)).toBe(1);
  expect(pdfCardAt(ranges,2,1)).toBe(-1);
  expect(pdfCardAt(ranges,4)).toBe(2);
  expect(pdfCardAt(ranges,6,3)).toBe(3);
  expect(pdfCardAt(ranges,7,2)).toBe(3);
  expect(pdfCardAt(ranges,9)).toBe(-1);
});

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

test("PDF code groups long Chinese wraps and a final fallback line without consuming prose", async () => {
  const lines = [
    "## 1、示例 ##",
    "    # Images 这里是保存示例图片的位置，可以自行选",
    "择合适的路径来存放图片。如果没有额外的配置，就会使用默认文件夹。",
    "    # Documents 这里保存学习文档。",
    "    # 作者 支持为每个作者指定各自的笔记目",
    "录和偏好的排版格式。",
  ];
  const result = pdfRuns(lines.join("\n"), "1、示例", true);
  expect(result.length).toBe(1);
  expect(result[0].kind).toBe("code");
  expect(result[0].text.includes("录和偏好")).toBe(true);
  const other = pdfRuns("    # Run 执行示例。\n    echo test\n这是普通说明。\n## 2. 新章 ##\n    # Next 示例", "");
  expect(other[0].kind).toBe("code");
  expect(other[1].kind).toBe("body");
  expect(other[2].kind).toBe("heading");
  expect(other[3].kind).toBe("code");
});

test("outline keeps repeated headings distinct, excludes hidden cards and nests old PDF numbers", async () => {
  const doc = "title.md";
  const a = { ...page(1), name: doc, title: "练习", trail: "教程 / 示例" };
  const md = noteTree([a, { ...a, id: 2 }, { ...a, id: 3, dismissed: true }, { ...a, id: 4, name: "other.md" }], doc);
  const leaves = md[0].children[0].children;
  expect(leaves.length).toBe(2);
  expect(leaves[0].id).toBe(1);
  expect(leaves[1].id).toBe(2);
  const pdf = noteTree([{ ...page(1), title: "5、工具" }, { ...page(2), title: "5.1 索引" }], page(1).name);
  expect(pdf[0].children[0].id).toBe(2);
});

test("PDF preserves paragraph spacing in the same selectable code block", async () => {
  const text = "    # Alpha 中文示例内容保存在这里，可以自行配\n置。\n\n    # Beta 说明\n\n\n    # Gamma 说明";
  const runs = pdfRuns(text, "");
  expect(runs.length).toBe(1);
  expect(runs[0].kind).toBe("code");
  expect(runs[0].text).toBe(text.replace(/^    /gm, ""));
  expect(pdfRuns("第一段。\n\n第二段。", "")[0].text).toBe("第一段。\n\n第二段。");
});
