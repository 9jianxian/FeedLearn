import { tr } from "../i18n";
import { computed, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Review } from "../../reader";
import { read } from "../native";
import { createTask } from "../task";

type Rules = { pages: string; length: number; sentences: boolean };
export type PdfReport = {
  pages: number; grouped?: boolean; lopdf?:boolean; rules: Rules; warning: string; retained: number; contents?:number[];
  chapters: [number, number, string][]; empty: number[]; failed: number[]; columns: number[] };
type Result = { preview: Review | null; pdf: PdfReport };
type Progress = { done: number; total: number };
export const pdfLimit = 128 * 1024 * 1024;

export function createPdf(db: Notebook, guard: (action: () => void) => void,
  ready: (name: string, review: Review | null, pdf: PdfReport) => void, running: () => void) {
  const filename = signal("");
  const progress = signal<Progress>({ done: 0, total: 0 });
  const info = signal<PdfReport | null>(null);
  const pages = signal("");
  const length = signal("1100");
  const sentences = signal(true);
  const lopdf = signal(false);
  const warning = signal("");
  const selected = computed(() => {
    const items = new Set<number>();
    if (!pages().trim()) return items;
    for (const range of pages().split(/[,，]/)) {
      const match = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(range);
      if (!match) return null;
      const first = Number(match[1]), last = Number(match[2] ?? match[1]);
      if (first < 1 || first > last || last > (info()?.pages ?? 0)) return null;
      for (let i = first; i <= last; i++) items.add(i);
    }
    return items;
  });
  function toggle(first: number, last: number) {
    const items = new Set(selected() ?? []);
    let remove = true;
    for (let n = first; n <= last; n++) if (!items.has(n)) remove = false;
    for (let n = first; n <= last; n++) remove ? items.delete(n) : items.add(n);
    setRange(items);
  }
  function excludeSkipped() {
    const report = info();
    const current = selected();
    if (!report || !current) return;
    const items = current.size ? new Set(current) : new Set(Array.from({ length: report.pages }, (_, i) => i + 1));
    for (const page of [...report.empty, ...report.failed]) items.delete(page);
    if (!items.size) return warning.set(tr("所选范围没有可读取的页面。"));
    setRange(items);
  }
  function setRange(items: Set<number>) {
    const ranges: string[] = [];
    for (let n = 1; n <= (info()?.pages ?? 0); n++) {
      if (!items.has(n)) continue;
      const from = n;
      while (items.has(n + 1)) n++;
      ranges.push(n === from ? String(n) : from + "-" + n);
    }
    pages.set(ranges.join(","));
    warning.set("");
  }
  function reset(rules: Rules = { pages: "", length: 1100, sentences: true }) {
    lopdf.set(rules===info()?.rules && !!info()?.lopdf);
    pages.set(rules.pages);
    length.set(String(rules.length));
    sentences.set(rules.sentences);
    warning.set("");
  }
  const task = createTask<Result>({
    guard, interval: 90,
    poll() {
      const response = read<Result | Progress>(db.pollPdf());
      if ("preview" in response) return response;
      progress.set(response);
      return null;
    },
    done: ({ preview, pdf }) => {
      info.set(pdf);
      reset(pdf.rules);
      warning.set(pdf.warning);
      ready(filename(), preview, pdf);
    },
    cancel: () => db.cancelPdf(),
  });
  function start(name: string, bytes: Uint8Array) {
    filename.set(name);
    progress.set({ done: 0, total: 0 });
    task.run(() => read(db.startPdf(name, bytes)));
  }
  function apply() {
    const size = Number(length().trim());
    if (!selected() || pages().length > 1300) return warning.set(tr("请输入有效页码，如 1-5,8，范围不能超过文档总页数。"));
    if (!/^\d+$/.test(length().trim()) || size < 300 || size > 4000)
      return warning.set(tr("每张卡片的字数上限须为 300 到 4000 之间的整数。"));
    const rules: Rules = { pages: pages().trim(), length: size, sentences: sentences() };
    progress.set({ done: 0, total: 0 });
    running();
    task.run(() => read(db.configurePdf(JSON.stringify(rules),lopdf())));
  }
  function clear() {
    task.cancel();
    info.set(null);
  }
  return { start, clear, filename, progress, info, pages, length, sentences, selected, lopdf,
    warning, toggle, excludeSkipped, reset, apply };
}
