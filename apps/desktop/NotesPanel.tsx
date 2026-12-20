import { tr } from "./features/i18n";
import { List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "./Art";
import { Button, hint, row, palette } from "./Ui";
import type { createReader } from "./reader";

type Notes = ReturnType<typeof createReader>["notes"];
type Note = ReturnType<Notes["imports"]>[number];
const title = (n: Note) => n.relative?.split("/").pop() || n.name;
const path = (n: Note) => n.root ? n.root + " / " + n.relative : tr("单文件导入");

function ConfirmRemoval(p: { notes: Notes }) {
  const n = p.notes;
  const sum = (key: "active" | "archived" | "favorites") => n.deleting().reduce((v, item) => v + item[key], 0);
  return (
    <View style={{ flex: 1, gap: 14 }}>
      <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>
        {tr("从知识库删除 ") + n.deleting().length + tr(" 份笔记？")}
      </Text>
      <Text style={hint()}>{sum("active") + tr(" 张卡片  ·  ") + sum("archived") + tr(" 张归档  ·  ") + sum("favorites") + tr(" 张收藏")}</Text>
      <Scroll style={{ flex: 1, backgroundColor: palette().raised, borderRadius: 7 }}>
        <View style={{ padding: 14, gap: 12 }}>
          {n.deleting().map(note => (
            <View style={{ gap: 3 }}>
              <Text style={{ color: palette().ink, fontSize: 14, fontWeight: "500" }}>{title(note)}</Text>
              <Text style={hint()}>{path(note)}</Text>
            </View>
          ))}
        </View>
      </Scroll>
      <Text style={{ ...hint(), color: palette().danger }}>{tr("相关卡片、标记和阅读记录将一并删除，无法撤销。硬盘上的原文件和已有备份会保留。")}</Text>
      <View style={row}>
        <View style={{ flex: 1 }} />
        <Button id="note-cancel" label={tr("取消")} press={() => n.deleting.set([])} />
        <Button id="note-confirm" label={tr("确认删除")} danger press={n.remove} />
      </View>
    </View>
  );
}

function LibraryList(p: { notes: Notes }) {
  const n = p.notes;
  const filter = (key: "all" | "file" | "folder", label: string) => (
    <View testID={"note-filter-" + key} role="button" onPress={() => n.filter.set(key)}
      style={{ paddingHorizontal: 10, height: 31, justifyContent: "center", cursor: "pointer",
        backgroundColor: n.filter() === key ? palette().tint : palette().surface, borderRadius: 6 }}>
      <Text style={{ fontSize: 13, color: n.filter() === key ? palette().accent : palette().muted, fontWeight: "500" }}>{label}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <View style={row}>
        <Button id="note-file" label={tr("导入文件")} primary press={n.pick} />
        <Button id="folders" label={tr("文件夹管理")} press={n.folders} />
        <View style={{ flex: 1 }} />
        <Button id="note-archives" label={tr("查看归档")} press={() => n.archive()} />
      </View>
      {n.imports().length ? (
        <View style={{ flex: 1, gap: 9 }}>
          <View style={{ ...row, height: 37, paddingHorizontal: 11, borderWidth: 1, borderColor: palette().line, borderRadius: 7 }}>
            <Icon name="search" color={palette().muted} size={16} />
            <Input testID="note-query" placeholder={tr("搜索文件名或路径")} value={n.query()}
              onChange={e => n.query.set(e.value)} style={{ flex: 1, height: 34, fontSize: 14, color: palette().ink }} />
          </View>
          <View style={{ ...row, gap: 4 }}>
            {filter("all", tr("全部"))}
            {filter("file", tr("单文件"))}
            {filter("folder", tr("文件夹"))}
            <Text style={{ ...hint(), flex: 1, textAlign: "right" }}>{n.filtered().length + tr(" 份笔记")}</Text>
          </View>
          {n.filtered().length ? (
            <List each={n.filtered()} style={{ flex: 1 }} estimatedItemSize={85}>
              {(item, i) => (
                <View style={{ ...row, height: 85, gap: 11, borderTopWidth: 1, borderColor: palette().line }}>
                  <View testID={"note-select-" + i()} role="button" accessibilityLabel={tr("选择 ") + item().name}
                    onPress={() => n.select(item().id)}
                    style={{ height: 56, width: 26, justifyContent: "center", alignItems: "center", cursor: "pointer" }}>
                    <View style={{ width: 17, height: 17, borderWidth: 1, borderRadius: 4, alignItems: "center", justifyContent: "center",
                      borderColor: n.checked().has(item().id) ? palette().accent : palette().faint,
                      backgroundColor: n.checked().has(item().id) ? palette().fill : palette().surface }}>
                      {n.checked().has(item().id) ? <Icon name="tick" color="#fff" size={14} /> : null}
                    </View>
                  </View>
                  <View role="button" testID={"note-read-" + i()} onPress={() => n.read(item())}
                    style={{ flex: 1, gap: 2, cursor: "pointer" }}>
                    <View style={row}>
                      <Icon name={item().root ? "folder" : "file"} color={palette().muted} size={15} />
                      <Text style={{ flex: 1, color: palette().ink, fontSize: 15, fontWeight: "600", numberOfLines: 1 }}>{title(item())}</Text>
                    </View>
                    <Text style={{ ...hint(), numberOfLines: 1 }}>{path(item())}</Text>
                    <Text style={hint()}>{item().active + tr(" 张卡片  ·  ") + item().favorites + tr(" 张收藏")}</Text>
                  </View>
                  {item().archived ? <Button id={"note-archive-" + i()} label={tr("归档 ") + item().archived} press={() => n.archive(item().name)} /> : null}
                  <Button id={"note-open-" + i()} label={tr("阅读")} press={() => n.read(item())} />
                  <View role="button" testID={"note-delete-" + i()} accessibilityLabel={tr("删除 ") + item().name}
                    onPress={() => n.deleting.set([item()])} hoverStyle={{ backgroundColor: palette().dangerBg }}
                    style={{ height: 34, width: 34, borderRadius: 6, alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                    <Icon name="trash" size={17} color={palette().danger} />
                  </View>
                </View>
              )}
            </List>
          ) : <View style={{ flex: 1, justifyContent: "center" }}><Text style={{ ...hint(), textAlign: "center" }}>{tr("没有匹配的笔记")}</Text></View>}
          <View style={{ ...row, paddingTop: 10, borderTopWidth: 1, borderColor: palette().line }}>
            <Button id="note-all" label={n.allChecked() ? tr("取消全选") : tr("全选结果")} disabled={!n.filtered().length} press={n.toggleAll} />
            <Text style={{ ...hint(), flex: 1 }}>{n.checked().size ? tr("已选 ") + n.checked().size + tr(" 份") : tr("仅管理导入的笔记")}</Text>
            <Button id="note-remove" label={tr("删除所选")} disabled={!n.checked().size} danger press={n.confirm} />
          </View>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 12 }}>
          <Icon name="library" color={palette().muted} size={30} />
          <Text style={{ color: palette().ink, fontWeight: "600", fontSize: 16 }}>{tr("还没有导入笔记")}</Text>
          <Text style={hint()}>{tr("可导入 Markdown、TXT 和文本型 PDF。文件夹批量导入支持 Markdown 和 TXT。")}</Text>
        </View>
      )}
    </View>
  );
}

export function NotesPanel(p: { notes: Notes }) {
  return <View style={{ flex: 1 }}>
    {p.notes.deleting().length ? <ConfirmRemoval notes={p.notes} /> : <LibraryList notes={p.notes} />}
  </View>;
}
