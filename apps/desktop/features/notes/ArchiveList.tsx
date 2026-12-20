import { displayTrail, tr } from "../i18n";
import { Text, View, List } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { StateTags, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function ArchiveList(p: { r: ReturnType<typeof createReader>; compact: () => boolean; dismiss: () => void }) {
  const { r, compact, dismiss } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
      <Text style={{ fontSize: compact() ? 12 : 13, lineHeight: 20, color: palette().muted }}>
        {tr("归档保存更新后未匹配的旧卡和旧版本，不是“已隐藏”。归档正文与学习状态均保留，可搜索、查看和恢复。")}</Text>
      <Input
        testID="archive-query"
        placeholder={tr("搜索归档标题、来源和摘要")}
        value={r.archiveQuery()}
        onChange={(e) => r.archiveQuery.set(e.value)}
        style={{
          fontSize: compact() ? 14 : 16,
          paddingHorizontal: compact() ? 10 : 12,
          height: compact() ? 38 : 42,
          borderWidth: 1,
          borderColor: palette().line,
          borderRadius: 7,
          backgroundColor: palette().side,
          color: palette().ink,
        }}
      />
      <View style={{ ...row, flexWrap: "wrap", gap: 6 }}>
        <View
          testID="archive-source-all"
          role="button"
          accessibilityLabel={tr("全部来源")}
          onPress={() => r.archiveSource.set("")}
          style={{
            paddingHorizontal: 9,
            paddingVertical: 5,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: r.archiveSource() === "" ? palette().accent : palette().line,
            backgroundColor: r.archiveSource() === "" ? palette().successBg : palette().surface,
            cursor: "pointer",
          }}
        >
          <Text style={{ fontSize: compact() ? 12 : 13, color: r.archiveSource() === "" ? palette().accent : palette().body }}>
            {tr("全部 ") + r.archives().length}
          </Text>
        </View>
        {r.archiveSources().map((source, i) => (
          <View
            testID={"archive-source-" + i}
            role="button"
            accessibilityLabel={tr("筛选来源：") + source.name}
            onPress={() => r.archiveSource.set(source.name)}
            style={{
              maxWidth: compact() ? 190 : 270,
              paddingHorizontal: 9,
              paddingVertical: 5,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: r.archiveSource() === source.name ? palette().accent : palette().line,
              backgroundColor: r.archiveSource() === source.name ? palette().successBg : palette().surface,
              cursor: "pointer",
            }}
          >
            <Text
              style={{
                fontSize: compact() ? 12 : 13,
                color: r.archiveSource() === source.name ? palette().accent : palette().body,
                numberOfLines: 1,
              }}
            >
              {source.name + " " + source.count}
            </Text>
          </View>
        ))}
      </View>
      <Text style={small()}>{r.archiveResults().length + tr(" 张归档卡片")}</Text>
      {r.archives().length === 0 ? (
        <View testID="archive-empty" style={{ flex: 1, ...box, gap: 12, cursor: "default" }}>
          <Icon name="archive" size={34} color={palette().muted} />
          <Text style={{ fontSize: compact() ? 16 : 18, fontWeight: "600", color: palette().ink }}>
            {tr("还没有归档卡片")}</Text>
          <Text style={{ ...small(), textAlign: "center", lineHeight: 21 }}>
            {tr("更新后未匹配的旧卡会保存在这里，可查看原文或恢复。")}</Text>
        </View>
      ) : r.archiveResults().length === 0 ? (
        <View testID="archive-no-results" style={{ flex: 1, ...box, gap: 10, cursor: "default" }}>
          <Text style={{ fontSize: compact() ? 15 : 17, fontWeight: "600", color: palette().ink }}>
            {tr("没有匹配的归档卡片")}</Text>
          <Text style={small()}>{tr("可以换一个关键词或来源。")}</Text>
          <View
            testID="archive-clear"
            role="button"
            accessibilityLabel={tr("清除归档筛选")}
            onPress={() => {
              r.archiveQuery.set("");
              r.archiveSource.set("");
            }}
            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: palette().successBg, cursor: "pointer" }}
          >
            <Text style={{ color: palette().accent, fontSize: compact() ? 13 : 14 }}>{tr("清除筛选")}</Text>
          </View>
        </View>
      ) : (
        <List each={r.archiveResults()} style={{ flex: 1 }} estimatedItemSize={compact() ? 64 : 76}>
          {(item) => (
            <View
              testID={"archive-item-" + item().id}
              role="button"
              accessibilityLabel={tr("查看归档：") + item().title}
              onPress={() => r.openArchived(item().id)}
              hoverStyle={{ backgroundColor: palette().control }}
              style={{
                height: compact() ? 64 : 76,
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 6,
                justifyContent: "center",
                borderRadius: 8,
                cursor: "pointer",
              }}
            >
              <View style={{ ...row, gap: 8 }}>
                <Text style={{ flex: 1, fontSize: compact() ? 13 : 14, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>
                  {item().title}
                </Text>
                <Text style={small()}>{tr("查看 ›")}</Text>
              </View>
              <Text style={{ ...small(), fontSize: compact() ? 11 : 12, numberOfLines: 1 }}>
                {item().name + (item().trail ? "  /  " + displayTrail(item()) : "")}
              </Text>
              <StateTags card={item()} />
            </View>
          )}
        </List>
      )}
      <View style={{ ...row, justifyContent: "flex-end" }}>
        <View
          testID="archive-close"
          role="button"
          accessibilityLabel={tr("关闭归档管理")}
          onPress={dismiss}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 16, borderRadius: 7, backgroundColor: palette().control, cursor: "pointer" }}
        >
          <Text style={{ fontSize: compact() ? 13 : 14, color: palette().body }}>{tr("关闭")}</Text>
        </View>
      </View>
    </View>
  );
}
