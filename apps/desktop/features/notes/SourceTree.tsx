import { computed, List, signal, Text, View, type ListRef } from "nsh";
import { Icon } from "../../Art";
import { inlineRow as row, palette, small, Tip } from "../../Ui";
import type { createReader } from "../../reader";
import { tr } from "../i18n";
import { noteTree, sourceTree, supportsOutline, type Folder, type Node } from "./outline";

type Reader = ReturnType<typeof createReader>;
type Row = {
  key: string; title: string; depth: number; branch: boolean; open: boolean;
  id?: number; count?: number; folder?: string; file?: string;
};

export function createOutline(r: Reader) {
  let list: ListRef | undefined;
  const reveal = signal<number | undefined>(undefined);
  const expanded = signal("");
  const folded = signal(new Set<string>());
  const folders = signal(new Set<string>());
  const root = computed(() => sourceTree(r.sources()));
  const name = computed(() => r.sources().some(s => s.name === expanded()) ? expanded() : "");
  const tree = computed(() => name() ? noteTree(r.cards(), name(), reveal()) : []);
  const rows = computed(() => {
    const result: Row[] = [];
    const visit = (nodes: Node[], depth: number) => {
      for (const node of nodes) {
        const branch = node.children.length > 0;
        const open = branch && !folded().has(node.key);
        result.push({ key: node.key, id: node.id, title: node.title, depth, branch, open });
        if (open) visit(node.children, depth + 1);
      }
    };
    const visitFolder = (parent: Folder, depth: number) => {
      for (const folder of parent.children.values()) {
        const open = folders().has(folder.path);
        result.push({ key: "dir-" + folder.path, folder: folder.path, title: folder.title, depth, branch: true, open });
        if (open) visitFolder(folder, depth + 1);
      }
      for (const source of parent.files) {
        const open = name() === source.name;
        result.push({ key: "doc-" + source.name, file: source.name,
          title: parent.path ? source.name.slice(parent.path.length + 1) : source.name, depth,
          count: source.count, branch: open || supportsOutline(source.name), open });
        if (open) visit(tree(), depth + 1);
      }
    };
    visitFolder(root(), 0);
    return result;
  });

  function toggle(item: Row) {
    if (item.folder) {
      const next = new Set(folders());
      if (item.open) next.delete(item.folder);
      else next.add(item.folder);
      folders.set(next);
      return;
    }
    if (item.file) {
      reveal.set(undefined);
      const selected = r.mode() === "file" && r.source() === item.file;
      expanded.set(item.branch && (!item.open || !selected) ? item.file : "");
      folded.set(new Set());
      if (!selected) r.choose("file", item.file);
      if (expanded()) {
        const index = rows().findIndex(s => s.key === item.key);
        if (index >= 0) list?.scrollToIndex({ index, animated: false });
      }
      return;
    }
    const next = new Set(folded());
    if (item.open) next.add(item.key);
    else next.delete(item.key);
    folded.set(next);
  }

  function jump(item: Row) {
    if (item.id === undefined) return toggle(item);
    const detail = r.overlay() === "detail";
    r.choose("file", name(), item.id, r.source() === name() && r.sequential());
    if (detail && r.current()?.id === item.id) r.openDetail();
  }
  function locate() {
    const card = r.current();
    if (!card || card.rss) return;
    reveal.set(card.dismissed ? card.id : undefined);
    const paths = new Set(folders());
    let parent = root();
    for (const part of card.name.split("/").slice(0, -1)) {
      const child = parent.children.get(part);
      if (!child) break;
      paths.add(child.path);
      parent = child;
    }
    folders.set(paths);
    expanded.set(card.name);
    // Reopen just the path to this card. Keep unrelated branches folded.
    const next = new Set(folded());
    function unfold(nodes: Node[]): boolean {
      for (const node of nodes) {
        if (node.id === card!.id) return true;
        if (unfold(node.children)) { next.delete(node.key); return true; }
      }
      return false;
    }
    unfold(tree());
    folded.set(next);
    // Wait for the virtual list to accept the expanded row count.
    setTimeout(() => {
      if (r.current()?.id !== card.id || name() !== card.name) return;
      const index = rows().findIndex(row => row.id === card.id);
      if (index >= 0) list?.scrollToIndex({index, animated: false, viewPosition: 0.5});
    }, 0);
  }
  const hasOpen = computed(() => rows().some(row => row.open));
  return { name, hasOpen, rows, jump, toggle, locate, bind: (node: ListRef | undefined) => { list = node; },
    collapse: () => { expanded.set(""); reveal.set(undefined); folders.set(new Set()); } };
}

export function SourceTree(p: { r: Reader; outline: ReturnType<typeof createOutline>; compact: () => boolean }) {
  const { r, outline, compact } = p;
  const current = (entry: Row) => entry.depth > 0 && entry.id !== undefined && r.current()?.id === entry.id;
  const active = (entry: Row) => entry.file
    ? r.mode() === "file" && r.source() === entry.file || r.current()?.name === entry.file
    : current(entry);
  function press(entry: Row) {
    outline.jump(entry);
  }
  return (
    <List testID="source-list" ref={node => outline.bind(node)} style={{ flex: 1 }}
      each={outline.rows()} estimatedItemSize={compact() ? 32 : 36}>
      {(item, i) => (
        <View style={{ ...row, height: compact() ? 32 : item().depth ? 34 : 38, borderRadius: 6,
          paddingLeft: 3 + Math.min(item().depth, 6) * (compact() ? 7 : 11),
          paddingRight: 7, gap: 2, backgroundColor: active(item()) ? palette().tint : palette().side }}>
          {item().branch && !item().file && !item().folder ? (
            <View role="button" testID={"toc-toggle-" + i()} accessibilityLabel={item().open ? tr("收起章节") : tr("展开章节")}
              style={{ width: 20, height: 30, alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              onPress={() => outline.toggle(item())} hoverStyle={{ backgroundColor: palette().control }}>
              <Icon name={item().open ? "down" : "right"} size={14} color={palette().muted} />
            </View>
          ) : null}
          <View testID={(item().folder ? "dir-" : item().file ? "source-" : "toc-") + i()} role="button"
            accessibilityLabel={item().file || item().folder || item().title} onPress={() => press(item())}
            tooltip={<Tip label={item().file || item().folder || item().title}/>}
            style={{ ...row, flex: 1, height: "100%", cursor: "pointer", gap: 5, borderRadius: 5 }}
            hoverStyle={{ backgroundColor: palette().control }}>
            {item().folder || item().file ? (
              <Icon name={!item().branch ? "file" : item().open ? "down" : "right"} color={palette().muted} size={15} />
            ) : !item().branch ? (
              <View style={{ width: 2, height: 15, marginHorizontal: 9, borderRadius: 1,
                backgroundColor: active(item()) ? palette().accent : palette().line }} />
            ) : null}
            {item().folder ? <Icon name="folder" size={15} color={palette().muted} /> : null}
            <Text style={{ flex: 1, numberOfLines: 1, fontSize: compact() ? 12 : item().depth ? 13 : 14,
              fontWeight: active(item()) || item().folder || (item().branch && !item().file) ? "600" : "400",
              color: active(item()) ? palette().accent : palette().body }}>
              {item().title}
            </Text>
            {current(item()) ? <View testID="toc-current-item" style={{ width: 6, height: 6, borderRadius: 3,
              backgroundColor: palette().accent }} /> : null}
            {item().file ? <Text style={small()}>{String(item().count)}</Text> : null}
          </View>
        </View>
      )}
    </List>
  );
}
