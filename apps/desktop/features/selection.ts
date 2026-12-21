import { computed, signal } from "nsh";

// Selection is keyed by stable ids, never by the visible list offset.
export function createSelection(ids: () => number[]) {
  const checked = signal(new Set<number>());
  const all = computed(() => ids().length > 0 && ids().every(id => checked().has(id)));
  function toggle(id: number) {
    const next = new Set(checked());
    if (next.has(id)) next.delete(id); else next.add(id);
    checked.set(next);
  }
  function toggleAll() {
    const next = new Set(checked());
    const remove = all();
    for (const id of ids()) {
      if (remove) next.delete(id); else next.add(id);
    }
    checked.set(next);
  }
  return { checked, all, toggle, toggleAll, clear: () => checked.set(new Set()) };
}
