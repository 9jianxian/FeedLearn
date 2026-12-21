import { computed, List, signal, Text, View, type ListRef } from "nsh";
import { Icon } from "../../Art";
import { inlineRow as row, palette, small } from "../../Ui";
import type { createReader } from "../../reader";
import { tr } from "../i18n";
import { noteTree, supportsOutline, type Node } from "./outline";

type Reader = ReturnType<typeof createReader>;
type Row = {
  key: string; title: string; depth: number; branch: boolean; open: boolean;
  id?: number; count?: number;
};

export function createOutline(r: Reader) {
  const expanded = signal("");
  const folded = signal(new Set<string>());
  const name = computed(() => r.sources().some(s => s.name === expanded()) ? expanded() : "");
  const tree = computed(() => name() ? noteTree(r.cards(), name()) : []);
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
    for (const source of r.sources()) {
      const open = name() === source.name;
      result.push({ key: "doc-" + source.name, title: source.name, depth: 0,
        count: source.count, branch: supportsOutline(source.name), open });
      if (open) visit(tree(), 1);
    }
    return result;
  });

  function toggle(item: Row) {
    if (!item.depth) {
      const selected = r.mode() === "file" && r.source() === item.title;
      expanded.set(item.branch && (!item.open || !selected) ? item.title : "");
      folded.set(new Set());
      if (!selected) r.choose("file", item.title);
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
  return { name, rows, jump, toggle, collapse: () => expanded.set("") };
}

export function SourceTree(p: { r: Reader; outline: ReturnType<typeof createOutline>; compact: () => boolean }) {
  const { r, outline, compact } = p;
  let list: ListRef | undefined;
  const active = (entry: Row) => entry.depth
    ? r.current()?.id === entry.id && entry.id !== undefined
    : r.mode() === "file" && r.source() === entry.title;
  function press(entry: Row) {
    outline.jump(entry);
    if (entry.depth === 0 && entry.branch && !entry.open) {
      const index = outline.rows().findIndex(s => s.key === entry.key);
      if (index >= 0) list?.scrollToIndex({ index, animated: false });
    }
  }
  return (
    <List testID="source-list" ref={node => { list = node; }} style={{ flex: 1 }}
      each={outline.rows()} estimatedItemSize={compact() ? 32 : 36}>
      {(item, i) => (
        <View style={{ ...row, height: compact() ? 32 : item().depth ? 34 : 38, borderRadius: 6,
          paddingLeft: 3 + Math.min(item().depth, 6) * (compact() ? 7 : 11),
          paddingRight: 7, gap: 2, backgroundColor: active(item()) ? palette().tint : palette().side }}>
          {item().branch && item().depth > 0 ? (
            <View role="button" testID={"toc-toggle-" + i()} accessibilityLabel={item().open ? tr("收起章节") : tr("展开章节")}
              style={{ width: 20, height: 30, alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              onPress={() => outline.toggle(item())} hoverStyle={{ backgroundColor: palette().control }}>
              <Icon name={item().open ? "down" : "right"} size={14} color={palette().muted} />
            </View>
          ) : null}
          <View testID={(item().depth ? "toc-" : "source-") + i()} role="button"
            accessibilityLabel={item().title} onPress={() => press(item())}
            style={{ ...row, flex: 1, height: "100%", cursor: "pointer", gap: 5, borderRadius: 5 }}
            hoverStyle={{ backgroundColor: palette().control }}>
            {!item().depth ? (
              <Icon name={!item().branch ? "file" : item().open ? "down" : "right"} color={palette().muted} size={15} />
            ) : !item().branch ? (
              <View style={{ width: 2, height: 15, marginHorizontal: 9, borderRadius: 1,
                backgroundColor: active(item()) ? palette().accent : palette().line }} />
            ) : null}
            <Text style={{ flex: 1, numberOfLines: 1, fontSize: compact() ? 12 : item().depth ? 13 : 14,
              fontWeight: active(item()) || item().branch ? "600" : "400",
              color: active(item()) ? palette().accent : palette().body }}>
              {item().title}
            </Text>
            {!item().depth ? <Text style={small()}>{String(item().count)}</Text> : null}
          </View>
        </View>
      )}
    </List>
  );
}
