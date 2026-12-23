import type { Tasks } from "../Tasks";
import { Workspace } from "../Workspace";
import { local,tr } from "../i18n";
import { Scroll, Text, View } from "nsh";
import { Application } from "nsh/desktop";
import { DataTools,LogPanel } from "../backup/DataTools";
import { BackupActions, DavPanel } from "../backup/TransferPanel";
import { Button, hint, palette, row } from "../../Ui";
import { type Glyph } from "../../Art";
import { GeneralOptions } from "./GeneralOptions";
import { KeyOptions } from "../reader/ReadingTools";
import { ImageSettings } from "./ImageSettings";
import { NearbyLibraries } from "../backup/NearbyLibraries";
import type { DeviceSettings } from "./device";
import type { createReader } from "../../reader";
import { QuotaPanel } from "../reader/QuotaPanel";
import { ReadingOptions } from "./ReadingOptions";

type Reader = ReturnType<typeof createReader>;
type SettingsPage = ReturnType<Reader["settingsPage"]>;
const pages = (): { id: SettingsPage; label: string; icon: Glyph }[] => [
  { id: "general", label: tr("通用"), icon: "settings" },
  { id: "reading", label: tr("阅读排版"), icon: "book" },
  { id: "keys", label: tr("快捷键"), icon: "keys" },
  { id: "mix", label: tr("混合阅读"), icon: "shuffle" },
  { id: "images", label: tr("图片与缓存"), icon: "photos" },
  { id: "data", label: tr("数据管理"), icon: "backup" },
];
const label = () => ({ color: palette().ink, fontSize: 14, fontWeight: "600" } as const);

function LibraryOptions(p: { r: Reader }) {
  const r = p.r;
  const storage = r.storage;
  const blocked = () => storage.busy() || r.transfer.busy() || r.imageCache.busy();
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ gap: 16 }}>
        <View style={row}>
          <Text style={{ ...label(), flex: 1 }}>{tr("当前知识库目录")}</Text>
          <Button id="portable-storage" label={tr("程序目录")} disabled={blocked()} press={() => storage.preset(true)} />
          <Button id="change-storage" label={storage.busy() ? tr("正在处理…") : tr("更改位置")} disabled={blocked()} press={storage.choose} />
        </View>
        <Text style={{ ...hint(), userSelect: "text" }}>{r.transfer.directory || tr("临时知识库")}</Text>
        <BackupActions transfer={r.transfer} disabled={blocked()} />
        <DataTools transfer={r.transfer} disabled={blocked()}/>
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
      </View>
    </Scroll>
  );
}

export function SettingsPanel(p: { r: Reader; device: DeviceSettings; tasks:Tasks }) {
  const r = p.r;
  return (
    <Workspace tasks={p.tasks} group={tr("设置")} title={r.transfer.dav.log.opened()?local("运行日志","Activity log"):pages().find(page=>page.id===r.settingsPage())?.label??""}
      entries={pages().map(page=>({id:"settings-"+page.id,title:page.label,icon:page.icon,
        active:r.settingsPage()===page.id,go:()=>page.id==="data"&&r.transfer.dav.log.opened()?r.transfer.dav.log.opened.set(false):r.openSettings(page.id)}))} back={()=>r.transfer.dav.log.opened()?r.transfer.dav.log.opened.set(false):r.close()}>
      <View style={{flex:1}}>
        {r.settingsPage() === "general" ? <GeneralOptions device={p.device} /> : null}
        {r.settingsPage() === "reading" ? <ReadingOptions r={r} /> : null}
        {r.settingsPage() === "keys" ? <Scroll style={{flex:1}}><KeyOptions controls={r.controls}/></Scroll> : null}
        {r.settingsPage() === "mix" ? <Scroll style={{ flex: 1 }}><QuotaPanel r={r} /></Scroll> : null}
        {r.settingsPage() === "images" ? <ImageSettings r={r} /> : null}
        {r.settingsPage() === "data" ? r.transfer.dav.log.opened()?<LogPanel transfer={r.transfer} workspace/>:r.transfer.dav.visible() || r.transfer.dav.preview() ? <DavPanel transfer={r.transfer}/> : <LibraryOptions r={r} /> : null}
      </View>
    </Workspace>
  );
}
