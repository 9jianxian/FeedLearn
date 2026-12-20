import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Review } from "../../reader";
import { read } from "../native";
import { createTask } from "../task";

export type PdfReport = { pages: number; empty: number[]; failed: number[]; columns: number[] };
type Result = { preview: Review; pdf: PdfReport };
type Progress = { done: number; total: number };
export const pdfLimit = 32 * 1024 * 1024;

export function createPdf(db: Notebook, guard: (action: () => void) => void,
  ready: (name: string, review: Review, pdf: PdfReport) => void) {
  const filename = signal("");
  const progress = signal<Progress>({ done: 0, total: 0 });
  const task = createTask<Result>({
    guard, interval: 90,
    poll() {
      const response = read<Result | Progress>(db.pollPdf());
      if ("preview" in response) return response;
      progress.set(response);
      return null;
    },
    done: ({ preview, pdf }) => ready(filename(), preview, pdf),
    cancel: () => db.cancelPdf(),
  });
  function start(name: string, bytes: Uint8Array) {
    filename.set(name);
    progress.set({ done: 0, total: 0 });
    task.run(() => read(db.startPdf(name, bytes)));
  }
  return { start, cancel: task.cancel, filename, progress };
}
