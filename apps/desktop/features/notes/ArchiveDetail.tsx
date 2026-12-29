import { displayTrail, tr } from "../i18n";
import { Text, View, Scroll } from "nsh";
import { NoteText } from "../reader/NoteText";
import { clickable, StateTags, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function ArchiveDetail(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
      <Text style={{ ...small(), numberOfLines: 1 }}>
        {r.archiveSelected()?.name + (r.archiveSelected()?.trail ? "   /   " + displayTrail(r.archiveSelected()) : "")}
      </Text>
      <StateTags card={{ ...r.archiveSelected()!, archived: true }} />
      <Scroll testID="archive-scroll" style={{ flex: 1 }}>
        {/\.(txt|pdf)$/i.test(r.archiveSelected()?.name ?? "") ? (
          <Text
            style={{
              userSelect: "text",
              fontSize: compact() ? 15 : 17,
              color: palette().ink,
              lineHeight: compact() ? 25 : 30,
            }}
          >
            {r.archiveBody()}
          </Text>
        ) : (
          <NoteText openWeb={r.openWeb}
            selectable
            markdown={r.archiveBody()}
            styles={{
              root: { fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 29, color: palette().ink },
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
      {r.restoreError()?<Text testID="archive-restore-error" style={{...small(),color:palette().danger,lineHeight:20}}>{r.restoreError()}</Text>:null}
      <View style={{ ...row, gap: 8, justifyContent: "flex-end" }}>
        <View
          testID="archive-back"
          role="button"
          accessibilityLabel={tr("返回归档列表")}
          onPress={r.backToArchives}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 12, borderRadius: 7, backgroundColor: palette().control, ...clickable }}
        >
          <Text style={{ fontSize: compact() ? 13 : 14, color: palette().body }}>{tr("返回归档列表")}</Text>
        </View>
        <View
          testID="restore"
          role="button"
          accessibilityLabel={tr("恢复到当前笔记")}
          onPress={r.restoreArchived}
          hoverStyle={{ backgroundColor: palette().fillHover }}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: compact() ? 11 : 14, borderRadius: 7, backgroundColor: palette().fill, ...clickable }}
        >
          <Text style={{ color: "#fff", fontSize: compact() ? 13 : 14, fontWeight: "600" }}>
            {tr("恢复到当前笔记")}</Text>
        </View>
      </View>
    </View>
  );
}
