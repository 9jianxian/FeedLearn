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

// Keep a single offset per list for this reader session. A new filter starts at the top.
export function listPosition(){
  let y=0;
  return {
    start:()=>({y}),
    scroll:(event:{offset:{y:number}})=>{y=Math.max(0,event.offset.y);},
    reset:()=>{y=0;},
  };
}

export function selectionScope(visible:()=>number[],selected:()=>Set<number>){
  const within=computed(()=>visible().filter(id=>selected().has(id)));
  const outside=computed(()=>selected().size?selected().size-within().length:0);
  return {within,outside};
}
