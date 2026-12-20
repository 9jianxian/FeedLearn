import { Scroll, Text, View, windowSize, fontScale, colorScheme } from "nsh";
import { SchedulePanel } from "../../FeedPanel";
import { Button, box, hint, palette, row } from "../../Ui";
import { Icon, type Glyph } from "../../Art";
import { GeneralOptions } from "./GeneralOptions";
import type { DeviceSettings } from "./device";
import type { createReader } from "../../reader";
import { QuotaPanel } from "../reader/QuotaPanel";
import { defaults, maxSize, minSize } from "./appearance";

type Reader = ReturnType<typeof createReader>;
type SettingsPage = ReturnType<Reader["settingsPage"]>;
const pages: { id: SettingsPage; label: string; icon: Glyph }[] = [
  { id: "general", label: "通用", icon: "settings" },
  { id: "reading", label: "阅读排版", icon: "book" },
  { id: "mix", label: "混合阅读", icon: "shuffle" },
  { id: "refresh", label: "自动刷新", icon: "rss" },
  { id: "data", label: "数据管理", icon: "backup" },
];
const label = () => ({ color: palette().ink, fontSize: 14, fontWeight: "600" } as const);

function ReadingOptions(p: { r: Reader }) {
  const a = p.r.appearance;
  const options = (field: "spacing" | "paper", title: string, names: string[]) => (
    <View style={row}>
      <Text style={{ ...label(), width: 44 }}>{title}</Text>
      {names.map((name, index) => (
        <View testID={field + "-" + index} role="button" accessibilityLabel={name}
          onPress={() => void a.change({ [field]: index })}
          style={{ ...row, gap: 5, cursor: "pointer", justifyContent: "center", borderRadius: 7, height: 36,
            flex: 1, borderWidth: 1, borderColor: a.value()[field] === index ? palette().accent : palette().line,
            backgroundColor: a.value()[field] === index ? palette().tint : palette().surface }}>
          {field === "paper" ? <View style={{ width: 14, height: 14, backgroundColor: palette().paper[index],
            borderRadius: 7, borderColor: palette().border, borderWidth: 1 }} /> : null}
          <Text style={{ fontSize: 13, color: a.value()[field] === index ? palette().accent : palette().ink }}>{name}</Text>
        </View>
      ))}
      <Button id={field + "-reset"} label="重置" disabled={a.busy() || a.value()[field] === defaults[field]}
        press={() => void a.change({ [field]: defaults[field] })} />
    </View>
  );
  return (
    <Scroll testID="reading-options" style={{ flex: 1 }}>
      <View style={{ gap: 18, paddingVertical: 3 }}>
        <View style={{ backgroundColor: a.background(), padding: 19, gap: 8, borderRadius: 10, borderWidth: 1, borderColor: palette().line }}>
          <Text style={{ ...hint(), color: palette().accent }}>排版预览</Text>
          <Text testID="reading-preview" style={{ ...a.type(false), color: palette().ink }}>
            {"合上书，试着用自己的话讲一遍。\n哪些地方还说不清楚，就回到那里再读一次。"}
          </Text>
        </View>
        <View style={row}>
          <Text style={{ ...label(), width: 44 }}>字号</Text>
          <Button id="size-less" label="小 A" disabled={a.busy() || a.value().size <= minSize}
            press={() => void a.change({ size: a.value().size - 1 })} />
          <Text style={{ ...label(), flex: 1, textAlign: "center" }}>{a.value().size + " px"}</Text>
          <Button id="size-more" label="大 A" disabled={a.busy() || a.value().size >= maxSize}
            press={() => void a.change({ size: a.value().size + 1 })} />
          <Button id="size-reset" label="重置" disabled={a.busy() || a.value().size === defaults.size}
            press={() => void a.change({ size: defaults.size })} />
        </View>
        {options("spacing", "行距", ["紧凑", "标准", "宽松"])}
        {options("paper", "底色", colorScheme() === "dark" ? ["墨灰", "深棕", "松绿"] : ["白纸", "暖砂", "浅绿"])}
        <Text style={hint()}>更改自动保存在本机，应用于卡片和全文。小窗口会适当缩小字号，PDF 原页保持原样。</Text>
        {a.error() ? <Text style={{ ...hint(), color: palette().danger }}>{a.error()}</Text> : null}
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
        <Text style={label()}>当前知识库目录</Text>
        <Text style={{ ...hint(), userSelect: "text" }}>{r.transfer.directory || "临时知识库"}</Text>
        <View style={{ height: 1, backgroundColor: palette().line }} />
        <Text style={label()}>备份与迁移</Text>
        <Text style={hint()}>创建本地快照、导出或恢复迁移包，管理 WebDAV 连接。恢复后自动刷新会关闭，本机排版保持不变。</Text>
        <Button id="settings-backup" label="打开备份与迁移" press={() => jump(r.transfer.open)} />
        <Text style={label()}>按来源管理</Text>
        <Text style={hint()}>每个订阅可单独设置解析规则。重新导入 PDF 时可以调整该文件的页码与切分方式。</Text>
        <View style={row}>
          <Button id="settings-feeds" label="订阅管理" press={() => jump(r.feeds.open)} />
          <Button id="settings-notes" label="笔记管理" press={() => jump(r.notes.open)} />
        </View>
      </View>
    </Scroll>
  );
}

export function SettingsPanel(p: { r: Reader; device: DeviceSettings }) {
  const r = p.r;
  const narrow = () => windowSize().width < 755;
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <View style={{ width: narrow() ? 122 : fontScale() > 1.2 ? 192 : 178, backgroundColor: palette().side,
        borderRightWidth: 1, borderColor: palette().line, padding: narrow() ? 8 : 14, gap: 5 }}>
        <Text style={{ color: palette().ink, fontSize: 19, fontWeight: "700", marginLeft: 10,
          marginTop: 12, marginBottom: 20 }}>设置</Text>
        {pages.map(page => (
          <View role="button" testID={"settings-" + page.id} accessibilityLabel={page.label}
            onPress={() => r.openSettings(page.id)} hoverStyle={{ backgroundColor: palette().hover }}
            style={{ ...row, gap: narrow() ? 6 : 10, height: 42, paddingHorizontal: narrow() ? 7 : 11,
              cursor: "pointer", borderRadius: 8, backgroundColor: r.settingsPage() === page.id ? palette().tint : palette().side }}>
            <Icon name={page.icon} size={17} color={r.settingsPage() === page.id ? palette().accent : palette().muted} />
            <Text style={{ fontSize: 14, fontWeight: r.settingsPage() === page.id ? "600" : "400",
              color: r.settingsPage() === page.id ? palette().accent : palette().body }}>{page.label}</Text>
          </View>
        ))}
        <View style={{ flex: 1 }} />
        <Text style={{ ...hint(), margin: 8 }}>FeedLearn</Text>
      </View>
      <View style={{ flex: 1, padding: narrow() ? 16 : 26, gap: 18 }}>
        <View style={row}>
          <Text style={{ flex: 1, fontSize: 19, fontWeight: "600", color: palette().ink }}>
            {pages.find(page => page.id === r.settingsPage())?.label}
          </Text>
          <View role="button" onPress={r.close} testID="close" accessibilityLabel="关闭"
            hoverStyle={{ backgroundColor: palette().hover }} style={{ ...box, width: 32, height: 32, borderRadius: 8 }}>
            <Icon name="close" color={palette().muted} />
          </View>
        </View>
        {r.settingsPage() === "general" ? <GeneralOptions device={p.device} /> : null}
        {r.settingsPage() === "reading" ? <ReadingOptions r={r} /> : null}
        {r.settingsPage() === "mix" ? <Scroll style={{ flex: 1 }}><QuotaPanel r={r} /></Scroll> : null}
        {r.settingsPage() === "refresh" ? <SchedulePanel feeds={r.feeds} settings /> : null}
        {r.settingsPage() === "data" ? <LibraryOptions r={r} /> : null}
      </View>
    </View>
  );
}
