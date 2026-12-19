import { List, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

type Folder = ReturnType<typeof createReader>["folder"];
const ink = "#20263c", accent = "#5145c7", muted = "#656c83";
const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
const hint = { color: muted, fontSize: 13, lineHeight: 19 } as const;
const button = { borderRadius: 9, paddingHorizontal: 13, height: 36, cursor: "pointer",
  alignItems: "center", justifyContent: "center", backgroundColor: "#eeecff" } as const;
const labels = {
  added: "新增", changed: "更新", moved: "移动", skipped: "跳过", missing: "缺失", unchanged: "未变",
};
export function FolderPanel(p: { folder: Folder }) {
  const f = p.folder;
  return (
    <View style={{ flex: 1, gap: 12 }}>
      {f.scanning() ? (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 16 }}>
          <Text style={{ color: ink, fontSize: 17 }}>正在准备文件夹预览…</Text>
          <Text style={hint}>只读扫描，确认前不会改动知识库。</Text>
          <View testID="folder-stop" role="button" onPress={f.reset} style={button}>
            <Text style={{ color: accent }}>取消扫描</Text>
          </View>
        </View>
      ) : !f.scan() ? (
        <View style={{ flex: 1, gap: 12 }}>
          <Text style={hint}>包含子目录中的 Markdown 和 TXT 文件。不会修改原文件，也不会自动删除失联笔记。</Text>
          <View testID="folder-browse" role="button" onPress={() => f.start("")}
            style={{ ...button, height: 44, backgroundColor: accent }}>
            <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "600" }}>选择本地文件夹</Text>
          </View>
          <View style={row}>
            <Input testID="folder-path" value={f.path()} onChange={(e) => f.path.set(e.value)}
              placeholder="或粘贴文件夹完整路径"
              style={{ flex: 1, height: 38, paddingHorizontal: 12, borderWidth: 1, borderColor: "#dfe1ec", borderRadius: 9, color: ink }} />
            <View testID="folder-start" role="button" onPress={() => {
              const path = f.path().trim().replace(/^"|"$/g, "");
              if (path) f.start(path);
            }} style={button}>
              <Text style={{ color: f.path().trim() ? accent : muted }}>扫描</Text>
            </View>
          </View>
          <Text style={{ color: ink, fontWeight: "600", marginTop: 6 }}>已添加的文件夹</Text>
          {!f.roots().length ? <Text style={hint}>首次确认导入后，可在这里手动重新扫描。</Text> : (
            <List each={f.roots()} style={{ flex: 1 }} estimatedItemSize={54}>
              {(root, i) => (
                <View testID={"rescan-" + i()} role="button" onPress={() => f.start(root())}
                  style={{ ...row, height: 54, cursor: "pointer", borderBottomWidth: 1, borderColor: "#ececf5" }}>
                  <Text style={{ ...hint, color: ink, flex: 1, numberOfLines: 2 }}>{root()}</Text>
                  <Text style={{ fontSize: 13, color: accent }}>重新扫描 ›</Text>
                </View>
              )}
            </List>
          )}
        </View>
      ) : (
        <View style={{ flex: 1, gap: 9 }}>
          <View style={row}>
            <Text style={{ ...hint, flex: 1, numberOfLines: 2 }}>{f.scan()?.root}</Text>
            <View role="button" testID="folder-back" onPress={f.reset} style={button}>
              <Text style={{ fontSize: 13, color: accent }}>返回</Text>
            </View>
          </View>
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Text style={{ color: ink, fontWeight: "600", fontSize: 14 }}>
              {(f.scan()?.items.length ?? 0) + " 项 · " + f.changeTotal() + " 项变更"}
            </Text>
            {f.available().length ? (
              <View role="button" testID="folder-all" onPress={f.selectAll} style={{ paddingVertical: 5, cursor: "pointer" }}>
                <Text style={{ fontSize: 13, color: accent }}>{f.selected().size === f.available().length ? "取消全选" : "全选可导入项"}</Text>
              </View>
            ) : null}
          </View>
          <Text style={hint}>缺失或读取失败的文件保留原卡。需要确认的章节请先查看差异。</Text>
          {!f.scan()?.items.length ? <Text style={hint}>文件夹为空</Text> : (
            <List each={f.scan()?.items ?? []} estimatedItemSize={68} style={{ flex: 1 }}>
              {(entry, i) => {
                const counts = () => f.reviewed().get(i())?.counts ?? entry().counts;
                const locked = () => !["added","changed","moved"].includes(entry().change) || !!counts().conflicts;
                return (
                  <View style={{ ...row, height: 68, borderBottomWidth: 1, borderColor: "#ececf5" }}>
                    <View testID={"folder-file-" + i()} role="button"
                      onPress={() => { if (!locked()) f.toggle(i()); }}
                      style={{ ...row, flex: 1, height: 64, cursor: locked() ? "default" : "pointer" }}>
                      <View style={{ width: 18, height: 18, borderRadius: 5, alignItems: "center", justifyContent: "center",
                        borderWidth: 1, borderColor: f.selected().has(i()) ? accent : "#d9dbe6",
                        backgroundColor: locked() ? "#ececf3" : f.selected().has(i()) ? accent : "#ffffff" }}>
                        <Text style={{ fontSize: 13, color: "#ffffff" }}>{f.selected().has(i()) ? "✓" : ""}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ fontSize: 14, color: ink, numberOfLines: 1 }}>{entry().relative}</Text>
                        <Text style={{ fontSize: 12, numberOfLines: 1, color: counts().conflicts ? "#a12820" : muted }}>
                          {counts().conflicts ? "待确认 " + counts().conflicts : f.links().has(i()) ? "关联原笔记，保留学习状态"
                            : entry().change === "changed" ? "新增 " + counts().added + " · 修改 " + counts().modified + " · 归档 " + counts().toArchive + " · 恢复 " + counts().restored
                            : entry().reason || counts().added + " 张卡片"}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 12, color: locked() ? muted : accent }}>{f.links().has(i()) ? "关联" : labels[entry().change]}</Text>
                    {entry().change === "changed" ? (
                      <View role="button" testID={"folder-review-" + i()} onPress={() => f.review(i())} style={button}>
                        <Text style={{ color: accent, fontSize: 13 }}>查看差异</Text>
                      </View>
                    ) : entry().legacy ? (
                      <View role="button" testID={"folder-link-" + i()} onPress={() => f.toggle(i(), true)} style={button}>
                        <Text style={{ color: accent, fontSize: 13 }}>{f.links().has(i()) ? "独立导入" : "关联旧笔记"}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              }}
            </List>
          )}
          <View style={{ ...row, justifyContent: "flex-end" }}>
            <Text style={{ ...hint, flex: 1 }}>{"已选 " + f.selected().size + " 个文件"}</Text>
            <View testID="folder-apply" role="button" onPress={f.apply}
              style={{ ...button, backgroundColor: f.selected().size ? accent : "#bbbcd2", height: 40 }}>
              <Text style={{ color: "#ffffff", fontWeight: "600" }}>确认同步</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
