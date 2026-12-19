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
// Compact bridge payload: documents [id,name,sample], cards
// [id,documentId,title,trail,flags,lastRead]. Flags: favorite=1, mastered=2, dismissed=4.
type IndexShelf = {
  documents: [number, string, boolean][];
  cards: [number, number, string, string, number, number | null][];
  current: number | null;
};
type Draft = { name: string; text: string; revision: number; titles: string[] };
export type Mode = "feed" | "favorite" | "mastered" | "dismissed" | "history" | "file";
type Flag = "favorite" | "mastered" | "dismissed";

const read = <T>(json: string): T => {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
};
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createReader(directory = process.dataDir ?? "") {
  const db = new Notebook(directory);
  function readIndex(): Shelf {
    // Startup needs identities and states for every card, but only the card on
    // screen needs its Markdown summary. Keep the rest out of the first frame.
    const index = read<IndexShelf>(db.index());
    const documents = new Map(index.documents.map((document) => [document[0], document] as const));
    const shelf: Shelf = {
      current: index.current,
      cards: index.cards.map(([id, documentId, title, trail, flags, lastRead]) => {
        const document = documents.get(documentId);
        if (!document) throw new Error("笔记索引不完整");
        return {
          id,
          name: document[1],
          sample: document[2],
          title,
          summary: "",
          trail,
          favorite: (flags & 1) !== 0,
          mastered: (flags & 2) !== 0,
          dismissed: (flags & 4) !== 0,
          lastRead,
        };
      }),
    };
    return shelf;
  }
  let initial: Shelf;
  let failure = "";
  try {
    initial = readIndex();
    const first =
      initial.cards.find((card) => card.id === initial.current && !card.dismissed) ??
      initial.cards.find((card) => !card.dismissed);
    if (first) first.summary = read<string>(db.summary(first.id));
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
    initial = { cards: [], current: null };
  }
  const cards = signal<Card[]>(initial.cards);
  // Summaries for visited cards stay outside the index. Updating the card
  // array here would re-filter all 10,000 cards on every page turn.
  // Publish a new wrapper to notify the current card without copying every entry.
  const summaries = signal({ byId: new Map<number, string>() });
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
  const current = computed<Card | undefined>(() => {
    const card = visible()[index()];
    if (!card || card.summary) return card;
    const summary = summaries().byId.get(card.id);
    return summary === undefined ? card : { ...card, summary };
  });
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
      notify(reason(e));
    }
  }
  function resetCards(list: Card[]) {
    batch(() => {
      cards.set(list);
      summaries.set({ byId: new Map() });
    });
  }
  function ensureSummary(card: Card) {
    const { byId } = summaries();
    if (card.summary || byId.has(card.id)) return;
    byId.set(card.id, read<string>(db.summary(card.id)));
    summaries.set({ byId });
  }
  function loadSummaries() {
    if (cards().every((card) => card.summary)) return;
    resetCards(read<Shelf>(db.shelf()).cards);
  }
  function search() {
    if (overlay()) return;
    guard(() => {
      // Search deliberately covers summaries, so hydrate them only when asked.
      loadSummaries();
      overlay.set("search");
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
    if (c) {
      guard(() => {
        ensureSummary(c);
        read(db.mark(c.id, "resume", true));
      });
    }
  }
  function move(step: number) {
    if (overlay()) return;
    const n = visible().length;
    if (n < 2) return;
    const next = visible()[(index() + step + n) % n];
    guard(() => {
      batch(() => {
        ensureSummary(next);
        read(db.mark(next.id, "resume", true));
        selected.set(next.id);
      });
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
        const replacement = left[Math.min(pos, left.length - 1)];
        if (replacement) ensureSummary(replacement);
        selected.set(replacement?.id ?? null);
        const id = replacement?.id ?? null;
        if (id !== null) read(db.mark(id, "resume", true));
      }
    });
  }
  function openDetail() {
    const c = current();
    if (!c || overlay()) return;
    guard(() => {
      ensureSummary(c);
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
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(await picked.file.arrayBuffer());
      } catch {
        throw new Error("无法读取文本，请确认文件使用 UTF-8 编码");
      }
      const preview = read<Pick<Draft, "titles" | "revision">>(db.preview(picked.name, text));
      draft.set({ name: picked.name, text, ...preview });
      overlay.set("preview");
    } catch (e) {
      notify(reason(e));
    }
  }
  function save() {
    const data = draft();
    if (!data) return;
    guard(() => {
      const id = read<number>(db.save(data.name, data.text, data.revision));
      // A matched section can keep its id even when its body changes.
      const shelf = readIndex();
      resetCards(shelf.cards);
      const c = shelf.cards.find((card) => card.id === id);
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
    search,
  };
}
