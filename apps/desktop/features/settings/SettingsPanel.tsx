import { Scroll, Text, View } from "nsh";
import { SchedulePanel } from "../../FeedPanel";
import { Button, accent, hint, ink, line, muted, row } from "../../Ui";
import type { createReader } from "../../reader";
import { QuotaPanel } from "../reader/QuotaPanel";
import { defaults, maxSize, minSize, papers } from "./appearance";

type Reader = ReturnType<typeof createReader>;
type SettingsPage = ReturnType<Reader["settingsPage"]>;
const pages: { id: SettingsPage; label: string }[] = [
  { id: "reading", label: "阅读排版" }, { id: "mix", label: "混合阅读" },
  { id: "refresh", label: "自动刷新" }, { id: "data", label: "数据管理" },
];
const label = { color: ink, fontSize: 14, fontWeight: "600" } as const;

function ReadingOptions(p: { r: Reader }) {
  const a = p.r.appearance;
  const options = (field: "spacing" | "paper", title: string, names: string[]) => (
    <View style={row}>
      <Text style={{ ...label, width: 54 }}>{title}</Text>
      {names.map((name, index) => (
        <View testID={field + "-" + index} role="button" accessibilityLabel={name}
          onPress={() => void a.change({ [field]: index })}
          style={{ ...row, gap: 5, cursor: "pointer", justifyContent: "center", borderRadius: 7, height: 36,
            flex: 1, borderWidth: 1, borderColor: a.value()[field] === index ? accent : line,
            backgroundColor: a.value()[field] === index ? "#edf6f1" : "#ffffff" }}>
          {field === "paper" ? <View style={{ width: 14, height: 14, backgroundColor: papers[index],
            borderRadius: 7, borderColor: "#c9d5ce", borderWidth: 1 }} /> : null}
          <Text style={{ fontSize: 13, color: a.value()[field] === index ? accent : ink }}>{name}</Text>
        </View>
      ))}
      <Button id={field + "-reset"} label="重置" disabled={a.busy() || a.value()[field] === defaults[field]}
        press={() => void a.change({ [field]: defaults[field] })} />
    </View>
  );
  return (
    <Scroll testID="reading-options" style={{ flex: 1 }}>
      <View style={{ gap: 18, paddingVertical: 3 }}>
        <View style={{ backgroundColor: a.background(), padding: 19, gap: 8, borderRadius: 10, borderWidth: 1, borderColor: line }}>
          <Text style={{ ...hint, color: accent }}>排版预览</Text>
          <Text testID="reading-preview" style={{ ...a.type(false), color: ink }}>
            {"合上书，试着用自己的话讲一遍。\n哪些地方还说不清楚，就回到那里再读一次。"}
          </Text>
        </View>
        <View style={row}>
          <Text style={{ ...label, width: 54 }}>字号</Text>
          <Button id="size-less" label="小 A" disabled={a.busy() || a.value().size <= minSize}
            press={() => void a.change({ size: a.value().size - 1 })} />
          <Text style={{ ...label, flex: 1, textAlign: "center" }}>{a.value().size + " px"}</Text>
          <Button id="size-more" label="大 A" disabled={a.busy() || a.value().size >= maxSize}
            press={() => void a.change({ size: a.value().size + 1 })} />
          <Button id="size-reset" label="重置" disabled={a.busy() || a.value().size === defaults.size}
            press={() => void a.change({ size: defaults.size })} />
        </View>
        {options("spacing", "行距", ["紧凑", "标准", "宽松"])}
        {options("paper", "底色", ["白纸", "暖砂", "浅绿"])}
        <Text style={hint}>更改自动保存在本机，应用于卡片和全文。小窗口会适当缩小字号，PDF 原页保持原样。</Text>
        {a.error() ? <Text style={{ ...hint, color: "#a83228" }}>{a.error()}</Text> : null}
      </View>
    </Scroll>
  );
}

function LibraryOptions(p: { r: Reader }) {
  const r = p.r;
  function jump(open: () => void) {
    r.close();
    open();
  }
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ gap: 16 }}>
        <Text style={label}>当前知识库目录</Text>
        <Text style={{ ...hint, userSelect: "text" }}>{r.transfer.directory || "临时知识库"}</Text>
        <View style={{ height: 1, backgroundColor: line }} />
        <Text style={label}>备份与迁移</Text>
        <Text style={hint}>创建本地快照、导出或恢复迁移包，管理 WebDAV 连接。恢复后自动刷新会关闭，本机排版保持不变。</Text>
        <Button id="settings-backup" label="打开备份与迁移" press={() => jump(r.transfer.open)} />
        <Text style={label}>按来源管理</Text>
        <Text style={hint}>每个订阅可单独设置解析规则。重新导入 PDF 时可以调整该文件的页码与切分方式。</Text>
        <View style={row}>
          <Button id="settings-feeds" label="订阅管理" press={() => jump(r.feeds.open)} />
          <Button id="settings-notes" label="笔记管理" press={() => jump(r.notes.open)} />
        </View>
      </View>
    </Scroll>
  );
}

export function SettingsPanel(p: { r: Reader }) {
  const r = p.r;
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <View style={{ ...row, gap: 0, borderBottomWidth: 1, borderColor: line }}>
        {pages.map(page => (
          <View role="button" testID={"settings-" + page.id} accessibilityLabel={page.label}
            onPress={() => r.openSettings(page.id)}
            hoverStyle={{ backgroundColor: "#f5f7f5" }}
            style={{ flex: 1, height: 40, alignItems: "center", justifyContent: "center", cursor: "pointer",
              borderBottomWidth: 2, borderColor: r.settingsPage() === page.id ? accent : "#ffffff" }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: r.settingsPage() === page.id ? accent : muted }}>{page.label}</Text>
          </View>
        ))}
      </View>
      {r.settingsPage() === "reading" ? <ReadingOptions r={r} /> : null}
      {r.settingsPage() === "mix" ? <Scroll style={{ flex: 1 }}><QuotaPanel r={r} /></Scroll> : null}
      {r.settingsPage() === "refresh" ? <SchedulePanel feeds={r.feeds} settings /> : null}
      {r.settingsPage() === "data" ? <LibraryOptions r={r} /> : null}
    </View>
  );
}
