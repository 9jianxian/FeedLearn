import { tr } from "../i18n";
import { Text, View, List } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { Button, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function SearchPanel(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 12 }}>
      <Input
        autoFocus
        testID="query"
        placeholder={tr("搜索标题、来源、章节路径和完整正文")}
        value={r.query()}
        onChange={(e) => r.setQuery(e.value)}
        style={{
          fontSize: compact() ? 14 : 16,
          paddingHorizontal: compact() ? 10 : 12,
          height: compact() ? 38 : 44,
          borderWidth: 1,
          borderColor: palette().line,
          borderRadius: 7,
          backgroundColor: palette().side,
          color: palette().ink,
        }}
      />
      <View style={{ ...row, gap: 12, height: 32 }}>
        <Text style={{ ...small(), flex: 1 }}>
          {r.searching() ? tr("正在搜索…") : (r.page()?.total ?? 0) + tr(" 张匹配的卡片")}
        </Text>
        {(r.page()?.pages ?? 0) > 1 ? (
          <View style={{ ...row, gap: 12 }}>
            <View role="button" testID="search-prev" onPress={() => r.turnPage(-1)}
              style={{ ...box, backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: r.page()?.page ? palette().accent : palette().muted }}>{tr("上一页")}</Text>
            </View>
            <Text style={small()}>{((r.page()?.page ?? 0) + 1) + " / " + r.page()?.pages}</Text>
            <View role="button" testID="search-next" onPress={() => r.turnPage(1)}
              style={{ ...box, backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: (r.page()?.page ?? 0) + 1 < (r.page()?.pages ?? 0) ? palette().accent : palette().muted }}>{tr("下一页")}</Text>
            </View>
          </View>
        ) : null}
      </View>
      {r.searching() ? <View style={{ flex: 1 }} /> : !r.results().length ? (
        <View style={{ ...box, flex: 1, gap: 8, cursor: "default" }}>
          <Icon name="search" color={palette().muted} size={26} />
          <Text style={small()}>{tr("试试更短的关键词，或到归档中查找")}</Text>
          <View style={row}>
            {r.query() ? <Button id="search-clear" label={tr("清除筛选")} press={() => r.setQuery("")} /> : null}
            {r.archiveCount() ? <Button id="search-archives" label={tr("查看归档")} press={() => {
              const q = r.query();
              r.close();
              r.openArchives();
              r.archiveQuery.set(q);
            }} /> : null}
          </View>
        </View>
      ) : (
        <List style={{ flex: 1 }} each={r.results()} estimatedItemSize={compact() ? 70 : 83}>
          {(item) => (
            <View role="button" testID={"hit-" + item().id}
              style={{ height: compact() ? 70 : 83, gap: compact() ? 3 : 5, cursor: "pointer",
                paddingHorizontal: 10, justifyContent: "center", borderRadius: 7 }}
              hoverStyle={{ backgroundColor: palette().control }}
              onPress={() => r.choose("file", item().name, item().id)}
            >
              <Text style={{ fontSize: compact() ? 13 : 15, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>{item().title}</Text>
              <Text style={{ ...small(), numberOfLines: 1 }}>{item().summary.replace(/\s+/g, " ")}</Text>
              <Text style={{ fontSize: 12, color: palette().accent, numberOfLines: 1 }}>{item().name}</Text>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
