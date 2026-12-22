import { tr } from "../i18n";
import { Scroll, Text, View, windowSize, fontScale, colorScheme } from "nsh";
import { Application } from "nsh/desktop";
import { SchedulePanel } from "../../FeedPanel";
import { Button, box, hint, palette, row } from "../../Ui";
import { Icon, type Glyph } from "../../Art";
import { GeneralOptions } from "./GeneralOptions";
import { KeyOptions } from "../reader/ReadingTools";
import { ImageSettings } from "./ImageSettings";
import { NearbyLibraries } from "../backup/NearbyLibraries";
import type { DeviceSettings } from "./device";
import type { createReader } from "../../reader";
import { QuotaPanel } from "../reader/QuotaPanel";
import { defaults, maxSize, minSize } from "./appearance";

type Reader = ReturnType<typeof createReader>;
type SettingsPage = ReturnType<Reader["settingsPage"]>;
const pages = (): { id: SettingsPage; label: string; icon: Glyph }[] => [
  { id: "general", label: tr("通用"), icon: "settings" },
  { id: "reading", label: tr("阅读排版"), icon: "book" },
  { id: "keys", label: tr("快捷键"), icon: "check" },
  { id: "mix", label: tr("混合阅读"), icon: "shuffle" },
  { id: "refresh", label: tr("自动刷新"), icon: "rss" },
  { id: "images", label: tr("图片与缓存"), icon: "photos" },
  { id: "data", label: tr("数据管理"), icon: "backup" },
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
      <Button id={field + "-reset"} label={tr("重置")} disabled={a.busy() || a.value()[field] === defaults[field]}
        press={() => void a.change({ [field]: defaults[field] })} />
    </View>
  );
  return (
    <Scroll testID="reading-options" style={{ flex: 1 }}>
      <View style={{ gap: 18, paddingVertical: 3 }}>
        <View style={{...row,flexWrap:"wrap"}}>
          <Text style={label()}>{tr("正文宽度")}</Text>
          {[680,800,960,1200].map(n=><Button id={"width-"+n} label={n+" px"} primary={p.r.controls.width()===n} press={()=>p.r.controls.setWidth(n)}/>)}
        </View>
        <View style={{ backgroundColor: a.background(), padding: 19, gap: 8, borderRadius: 10, borderWidth: 1, borderColor: palette().line }}>
          <Text style={{ ...hint(), color: palette().accent }}>{tr("排版预览")}</Text>
          <Text testID="reading-preview" style={{ ...a.type(false), color: palette().ink }}>
            {tr("合上书，试着用自己的话讲一遍。\n哪些地方还说不清楚，就回到那里再读一次。")}
          </Text>
        </View>
        <View style={row}>
          <Text style={{ ...label(), width: 44 }}>{tr("字号")}</Text>
          <Button id="size-less" label={tr("小 A")} disabled={a.busy() || a.value().size <= minSize}
            press={() => void a.change({ size: a.value().size - 1 })} />
          <Text style={{ ...label(), flex: 1, textAlign: "center" }}>{a.value().size + " px"}</Text>
          <Button id="size-more" label={tr("大 A")} disabled={a.busy() || a.value().size >= maxSize}
            press={() => void a.change({ size: a.value().size + 1 })} />
          <Button id="size-reset" label={tr("重置")} disabled={a.busy() || a.value().size === defaults.size}
            press={() => void a.change({ size: defaults.size })} />
        </View>
        {options("spacing", tr("行距"), [tr("紧凑"), tr("标准"), tr("宽松")])}
        {options("paper", tr("底色"), colorScheme() === "dark" ? [tr("墨灰"), tr("深棕"), tr("松绿")] : [tr("白纸"), tr("暖砂"), tr("浅绿")])}
        <Text style={hint()}>{tr("更改自动保存在本机，应用于卡片和全文。小窗口会适当缩小字号，PDF 原页保持原样。")}</Text>
        {a.error() ? <Text style={{ ...hint(), color: palette().danger }}>{a.error()}</Text> : null}
      </View>
    </Scroll>
  );
}

function LibraryOptions(p: { r: Reader }) {
  const r = p.r;
  const storage = r.storage;
  const blocked = () => storage.busy() || r.transfer.busy() || r.imageCache.busy();
  function jump(open: () => void) {
    r.close();
    open();
  }
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ gap: 16 }}>
        <View style={row}>
          <Text style={{ ...label(), flex: 1 }}>{tr("当前知识库目录")}</Text>
          <Button id="portable-storage" label={tr("程序目录")} disabled={blocked()} press={() => storage.preset(true)} />
          <Button id="change-storage" label={storage.busy() ? tr("正在处理…") : tr("更改位置")} disabled={blocked()} press={storage.choose} />
        </View>
        <Text style={{ ...hint(), userSelect: "text" }}>{r.transfer.directory || tr("临时知识库")}</Text>
        <NearbyLibraries storage={storage} disabled={blocked()}/>
        {r.imageCache.busy()?<Text style={hint()}>{tr("请先完成或取消图片缓存任务")}</Text>:null}
        <View style={{ height: 1, backgroundColor: palette().line }} />
        {r.transfer.busy() ? <Text style={hint()}>{tr("请等待刷新和备份完成")}</Text> : null}
        {storage.choice() ? (
          <View style={{ padding: 14, backgroundColor: palette().raised, borderRadius: 9, gap: 12 }}>
            <Text style={label()}>{storage.choice()?.existing ? tr("打开已有知识库") : tr("复制当前知识库")}</Text>
            <Text style={{ ...hint(), userSelect: "text", color: palette().accent }}>{storage.choice()?.path}</Text>
            <Text style={hint()}>{storage.choice()?.existing
              ? tr("此位置已有知识库。确认后直接打开它，不合并或覆盖原库。")
              : tr("校验通过后将从新目录启动。原库、历史备份和原始笔记保留在原位置。")}</Text>
            <Text style={hint()}>{tr("位置会保存到程序旁的 FeedLearn-*.local 文件。升级时请保留它。")}</Text>
            <View style={row}>
              <Button id="cancel-storage" label={tr("取消")} press={storage.reset} />
              <Button id="switch-storage" disabled={blocked()} primary label={storage.choice()?.existing ? tr("打开并重启") : tr("迁移并重启")}
                press={() => { if (storage.confirm()) Application.restart(); }} />
            </View>
          </View>
        ) : <Text style={hint()}>{tr("选择专用文件夹，应用将在其中创建 library 子目录。也可以选择已有知识库。")}</Text>}
        {storage.error() ? <Text style={{ ...hint(), color: palette().danger, userSelect: "text" }}>{storage.error()}</Text> : null}
        <Text style={label()}>{tr("备份与迁移")}</Text>
        <Text style={hint()}>{tr("创建本地快照、导出或恢复迁移包，管理 WebDAV 连接。恢复后自动刷新会关闭，本机排版保持不变。")}</Text>
        <Button id="settings-backup" label={tr("打开备份与迁移")} press={() => jump(r.transfer.open)} />
        <Text style={label()}>{tr("按来源管理")}</Text>
        <Text style={hint()}>{tr("每个订阅可单独设置解析规则。重新导入 PDF 时可以调整该文件的页码与切分方式。")}</Text>
        <View style={row}>
          <Button id="settings-feeds" label={tr("订阅管理")} press={() => jump(r.feeds.open)} />
          <Button id="settings-notes" label={tr("笔记管理")} press={() => jump(r.notes.open)} />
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
          marginTop: 12, marginBottom: 20 }}>{tr("设置")}</Text>
        {pages().map(page => (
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
            {pages().find(page => page.id === r.settingsPage())?.label}
          </Text>
          <View role="button" onPress={r.close} testID="close" accessibilityLabel={tr("关闭")}
            hoverStyle={{ backgroundColor: palette().hover }} style={{ ...box, width: 32, height: 32, borderRadius: 8 }}>
            <Icon name="close" color={palette().muted} />
          </View>
        </View>
        {r.settingsPage() === "general" ? <GeneralOptions device={p.device} /> : null}
        {r.settingsPage() === "reading" ? <ReadingOptions r={r} /> : null}
        {r.settingsPage() === "keys" ? <Scroll style={{flex:1}}><KeyOptions controls={r.controls}/></Scroll> : null}
        {r.settingsPage() === "mix" ? <Scroll style={{ flex: 1 }}><QuotaPanel r={r} /></Scroll> : null}
        {r.settingsPage() === "refresh" ? <SchedulePanel feeds={r.feeds} settings /> : null}
        {r.settingsPage() === "images" ? <ImageSettings r={r} /> : null}
        {r.settingsPage() === "data" ? <LibraryOptions r={r} /> : null}
      </View>
    </View>
  );
}
