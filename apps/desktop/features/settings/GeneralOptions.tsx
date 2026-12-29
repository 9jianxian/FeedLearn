import { tr } from "../i18n";
import { Scroll, Text, View } from "nsh";
import { clickable, Button, box, focusRing, hint, palette, row } from "../../Ui";
import type { CloseAction, DeviceSettings, Scheme } from "./device";

const themes = (): { id: Scheme; name: string }[] => [
  { id: "light", name: tr("浅色") }, { id: "dark", name: tr("深色") }, { id: "system", name: tr("跟随系统") },
];
const actions = (): { id: CloseAction; name: string; caption: string }[] => [
  { id: "ask", name: tr("每次询问"), caption: tr("关闭前选择最小化或退出") },
  { id: "tray", name: tr("最小化到托盘"), caption: tr("保留阅读现场，继续自动刷新") },
  { id: "quit", name: tr("退出应用"), caption: tr("停止后台运行和自动刷新") },
];

function MiniPage(p: { dark: boolean }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: p.dark ? "#20272b" : "#ffffff" }}>
      <View style={{ width: "26%", paddingHorizontal: 4, paddingTop: 8, gap: 4, backgroundColor: p.dark ? "#131a1c" : "#e7eeeb" }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: p.dark ? "#508878" : "#8ec1b2" }} />
        <View style={{ height: 3, borderRadius: 2, backgroundColor: p.dark ? "#414c50" : "#c4d3cd" }} />
        <View style={{ height: 3, borderRadius: 2, backgroundColor: p.dark ? "#414c50" : "#c4d3cd" }} />
      </View>
      <View style={{ flex: 1, padding: 8, gap: 4 }}>
        <View style={{ height: 5, width: "64%", borderRadius: 2, backgroundColor: p.dark ? "#93dac1" : "#317666" }} />
        {(["100%", "85%", "48%"] as const).map(width => (
          <View style={{ height: 3, width, borderRadius: 2, backgroundColor: p.dark ? "#586467" : "#d1dbd6" }} />
        ))}
      </View>
    </View>
  );
}

export function GeneralOptions(p: { device: DeviceSettings }) {
  const d = p.device;
  return (
    <Scroll testID="general-options" style={{ flex: 1 }}>
      <View style={{ gap: 16 }}>
        <View style={row}>
          <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: palette().ink }}>{tr("界面语言")}</Text>
          <Button id="lang-zh" label="简体中文" selected={d.value().lang !== "en"} disabled={d.busy()} press={() => void d.save({ lang: "zh" })} />
          <Button id="lang-en" label="English" selected={d.value().lang === "en"} disabled={d.busy()} press={() => void d.save({ lang: "en" })} />
        </View>
        <Text style={{ fontSize: 15, fontWeight: "600", color: palette().ink }}>{tr("外观主题")}</Text>
        <View style={{ ...row, gap: 12 }}>
          {themes().map(t => (
            <View role="button" accessibilityLabel={t.name} testID={"theme-" + t.id}
              focusVisibleStyle={focusRing()} accessibilityState={{selected:d.value().scheme===t.id}}
              onPress={() => void d.save({ scheme: t.id })} style={{ flex: 1, gap: 8, ...clickable }}>
              <View style={{ height: 72, padding: 4, borderRadius: 12, borderWidth: 2,
                borderColor: d.value().scheme === t.id ? palette().accent : palette().line }}>
                <View style={{ flex: 1, flexDirection: "row", overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: palette().border }}>
                  {t.id !== "dark" ? <MiniPage dark={false} /> : null}
                  {t.id !== "light" ? <MiniPage dark /> : null}
                </View>
              </View>
              <Text style={{ fontSize: 13, textAlign: "center", fontWeight: "500",
                color: d.value().scheme === t.id ? palette().accent : palette().body }}>{t.name}</Text>
            </View>
          ))}
        </View>
        <View style={{ height: 1, backgroundColor: palette().line, marginVertical: 4 }} />
        <Text style={{ fontSize: 15, fontWeight: "600", color: palette().ink }}>{tr("关闭主窗口时")}</Text>
        <View style={{ gap: 4 }}>
          {actions().map(a => (
            <View role="button" accessibilityLabel={a.name} testID={"behavior-" + a.id}
              focusVisibleStyle={focusRing()} accessibilityState={{selected:d.value().close===a.id}}
              onPress={() => void d.save({ close: a.id })} hoverStyle={{ backgroundColor: palette().hover }}
              style={{ ...row, gap: 12, ...clickable, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 8,
                backgroundColor: d.value().close === a.id ? palette().raised : palette().surface }}>
              <View style={{ ...box, width: 16, height: 16, borderRadius: 8, borderWidth: 1,
                borderColor: d.value().close === a.id ? palette().accent : palette().faint }}>
                {d.value().close === a.id ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette().accent }} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 14, fontWeight: "500", color: palette().ink }}>{a.name}</Text>
                <Text style={hint()}>{a.caption}</Text>
              </View>
            </View>
          ))}
        </View>
        {d.error() ? <Text style={{ ...hint(), color: palette().danger }}>{d.error()}</Text> : null}
      </View>
    </Scroll>
  );
}
