import { tr } from "../i18n";
import { Text, View } from "nsh";
import { Dialog } from "nsh/base";
import { Icon } from "../../Art";
import { clickable, box, Button, hint, palette, row } from "../../Ui";
import type { DeviceSettings } from "./device";

export function ClosePrompt(p: { device: DeviceSettings }) {
  const d = p.device;
  return (
    <Dialog open={d.prompt()} onOpenChange={e => { if (!e.open) d.cancel(); }}
      style={{ ...box, cursor: "default", padding: 16 }} backdropStyle={{ backgroundColor: palette().dim }}>
      <View testID="close-prompt" style={{ width: "100%", maxWidth: 470, padding: 24, gap: 17,
        backgroundColor: palette().surface, borderRadius: 14 }}>
        <Text style={{ color: palette().ink, fontWeight: "600", fontSize: 19 }}>{tr("关闭 FeedLearn 窗口")}</Text>
        <Text style={{ ...hint(), fontSize: 14, lineHeight: 22 }}>{tr("最小化到系统托盘后，已开启的自动刷新会继续运行。点击托盘图标即可返回阅读。")}</Text>
        <View role="button" testID="close-remember" accessibilityLabel={tr("记住我的选择")}
          style={{ ...row, ...clickable, paddingVertical: 4 }}
          onPress={() => { if (!d.busy()) d.remember.set(!d.remember()); }}>
          <View style={{ ...box, width: 18, height: 18, borderRadius: 5, borderWidth: 1,
            backgroundColor: d.remember() ? palette().fill : palette().surface,
            borderColor: d.remember() ? palette().fill : palette().muted }}>
            {d.remember() ? <Icon name="tick" color="#fff" size={14} /> : null}
          </View>
          <Text style={{ color: palette().body, fontSize: 14 }}>{tr("记住我的选择")}</Text>
          <Text style={{ ...hint(), flex: 1 }}>{tr("可在设置的「通用」中修改")}</Text>
        </View>
        {d.error() ? <Text style={{ ...hint(), color: palette().danger }}>{d.error()}</Text> : null}
        <View style={{ ...row, flexWrap: "wrap" }}>
          <Button id="close-cancel" label={tr("取消")} disabled={d.busy()} press={d.cancel} />
          <View style={{ flex: 1 }} />
          <Button id="close-quit" label={tr("退出应用")} disabled={d.busy()} press={() => void d.decide("quit")} />
          <Button id="close-tray" label={tr("最小化到托盘")} primary disabled={d.busy()} press={() => void d.decide("tray")} />
        </View>
      </View>
    </Dialog>
  );
}
