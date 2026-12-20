import { batch, computed, signal, Picker, openUrl } from "nsh";
import process from "process";
import { Notebook } from "feedlearn-native";

export type Card = {
  id: number;
  name: string;
  sample: boolean;
  rss: boolean;
  title: string;
  summary: string;
  trail: string;
  favorite: boolean;
  mastered: boolean;
  later: boolean;
  dismissed: boolean;
  lastRead: number | null;
};
type Shelf = { cards: Card[]; current: number | null };
// Compact bridge payload: documents [id,name,sample], cards
// [id,documentId,title,trail,flags,lastRead]. Flags: favorite=1, mastered=2, dismissed=4, later=8.
type IndexShelf = {
  documents: [number, string, boolean][];
  subscriptions: number[];
  cards: [number, number, string, string, number, number | null][];
  current: number | null;
};
type ReviewCounts = {
  added: number;
  modified: number;
  unchanged: number;
  restored: number;
  toArchive: number;
  conflicts: number;
};
export type ReviewItem = {
  index: number;
  title: string;
  trail: string;
  change: "added" | "modified" | "unchanged" | "restored" | "conflict";
  oldId: number | null;
  moved: boolean;
  resolved: boolean;
  inheritId: number | null;
  group: number | null;
};
type Candidate = {
  id: number;
  title: string;
  trail: string;
  favorite: boolean;
  mastered: boolean;
  dismissed: boolean;
  lastRead: number | null;
  archived: boolean;
};
type Review = {
  titles: string[];
  revision: number;
  counts: ReviewCounts;
  items: ReviewItem[];
  pendingArchives: (Candidate & { tentative: boolean })[];
  groups: { reason: string; candidates: Candidate[] }[];
};
type OldCardView = Candidate & { body: string };
type ReviewDetail = {
  new: { title: string; trail: string; body: string };
  old: OldCardView | null;
};
type FolderEntry = {
  relative: string;
  change: "added" | "changed" | "moved" | "unchanged" | "skipped" | "missing";
  reason: string;
  legacy: boolean;
  counts: ReviewCounts;
};
type FolderScan = { root: string; items: FolderEntry[] };
type Draft = { name: string; text: string; revision: number; titles: string[] };
type SearchRow = Pick<Card, "id" | "title" | "name" | "summary">;
type SearchPage = { page: number; total: number; pages: number; rows: SearchRow[] };
type FeedRules = { title: string; summary: string; content: string; length: number };
type Subscription = {
  rules: FeedRules | null;
  id: number; name: string; title: string; host: string; checked: number | null;
  enabled: boolean; error: string | null; count: number;
};
type NoteInfo = {
  id: number; revision: number; name: string; root: string | null; relative: string | null;
  active: number; archived: number; favorites: number;
};
type ImportInfo = { documents: number; cards: number; subscriptions: number; archived: number; favorites: number; current_cards: number };
type Refresh = { total: number; completed: number; added: number; failed: number };
export type Mode = "mixed" | "articles" | "notes" | "smart" | "later" | "feed" | "favorite" | "mastered" | "dismissed" | "history" | "file";
type Flag = "later" | "favorite" | "mastered" | "dismissed";

const read = <T>(json: string): T => {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
};
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

type DavResult = { ids?: string[]; uploaded?: string; preview?: ImportInfo };
type DavAccount = "save" | "load" | "forget";
type DavTask = "list" | "download" | "upload";

function createDav(db: Notebook, preview: (info: ImportInfo) => void, report: (text: string) => void) {
  const visible = signal(false), busy = signal(false), saved = signal(false);
  const address = signal(""), user = signal(""), password = signal("");
  const status = signal(""), error = signal("");
  const confirm = signal<"upload" | "save" | "forget" | "">("");
  const ids = signal<string[]>([]);
  let generation = 0;

  function clear() {
    generation++;
    address.set(""); user.set(""); password.set(""); saved.set(false);
    ids.set([]); confirm.set(""); error.set(""); status.set("");
    visible.set(false);
  }
  function edit(field: "address" | "user" | "password", value: string) {
    if (busy()) return;
    if (field !== "password") password.set("");
    ({ address, user, password })[field].set(value);
    saved.set(false); ids.set([]); status.set(""); error.set(""); confirm.set("");
  }
  const connection = () => JSON.stringify({
    address: address().trim(), user: user().trim(), password: password(), saved: saved(),
  });
  function account(action: DavAccount) {
    if (busy()) return;
    error.set(""); status.set(""); confirm.set("");
    try {
      const result = read<{ address: string; user: string } | null>(
        db.davAccount(action, action === "save" ? connection() : ""),
      );
      password.set(""); saved.set(action !== "forget");
      if (result) { address.set(result.address); user.set(result.user); ids.set([]); }
      if (action === "forget") { address.set(""); user.set(""); ids.set([]); }
      status.set(action === "forget" ? "已删除本机保存的连接" : action === "save" ? "已保存到 Windows 凭据管理器" : "已载入保存的连接");
    } catch (e) { error.set(reason(e)); }
  }
  function start(action: DavTask, id = "") {
    if (busy()) return;
    const token = generation;
    busy.set(true); error.set(""); confirm.set("");
    status.set(action === "list" ? "正在读取版本列表…" : action === "upload" ? "正在上传并回读校验…" : "正在下载并校验…");
    function failed(e: unknown) {
      busy.set(false); status.set("");
      if (token === generation) error.set(reason(e));
      else report(reason(e));
    }
    function poll() {
      try {
        const result = read<DavResult | null>(db.pollDav());
        if (!result) { setTimeout(poll, 200); return; }
        busy.set(false); status.set("");
        if (token !== generation) {
          if (result.preview) db.discardJson();
          if (result.uploaded) report("WebDAV 备份已上传并校验");
          return;
        }
        if (result.ids) {
          ids.set(result.ids);
          status.set(result.ids.length ? "共 " + result.ids.length + " 份备份" : "连接成功，目录中没有备份");
        } else if (result.uploaded) {
          ids.set([result.uploaded, ...ids()]);
          status.set("上传和回读校验成功");
        } else if (result.preview) preview(result.preview);
      } catch (e) { failed(e); }
    }
    try {
      read(db.startDav(action, connection(), id));
      setTimeout(poll, 120);
    } catch (e) { failed(e); }
  }
  return { visible, busy, saved, address, user, password, error, status, confirm, ids, clear, edit, account, start };
}

export function createReader(directory = process.dataDir ?? "") {
  const db = new Notebook(directory);
  function readIndex(): Shelf {
    // Startup needs identities and states for every card, but only the card on
    // screen needs its Markdown summary. Keep the rest out of the first frame.
    const index = read<IndexShelf>(db.index());
    const feeds = new Set(index.subscriptions);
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
          rss: feeds.has(documentId),
          title,
          summary: "",
          trail,
          favorite: (flags & 1) !== 0,
          mastered: (flags & 2) !== 0,
          later: (flags & 8) !== 0,
          dismissed: (flags & 4) !== 0,
          lastRead,
        };
      }),
    };
    return shelf;
  }
  let initial: Shelf;
  let initialArchiveCount = 0;
  let initialInterval = 0;
  let failure = "";
  try {
    initial = readIndex();
    const first =
      initial.cards.find((card) => card.id === initial.current && !card.dismissed) ??
      initial.cards.find((card) => !card.dismissed);
    if (first) first.summary = read<string>(db.summary(first.id));
    initialArchiveCount = read<number>(db.archiveCount());
    initialInterval = read<number>(db.refreshInterval());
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
  const message = signal("");
  const overlay = signal<
    "notes" | "transfer" | "feeds" | "folder" | "preview" | "detail" | "search" | "message" | "archive" | "archiveDetail" | ""
  >("");
  const imports = signal<NoteInfo[]>([]);
  const noteFilter = signal<"all" | "file" | "folder">("all");
  const noteQuery = signal("");
  const checkedNotes = signal(new Set<number>());
  const deleting = signal<NoteInfo[]>([]);
  const filteredNotes = computed(() => {
    const type = noteFilter();
    const text = noteQuery().trim().toLowerCase();
    return imports().filter(n => (type === "all" || (type === "folder") === !!n.root) &&
      (!text || (n.name + " " + (n.root ?? "") + " " + (n.relative ?? "")).toLowerCase().includes(text)));
  });
  const importInfo = signal<ImportInfo | null>(null);
  const removing = signal<Subscription | null>(null);
  const scheduleOpen = signal(false);
  const interval = signal(initialInterval);
  let autoTimer: number | undefined;
  let background = false;
  const subscriptions = signal<Subscription[]>([]);
  const editing = signal<Subscription | null>(null);
  const manual = signal(false);
  const titleField = signal("");
  const summaryField = signal("");
  const contentField = signal("");
  const excerptLength = signal("320");
  const settingsError = signal("");
  const address = signal("");
  const refreshStatus = signal("");
  const refreshing = signal(false);
  const dav = createDav(db, info => importInfo.set(info), text => flash(text));
  const article = signal<string | null>(null);
  let refreshTimer: number | undefined;
  const folderPath = signal("");
  const roots = signal<string[]>([]);
  const scanning = signal(false);
  const scan = signal<FolderScan | null>(null);
  const selectedFiles = signal(new Set<number>());
  const links = signal(new Set<number>());
  const folderItem = signal<number | null>(null);
  const reviewed = signal(new Map<number, { choices: Map<number, number | null>; counts: ReviewCounts }>());
  let scanTimer: number | undefined;
  const query = signal("");
  const page = signal<SearchPage | null>(null);
  const searching = signal(false);
  const results = computed(() => page()?.rows ?? []);
  let searchTimer: number | undefined;
  const session = signal(new Map<number, { rank: number; reason: string }>());
  const draft = signal<Draft | null>(null);
  const body = signal("");
  const shuffled = signal<Map<number, number> | null>(null);
  const review = signal<Review | null>(null);
  const decisions = signal<Map<number, number | null>>(new Map());
  const expandedReview = signal<number | null>(null);
  const reviewDetail = signal<ReviewDetail | null>(null);
  const pendingOpen = signal(false);
  const candidateQuery = signal("");
  const candidatePage = signal(0);
  const inspected = signal<OldCardView | null>(null);
  const notice = signal("");
  const archiveCount = signal(initialArchiveCount);
  const archives = signal<Card[]>([]);
  const archiveQuery = signal("");
  const archiveSource = signal("");
  const archiveSelected = signal<Card | null>(null);
  const archiveBody = signal("");
  let noticeTimer: number | undefined;
  const sources = computed(() => {
    const counts = new Map<string, number>();
    for (const card of cards()) if (!card.rss) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count }));
  });
  const visible = computed(() => {
    const filter = mode();
    const order = shuffled();
    const ranked = filter === "smart" || filter === "mixed" || filter === "articles" ? session() : null;
    const list = cards().filter((c) => {
      if (filter === "notes") return !c.rss && !c.dismissed;
      if (filter === "smart" || filter === "mixed" || filter === "articles") return !c.dismissed && !!ranked?.has(c.id);
      if (filter === "file") return c.name === source();
      if (filter === "feed") return !c.dismissed;
      if (filter === "history") return c.lastRead !== null;
      return c[filter];
    });
    if (ranked) list.sort((a, b) => ranked.get(a.id)!.rank - ranked.get(b.id)!.rank);
    else if (order) list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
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
  const recommendation = computed(() => session().get(current()?.id ?? -1)?.reason ?? "");
  const archiveSources = computed(() => {
    const counts = new Map<string, number>();
    for (const card of archives()) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count }));
  });
  const archiveResults = computed(() => {
    const q = archiveQuery().trim().toLowerCase();
    const source = archiveSource();
    return archives().filter(
      (card) =>
        (!source || card.name === source) &&
        (!q ||
          [card.title, card.trail, card.name, card.summary].some((value) =>
            value.toLowerCase().includes(q),
          )),
    );
  });
  function resetInspection() {
    inspected.set(null);
    candidatePage.set(0);
    candidateQuery.set("");
    pendingOpen.set(false);
  }
  function inspect(card: Candidate) {
    const data = draft();
    if (!data) return;
    if (inspected()?.id === card.id) {
      inspected.set(null);
      return;
    }
    guard(() => {
      const body = read<string>(db.reviewBody(data.name, data.revision, card.id));
      inspected.set({ ...card, body });
    });
  }
  function close() {
    if (overlay() === "feeds" && refreshing() && !background) stopRefresh();
    if (overlay() === "notes") {
      deleting.set([]);
      imports.set([]);
      checkedNotes.set(new Set());
      noteQuery.set("");
      noteFilter.set("all");
    }
    if (dav.visible()) dav.clear();
    if (importInfo()) db.discardJson();
    importInfo.set(null);
    removing.set(null);
    scheduleOpen.set(false);
    editing.set(null);
    article.set(null);
    if (overlay() === "search") {
      clearTimeout(searchTimer);
      db.cancelSearch();
      searching.set(false);
      page.set(null);
    }
    if (scan() || scanning()) resetFolder();
    if (draft()) db.discardPreview();
    resetInspection();
    overlay.set("");
    query.set("");
    draft.set(null);
    body.set("");
    review.set(null);
    decisions.set(new Map());
    expandedReview.set(null);
    reviewDetail.set(null);
    archives.set([]);
    archiveQuery.set("");
    archiveSource.set("");
    archiveSelected.set(null);
    archiveBody.set("");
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
  function flash(text: string) {
    notice.set(text);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.set(""), 4000);
  }
  function choiceJson(choices: Map<number, number | null>) {
    return JSON.stringify(
      Array.from(choices, ([index, oldId]) => ({ index, oldId })),
    );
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
  function pollSearch() {
    if (overlay() !== "search") return;
    guard(() => {
      const data = read<SearchPage | null>(db.pollSearch());
      if (!data) {
        searchTimer = setTimeout(pollSearch, 16);
        return;
      }
      batch(() => {
        page.set(data);
        searching.set(false);
      });
    });
  }
  function setQuery(text: string) {
    if (overlay() !== "search") return;
    clearTimeout(searchTimer);
    db.cancelSearch();
    query.set(text);
    page.set(null);
    searching.set(true);
    searchTimer = setTimeout(() => guard(() => {
      read(db.beginSearch(text));
      pollSearch();
    }), text ? 120 : 0);
  }
  function turnPage(delta: number) {
    const data = page();
    if (!data || searching() || data.page + delta < 0 || data.page + delta >= data.pages) return;
    guard(() => {
      searching.set(true);
      read(db.searchPage(data.page + delta));
      pollSearch();
    });
  }
  function search() {
    if (overlay()) return;
    overlay.set("search");
    setQuery("");
  }
  function choose(which: Mode, name = "", id: number | null = null) {
    let ranked = new Map<number, { rank: number; reason: string }>();
    if (which === "mixed" || which === "articles") {
      try {
        const ids = read<number[]>(db.streamIds(which === "mixed"));
        ranked = new Map(ids.map((id, rank) => [id, { rank, reason: "" }] as const));
      } catch (e) {
        notify(reason(e));
        return;
      }
    }
    if (which === "smart") {
      try {
        const rows = read<[number, string][]>(db.recommendations());
        ranked = new Map(rows.map(([id, reason], rank) => [id, { rank, reason }] as const));
      } catch (e) {
        notify(reason(e));
        return;
      }
    }
    batch(() => {
      close();
      session.set(ranked);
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
      article.set(c.rss ? read<string | null>(db.articleLink(c.id)) : null);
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
      previewNote(picked.name, text);
    } catch (e) {
      notify(reason(e));
    }
  }
  function previewNote(name: string, text: string) {
    if (overlay()) return;
    guard(() => {
      const preview = read<Review>(db.preview(name, text));
      batch(() => {
        draft.set({ name, text, titles: preview.titles, revision: preview.revision });
        review.set(preview);
        decisions.set(new Map());
        expandedReview.set(null);
        reviewDetail.set(null);
        overlay.set("preview");
      });
    });
  }
  function decide(index: number, oldId: number | null) {
    const data = draft();
    if (!data) return;
    guard(() => {
      const next = new Map(decisions());
      next.set(index, oldId);
      const updated = read<Review>(db.review(data.name, data.text, choiceJson(next)));
      if (updated.revision !== data.revision) throw new Error("笔记已发生变化，请重新预览。");
      batch(() => {
        resetInspection();
        decisions.set(next);
        review.set(updated);
        expandedReview.set(null);
        reviewDetail.set(null);
      });
    });
  }
  function openReviewDetail(index: number) {
    const data = draft();
    if (!data) return;
    if (expandedReview() === index) {
      closeReviewDetail();
      return;
    }
    guard(() => {
      const detail = read<ReviewDetail>(
        db.reviewDetail(data.name, data.text, index, choiceJson(decisions())),
      );
      batch(() => {
        reviewDetail.set(detail);
        expandedReview.set(index);
      });
    });
  }
  function closeReviewDetail() {
    resetInspection();
    expandedReview.set(null);
    reviewDetail.set(null);
  }
  function save() {
    const data = draft();
    if (!data) return;
    const before = review();
    const counts = before?.counts;
    try {
      if (!counts || counts.conflicts > 0) throw new Error("请先处理所有待确认章节");
      const file = folderItem();
      if (file !== null) {
        const next = new Map(reviewed());
        next.set(file, { choices: decisions(), counts });
        reviewed.set(next);
        selectedFiles.set(new Set(selectedFiles()).add(file));
        leaveFile();
        return;
      }
      const id = read<number>(
        db.save(data.name, data.text, data.revision, choiceJson(decisions())),
      );
      // A matched section can keep its id even when its body changes.
      const shelf = readIndex();
      resetCards(shelf.cards);
      archiveCount.set(read<number>(db.archiveCount()));
      const c = shelf.cards.find((card) => card.id === id);
      choose("file", c?.name ?? data.name, id);
      const restored = counts.restored ? `、恢复 ${counts.restored}` : "";
      flash(
        data.revision
          ? `已更新“${data.name}”：新增 ${counts.added}、修改 ${counts.modified}、归档 ${counts.toArchive}${restored}`
          : `已导入“${data.name}”的 ${counts.added} 张卡片`,
      );
    } catch (e) {
      const text = reason(e);
      notify(
        text.includes("请刷新后再试")
          ? "笔记已在预览后发生变化，请重新预览。"
          : text,
      );
    }
  }
  function resetFolder() {
    clearTimeout(scanTimer);
    db.cancelFolder();
    scanning.set(false);
    scan.set(null);
    folderItem.set(null);
    reviewed.set(new Map());
    selectedFiles.set(new Set());
    links.set(new Set());
  }
  function openFolders() {
    if (overlay()) return;
    guard(() => {
      roots.set(read<string[]>(db.folders()));
      folderPath.set("");
      overlay.set("folder");
    });
  }
  const available = computed(() => (scan()?.items ?? []).flatMap((item, index) =>
    item.change === "added" || item.change === "moved" ||
    (item.change === "changed" && (!item.counts.conflicts || reviewed().has(index))) ? [index] : []));
  const changeTotal = computed(() => (scan()?.items ?? []).filter((item) =>
    ["added", "changed", "moved"].includes(item.change)).length);
  function pollFolder() {
    if (!scanning()) return;
    guard(() => {
      const result = read<FolderScan | null | false>(db.pollFolder());
      if (result === null) {
        scanTimer = setTimeout(pollFolder, 80);
        return;
      }
      scanning.set(false);
      if (!result) return;
      folderPath.set(result.root);
      scan.set(result);
      selectedFiles.set(new Set(available()));
    });
  }
  function scanFolder(path: string) {
    guard(() => {
      resetFolder();
      read(db.scanFolder(path));
      scanning.set(true);
      pollFolder();
    });
  }
  function toggleFile(index: number, link = false) {
    const target = link ? links : selectedFiles;
    const next = new Set(target());
    if (next.has(index)) next.delete(index);
    else {
      if (link) {
        const name = scan()?.items[index].relative.split("/").pop()?.toLowerCase();
        for (const i of next) {
          if (scan()?.items[i].relative.split("/").pop()?.toLowerCase() === name) next.delete(i);
        }
        selectedFiles.set(new Set(selectedFiles()).add(index));
      }
      next.add(index);
    }
    target.set(next);
  }
  function reviewFile(index: number) {
    guard(() => {
      const file = read<{ name: string; text: string; preview: Review }>(db.folderDraft(index));
      const choices = reviewed().get(index)?.choices ?? new Map<number, number | null>();
      const preview = choices.size
        ? read<Review>(db.review(file.name, file.text, choiceJson(choices))) : file.preview;
      if (preview.revision !== file.preview.revision) throw new Error("请重新扫描");
      batch(() => {
        folderItem.set(index);
        draft.set({ name: file.name, text: file.text, titles: preview.titles, revision: preview.revision });
        review.set(preview);
        decisions.set(choices);
        overlay.set("preview");
      });
    });
  }
  function leaveFile() {
    db.discardPreview();
    batch(() => {
      resetInspection();
      draft.set(null);
      review.set(null);
      decisions.set(new Map());
      expandedReview.set(null);
      reviewDetail.set(null);
      folderItem.set(null);
      overlay.set("folder");
    });
  }
  function applyFolder() {
    if (!selectedFiles().size || !scan()) return;
    guard(() => {
      const selected = Array.from(selectedFiles(), (index) => ({
        index, link: links().has(index),
        decisions: Array.from(reviewed().get(index)?.choices ?? [], ([index, oldId]) => ({ index, oldId })),
      }));
      const id = read<number>(db.applyFolder(JSON.stringify(selected)));
      const shelf = readIndex();
      resetCards(shelf.cards);
      archiveCount.set(read<number>(db.archiveCount()));
      choose("feed", "", id);
      flash("已同步 " + selected.length + " 个文件，原文件保持不变");
    });
  }
  const folder = {
    open: openFolders, path: folderPath, roots, scanning, scan, start: scanFolder,
    reset: resetFolder, available, changeTotal, selected: selectedFiles, links, reviewed,
    toggle: toggleFile, review: reviewFile, apply: applyFolder,
    selectAll: () => selectedFiles.set(new Set(selectedFiles().size === available().length ? [] : available())),
  };
  function loadFeeds() {
    subscriptions.set(read<Subscription[]>(db.subscriptions()));
  }
  function openFeeds() {
    if (overlay()) return;
    guard(() => {
      loadFeeds();
      address.set("");
      if (!refreshing()) refreshStatus.set("");
      notice.set("");
      overlay.set("feeds");
    });
  }
  function feedAction(action: () => void) {
    if (refreshing()) return;
    try {
      action();
      loadFeeds();
    } catch (e) {
      refreshStatus.set(reason(e));
    }
  }
  function addFeed() {
    if (!address().trim()) return;
    feedAction(() => {
      read(db.subscribe(address().trim()));
      address.set("");
      refreshStatus.set(interval() ? "已添加，将自动获取内容" : "已添加，点击刷新获取内容");
      if (interval()) schedule(800);
    });
  }
  function editRules(item: Subscription) {
    if (refreshing()) return;
    const rules = item.rules;
    batch(() => {
      manual.set(rules !== null);
      titleField.set(rules?.title ?? "");
      summaryField.set(rules?.summary ?? "");
      contentField.set(rules?.content ?? "");
      excerptLength.set(String(rules?.length ?? 320));
      settingsError.set("");
      editing.set(item);
    });
  }
  function saveRules(fetch: boolean) {
    const source = editing();
    if (!source || refreshing() || (fetch && !source.enabled)) return;
    const length = Number(excerptLength().trim());
    if (manual() && (!/^\d+$/.test(excerptLength().trim()) || length < 1 || length > 800)) {
      settingsError.set("截取长度须为 1 到 800 的整数");
      return;
    }
    const rules = manual() ? {
      title: titleField().trim(), summary: summaryField().trim(), content: contentField().trim(), length,
    } : null;
    try {
      read(db.setFeedRules(source.id, JSON.stringify(rules)));
      loadFeeds();
      editing.set(null);
      refreshStatus.set("解析设置已保存，下次刷新此订阅时生效");
      if (fetch) refresh(source.id);
    } catch (e) {
      settingsError.set(reason(e));
    }
  }
  function enableFeed(source: Subscription) {
    feedAction(() => {
      read(db.setSubscription(source.id, !source.enabled));
      refreshStatus.set(source.enabled ? "已暂停，保留本地内容和标记" : "已恢复订阅");
      if (!source.enabled && interval()) schedule(800);
    });
  }
  function afterRemoval(names: Set<string>) {
    const previous = current()?.id;
    const shelf = readIndex();
    const remaining = new Set(shelf.cards.map(c => c.id));
    batch(() => {
      resetCards(shelf.cards);
      session.set(new Map(Array.from(session()).filter(([id]) => remaining.has(id))));
      if (shuffled()) shuffled.set(new Map(Array.from(shuffled()!).filter(([id]) => remaining.has(id))));
      if (mode() === "file" && names.has(source())) {
        mode.set("feed");
        source.set("");
      }
      selected.set(previous && remaining.has(previous) ? previous : shelf.current);
      archiveCount.set(read<number>(db.archiveCount()));
    });
    const c = current();
    if (c) ensureSummary(c);
    notice.set("");
  }
  function openNotes() {
    if (overlay()) return;
    guard(() => {
      imports.set(read<NoteInfo[]>(db.notes()));
      notice.set("");
      overlay.set("notes");
    });
  }
  function selectNote(id: number) {
    const next = new Set(checkedNotes());
    if (next.has(id)) next.delete(id); else next.add(id);
    checkedNotes.set(next);
  }
  function deleteNotes() {
    const list = deleting();
    if (!list.length || overlay() !== "notes") return;
    guard(() => {
      read(db.removeNotes(JSON.stringify(list)));
      afterRemoval(new Set(list.map(n => n.name)));
      batch(() => {
        imports.set(read<NoteInfo[]>(db.notes()));
        checkedNotes.set(new Set());
        deleting.set([]);
        noteQuery.set("");
        noteFilter.set("all");
      });
    });
  }
  const allChecked = computed(() => filteredNotes().length > 0 && filteredNotes().every(n => checkedNotes().has(n.id)));
  const notes = {
    open: openNotes, imports, query: noteQuery, filter: noteFilter, filtered: filteredNotes,
    checked: checkedNotes, select: selectNote, deleting, remove: deleteNotes, allChecked,
    toggleAll: () => {
      const next = new Set(checkedNotes());
      for (const n of filteredNotes()) {
        if (allChecked()) next.delete(n.id); else next.add(n.id);
      }
      checkedNotes.set(next);
    },
    confirm: () => deleting.set(imports().filter(n => checkedNotes().has(n.id))),
    read: (note: NoteInfo) => choose("file", note.name),
    archive: (name = "") => { close(); openArchives(name); },
    folders: () => { close(); openFolders(); },
    pick: () => { close(); void pick(); },
  };
  function removeFeed() {
    const item = removing();
    if (!item || refreshing()) return;
    removing.set(null);
    feedAction(() => {
      read(db.unsubscribe(item.id));
      afterRemoval(new Set([item.name]));
      refreshStatus.set("已退订，已清除该来源的文章、标记和解析设置");
    });
  }
  function schedule(delay = 60000, minutes = interval()) {
    clearTimeout(autoTimer);
    if (!minutes) return;
    autoTimer = setTimeout(() => {
      const panel = overlay();
      if (!refreshing() && !editing() && !removing() && !scheduleOpen() &&
          (panel === "" || panel === "feeds" || panel === "detail")) refresh(-1);
      schedule();
    }, delay);
  }
  function startSchedule() {
    // Do not subscribe the Reader component to the timer's reactive settings.
    if (initialInterval) schedule(1500, initialInterval);
    return () => {
      clearTimeout(autoTimer);
      clearTimeout(refreshTimer);
      db.stopRefresh();
    };
  }
  function changeInterval(minutes: number) {
    scheduleOpen.set(false);
    feedAction(() => {
      read(db.setRefreshInterval(minutes));
      interval.set(minutes);
      schedule(800);
      refreshStatus.set(minutes ? "已开启自动刷新，每 " + minutes + " 分钟更新" : "已关闭自动刷新");
    });
  }
  function reloadFeeds() {
    const old = current();
    const shelf = readIndex();
    batch(() => {
      resetCards(shelf.cards);
      if (old && mode() === "file" && old.rss) {
        source.set(shelf.cards.find(c => c.id === old.id)?.name ?? old.name);
      }
      if (old) selected.set(old.id);
    });
    const c = current();
    if (c) ensureSummary(c);
    loadFeeds();
  }
  function finishRefresh(status: string) {
    clearTimeout(refreshTimer);
    db.stopRefresh();
    refreshing.set(false);
    background = false;
    refreshStatus.set(status);
    try { reloadFeeds(); } catch (e) { refreshStatus.set(reason(e)); }
  }
  function stopRefresh() {
    finishRefresh("已停止，已完成的更新保留");
  }
  function pollRefresh() {
    if (!refreshing()) return;
    try {
      const p = read<Refresh>(db.pollRefresh());
      if (p.completed === p.total) {
        if (background && p.added && !overlay()) flash("订阅新增 " + p.added + " 篇 · 在订阅中查看");
        finishRefresh("刷新完成 · 新增 " + p.added + " 篇 · 失败 " + p.failed + " 个源");
        return;
      }
      refreshStatus.set("正在刷新 · 已完成 " + p.completed + " / " + p.total);
      refreshTimer = setTimeout(pollRefresh, 100);
    } catch (e) {
      finishRefresh(reason(e));
    }
  }
  function refresh(id = 0) {
    if (refreshing()) return;
    try {
      if (!read<boolean>(db.startRefresh(id))) return;
      background = id === -1;
      refreshing.set(true);
      pollRefresh();
    } catch (e) {
      refreshStatus.set(reason(e));
    }
  }
  async function openArticle() {
    const url = article();
    if (!url || overlay() !== "detail") return;
    try {
      if (!(await openUrl(url)).opened) notify("未能打开原文，可在详情中复制链接");
    } catch {
      notify("未能打开原文，可在详情中复制链接");
    }
  }
  const feeds = {
    startSchedule, interval, scheduleOpen, changeInterval, removing, removeFeed,
    open: openFeeds, subscriptions, address, status: refreshStatus, refreshing, add: addFeed,
    enable: enableFeed, refresh, stop: stopRefresh, article, openArticle,
    editing, editRules, saveRules, manual, titleField, summaryField, contentField, excerptLength, settingsError,
    source: (name: string) => choose("file", name),
  };
  function openArchives(filter = "") {
    if (overlay()) return;
    guard(() => {
      const list = read<Card[]>(db.archives());
      batch(() => {
        archives.set(list);
        archiveCount.set(list.length);
        archiveQuery.set("");
        archiveSource.set(filter);
        archiveSelected.set(null);
        archiveBody.set("");
        overlay.set("archive");
      });
    });
  }
  function openArchived(id: number) {
    const card = archives().find((item) => item.id === id);
    if (!card) return;
    guard(() => {
      const original = read<string>(db.archiveDetail(id));
      batch(() => {
        archiveSelected.set(card);
        archiveBody.set(original);
        overlay.set("archiveDetail");
      });
    });
  }
  function backToArchives() {
    archiveSelected.set(null);
    archiveBody.set("");
    overlay.set("archive");
  }
  function restoreArchived() {
    const card = archiveSelected();
    if (!card) return;
    guard(() => {
      const id = read<number>(db.restore(card.id));
      const shelf = readIndex();
      resetCards(shelf.cards);
      archiveCount.set(read<number>(db.archiveCount()));
      close();
      choose("file", card.name, id);
      flash(`已恢复“${card.title}”到“${card.name}”`);
    });
  }
  async function pickJson() {
    if (overlay() !== "transfer" || refreshing() || dav.busy()) return;
    try {
      const [file] = await Picker.pickFiles({
        multiple: false, maxSize: 64 * 1024 * 1024,
        filters: [{ name: "FeedLearn 迁移包", extensions: ["json"] }],
      });
      if (!file || overlay() !== "transfer") return;
      if (!file.file) throw new Error("请选择 64 MiB 以内的 JSON 迁移包");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.file.arrayBuffer());
      if (overlay() === "transfer") importInfo.set(read<ImportInfo>(db.previewJson(text)));
    } catch (e) { notify(reason(e)); }
  }
  function restoreJson() {
    if (!importInfo() || refreshing()) return;
    guard(() => {
      const path = read<string>(db.restoreJson());
      interval.set(0);
      schedule();
      const shelf = readIndex();
      batch(() => {
        resetCards(shelf.cards);
        mode.set("feed");
        source.set("");
        session.set(new Map());
        shuffled.set(null);
        selected.set(shelf.current);
        archiveCount.set(read<number>(db.archiveCount()));
        roots.set([]);
        folderPath.set("");
        subscriptions.set([]);
        refreshStatus.set("");
        address.set("");
        notice.set("");
      });
      const c = current();
      if (c) ensureSummary(c);
      notify("恢复完成，自动刷新已关闭。原知识库快照已保存至\n\n" + path);
    });
  }
  const storage = {
    choice: signal<{path: string; existing: boolean} | null>(null),
    busy: signal(false),
    error: signal(""),
    choose() {
      if (storage.busy()) return;
      storage.error.set("");
      storage.choice.set(null);
      storage.busy.set(true);
      function failed(e: unknown) {
        storage.error.set(reason(e));
        storage.busy.set(false);
      }
      function poll() {
        try {
          const result = read<{path: string; existing: boolean} | false | null>(db.storageChoice());
          if (result === null) { setTimeout(poll, 120); return; }
          storage.choice.set(result || null);
          storage.busy.set(false);
        } catch (e) { failed(e); }
      }
      try { read(db.chooseStorage()); poll(); } catch (e) { failed(e); }
    },
    confirm() {
      if (!storage.choice() || storage.busy()) return false;
      storage.busy.set(true);
      try {
        read(db.confirmStorage());
        return true;
      } catch (e) {
        storage.choice.set(null);
        storage.error.set(reason(e));
        storage.busy.set(false);
        return false;
      }
    },
  };
  const transfer = {
    directory: db.storagePath(),
    open: () => { if (!overlay()) overlay.set("transfer"); },
    info: importInfo, pick: pickJson, restore: restoreJson, dav,
    busy: () => refreshing() || dav.busy(),
    copy: () => guard(() => notify("已另存为独立知识库，当前库保持不变\n\n" + read<string>(db.saveImportCopy()))),
    cancel: () => { db.discardJson(); importInfo.set(null); },
    exportFile: () => guard(() => notify("已导出 JSON 迁移包，请妥善保管\n\n" + read<string>(db.exportJson()))),
    backup,
  };
  function backup() {
    guard(() => notify("已创建本地数据库快照\n\n" + read<string>(db.backup())));
  }
  function shuffle() {
    if (mode() === "smart" || mode() === "mixed" || mode() === "articles") return choose(mode());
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
    failure,
    storage,
    notes,
    feeds,
    folder,
    folderItem,
    leaveFile,
    cards,
    mode,
    source,
    overlay,
    visible,
    current,
    index,
    sources,
    results,
    recommendation,
    page,
    searching,
    setQuery,
    turnPage,
    query,
    message,
    draft,
    body,
    shuffled,
    review,
    decisions,
    expandedReview,
    reviewDetail,
    pendingOpen,
    candidateQuery,
    candidatePage,
    inspected,
    inspect,
    notice,
    archiveCount,
    archives,
    archiveSources,
    archiveResults,
    archiveQuery,
    archiveSource,
    archiveSelected,
    archiveBody,
    choose,
    move,
    toggle,
    openDetail,
    close,
    pick,
    previewNote,
    save,
    transfer,
    shuffle,
    search,
    decide,
    openReviewDetail,
    closeReviewDetail,
    openArchives,
    openArchived,
    backToArchives,
    restoreArchived,
  };
}
