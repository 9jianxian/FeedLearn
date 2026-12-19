import { batch, computed, signal, Picker } from "nsh";
import process from "process";
import { Notebook } from "feedlearn-native";

export type Card = {
  id: number;
  name: string;
  sample: boolean;
  title: string;
  summary: string;
  trail: string;
  favorite: boolean;
  mastered: boolean;
  dismissed: boolean;
  lastRead: number | null;
};
type Shelf = { cards: Card[]; current: number | null };
type Draft = { name: string; text: string; revision: number; titles: string[] };
export type Mode = "feed" | "favorite" | "mastered" | "dismissed" | "history" | "file";
type Flag = "favorite" | "mastered" | "dismissed";

const read = <T>(json: string): T => {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
};

export function createReader() {
  const db = new Notebook(process.dataDir ?? "");
  let initial: Shelf = { cards: [], current: null };
  let failure = "";
  try {
    initial = read<Shelf>(db.shelf());
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  }
  const cards = signal<Card[]>(initial.cards);
  const mode = signal<Mode>("feed");
  const source = signal("");
  const selected = signal<number | null>(initial.current);
  const message = signal(failure);
  const overlay = signal<"preview" | "detail" | "search" | "message" | "">(failure ? "message" : "");
  const query = signal("");
  const draft = signal<Draft | null>(null);
  const body = signal("");
  const shuffled = signal<Map<number, number> | null>(null);
  const sources = computed(() => {
    const counts = new Map<string, number>();
    for (const card of cards()) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count }));
  });
  const visible = computed(() => {
    const filter = mode();
    const order = shuffled();
    const list = cards().filter((c) => {
      if (filter === "file") return c.name === source();
      if (filter === "feed") return !c.dismissed;
      if (filter === "history") return c.lastRead !== null;
      return c[filter];
    });
    if (order) list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    else if (filter === "history") list.sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0));
    return list;
  });
  const positions = computed(() =>
    new Map(visible().map((card, i) => [card.id, i] as const)),
  );
  const index = computed(() => positions().get(selected() ?? -1) ?? 0);
  const current = computed<Card | undefined>(() => visible()[index()]);
  const results = computed(() => {
    const q = query().trim().toLowerCase();
    return cards().filter(
      (c) => !q || [c.title, c.trail, c.name, c.summary].some((s) => s.toLowerCase().includes(q)),
    );
  });
  function close() {
    overlay.set("");
    query.set("");
    draft.set(null);
    body.set("");
  }
  function notify(text: string) {
    close();
    message.set(text);
    overlay.set("message");
  }
  function guard(action: () => void) {
    try {
      action();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  }
  function load() {
    const shelf = read<Shelf>(db.shelf());
    batch(() => {
      cards.set(shelf.cards);
      selected.set(shelf.current);
      mode.set("feed");
      shuffled.set(null);
    });
  }
  function choose(which: Mode, name = "", id: number | null = null) {
    batch(() => {
      close();
      source.set(name);
      mode.set(which);
      selected.set(id);
      shuffled.set(null);
    });
    const c = current();
    if (c) guard(() => read(db.mark(c.id, "resume", true)));
  }
  function move(step: number) {
    if (overlay()) return;
    const n = visible().length;
    if (n < 2) return;
    const next = visible()[(index() + step + n) % n];
    guard(() => {
      read(db.mark(next.id, "resume", true));
      selected.set(next.id);
    });
  }
  function toggle(key: Flag) {
    const c = current();
    if (!c || overlay()) return;
    guard(() => {
      const pos = index();
      read(db.mark(c.id, key, !c[key]));
      const next = { ...c, [key]: !c[key] };
      cards.set(cards().map((item) => (item.id === c.id ? next : item)));
      const left = visible();
      if (!left.some((item) => item.id === c.id)) {
        selected.set(left[Math.min(pos, left.length - 1)]?.id ?? null);
        const id = selected();
        if (id !== null) read(db.mark(id, "resume", true));
      }
    });
  }
  function openDetail() {
    const c = current();
    if (!c || overlay()) return;
    guard(() => {
      body.set(read<string>(db.detail(c.id)));
      read(db.mark(c.id, "read", true));
      cards.set(
        cards().map((item) => (item.id === c.id ? { ...c, lastRead: Math.floor(Date.now() / 1000) } : item)),
      );
      selected.set(c.id);
      overlay.set("detail");
    });
  }
  async function pick() {
    if (overlay()) return;
    try {
      const [picked] = await Picker.pickFiles({
        multiple: false,
        maxSize: 5242880,
        filters: [{ name: "笔记", extensions: ["md", "markdown", "txt"] }],
      });
      if (!picked) return;
      if (!picked.file) throw new Error("文件过大，请选择不超过 5 MiB 的笔记");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await picked.file.arrayBuffer());
      const preview = read<Pick<Draft, "titles" | "revision">>(db.preview(picked.name, text));
      draft.set({ name: picked.name, text, ...preview });
      overlay.set("preview");
    } catch (e) {
      notify(e instanceof TypeError ? "无法读取文本，请确认文件使用 UTF-8 编码" : String(e));
    }
  }
  function save() {
    const data = draft();
    if (!data) return;
    guard(() => {
      const id = read<number>(db.save(data.name, data.text, data.revision));
      load();
      const c = cards().find((card) => card.id === id);
      choose("file", c?.name ?? data.name, id);
    });
  }
  function backup() {
    guard(() => notify("已创建本地数据库快照\n\n" + read<string>(db.backup())));
  }
  function shuffle() {
    if (shuffled()) {
      shuffled.set(null);
      return;
    }
    const order = new Map<number, number>();
    for (const c of cards()) order.set(c.id, Math.random());
    shuffled.set(order);
    move(1);
  }
  return {
    cards,
    mode,
    source,
    overlay,
    visible,
    current,
    index,
    sources,
    results,
    query,
    message,
    draft,
    body,
    shuffled,
    choose,
    move,
    toggle,
    openDetail,
    close,
    pick,
    save,
    backup,
    shuffle,
  };
}
