import { computed, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import type { Card } from "../../reader";
import { read } from "../native";
import { createTask } from "../task";

type SearchRow = Pick<Card, "id" | "title" | "name" | "summary">;
type SearchPage = { page: number; total: number; pages: number; rows: SearchRow[] };

export function createSearch(db: Notebook, active: () => boolean, guard: (run: () => void) => void) {
  const query = signal("");
  const scope=signal("");
  const page = signal<SearchPage | null>(null);
  const results = computed(() => page()?.rows ?? []);
  const task = createTask<SearchPage>({
    guard, interval: 16,
    cancel: () => db.cancelSearch(),
    poll: () => read(db.pollSearch()),
    done: result => page.set(result),
  });
  function clear() {
    task.cancel();
    query.set("");
    scope.set("");
    page.set(null);
  }
  function setQuery(text: string) {
    if (!active()) return;
    task.cancel();
    query.set(text);
    page.set(null);
    task.run(() => read(db.beginSearch(text,scope())), text ? 120 : 0);
  }
  function turnPage(delta: number) {
    const data = page();
    if (!active() || !data || task.busy() || data.page + delta < 0 || data.page + delta >= data.pages) return;
    task.run(() => read(db.searchPage(data.page + delta)));
  }
  return { clear, view: { query, page, searching: task.busy, results, setQuery, turnPage,scope,
    filterSource:(value:string)=>{scope.set(value);setQuery(query());} } };
}
