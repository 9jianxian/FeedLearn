import { Text, View, Scroll } from "nsh";
import { TextView } from "nsh/base";
import { StateTags, inlineRow as row, small, safe, box, accent, ink } from "../../Ui";
import type { createReader } from "../../reader";

export function ArchiveDetail(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
      <Text style={{ ...small, numberOfLines: 1 }}>
        {r.archiveSelected()?.name + (r.archiveSelected()?.trail ? "   /   " + r.archiveSelected()?.trail : "")}
      </Text>
      <StateTags card={{ ...r.archiveSelected()!, archived: true }} />
      <Scroll testID="archive-scroll" style={{ flex: 1 }}>
        {r.archiveSelected()?.name.toLowerCase().endsWith(".txt") ? (
          <Text
            style={{
              userSelect: "text",
              fontSize: compact() ? 15 : 17,
              color: ink,
              lineHeight: compact() ? 25 : 30,
            }}
          >
            {r.archiveBody()}
          </Text>
        ) : (
          <TextView
            selectable
            markdown={r.archiveBody()}
            options={safe}
            styles={{
              root: { fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 29, color: ink },
              codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
              codeBlockCode: {
                color: "#eef0fb",
                fontSize: compact() ? 13 : 14,
                lineHeight: compact() ? 20 : 22,
              },
            }}
          />
        )}
      </Scroll>
      <View style={{ ...row, gap: 8, justifyContent: "flex-end" }}>
        <View
          testID="archive-back"
          role="button"
          accessibilityLabel="返回归档列表"
          onPress={r.backToArchives}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 12, borderRadius: 7, backgroundColor: "#eef3f0", cursor: "pointer" }}
        >
          <Text style={{ fontSize: compact() ? 13 : 14, color: "#36433f" }}>返回归档列表</Text>
        </View>
        <View
          testID="restore"
          role="button"
          accessibilityLabel="恢复到当前笔记"
          onPress={r.restoreArchived}
          hoverStyle={{ backgroundColor: "#104f45" }}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: compact() ? 11 : 14, borderRadius: 7, backgroundColor: accent, cursor: "pointer" }}
        >
          <Text style={{ color: "#ffffff", fontSize: compact() ? 13 : 14, fontWeight: "600" }}>
            恢复到当前笔记
          </Text>
        </View>
      </View>
    </View>
  );
}
