import logo from "../../icon.svg";
import type { Tasks } from "../Tasks";
import { Workspace } from "../Workspace";
import { local,tr } from "../i18n";
import { Scroll, Text, View } from "nsh";
import { Application } from "nsh/desktop";
import { AboutPanel,DataTools,LogPanel,StoragePanel } from "../backup/DataTools";
import { DavPanel } from "../backup/TransferPanel";
import { Button, hint, palette, row } from "../../Ui";
import {catalog as pages} from "./catalog";
import { GeneralOptions } from "./GeneralOptions";
import { KeyOptions } from "../reader/ReadingTools";
import { ImageSettings } from "./ImageSettings";
import { NearbyLibraries } from "../backup/NearbyLibraries";
import type { DeviceSettings } from "./device";
import type { createReader } from "../../reader";
import { QuotaPanel } from "../reader/QuotaPanel";
import { ReadingOptions } from "./ReadingOptions";

type Reader = ReturnType<typeof createReader>;
const label = () => ({ color: palette().ink, fontSize: 14, fontWeight: "600" } as const);

function LibraryOptions(p: { r: Reader }) {
  const r = p.r;
  const storage = r.storage;
  const blocked = () => storage.busy() || r.transfer.busy() || r.imageCache.busy();
  return (
    <Scroll testID="data-scroll" style={{ flex: 1 }}>
      <View style={{gap:12,paddingBottom:24}}>
        <DataTools transfer={r.transfer} disabled={blocked()}/>
        <View style={{...row,paddingVertical:8}}>
          <View style={{flex:1,gap:4}}>
            <Text style={label()}>{local("同步阅读位置","Sync reading position")}</Text>
            <Text style={hint()}>{local("全文和 PDF 的阅读位置随知识库同步，续读时优先使用本机位置。","Sync text and PDF positions. Resume locally first.")}</Text>
          </View>
          <Button id="share-position" selected={r.activity.share()} label={r.activity.share()?local("已开启","On"):local("开启","Enable")} press={r.activity.enable}/>
        </View>
        <View style={{gap:8,paddingTop:12,borderTopWidth:1,borderColor:palette().line}}>
        <View style={row}>
          <Text style={{ ...label(), flex: 1 }}>{tr("当前知识库目录")}</Text>
          <Button id="portable-storage" label={tr("程序目录")} disabled={blocked()} press={() => storage.preset(true)} />
          <Button id="change-storage" label={storage.busy() ? tr("正在处理…") : tr("更改位置")} disabled={blocked()} press={storage.choose} />
        </View>
        <Text style={{ ...hint(), userSelect: "text" }}>{r.transfer.directory || tr("临时知识库")}</Text>
        </View>
        <NearbyLibraries storage={storage} disabled={blocked()}/>
        {r.imageCache.busy()?<Text style={hint()}>{tr("请先完成或取消图片缓存任务")}</Text>:null}
        {r.transfer.busy() ? <Text style={hint()}>{tr("请等待刷新和备份完成")}</Text> : null}
        {storage.choice() ? (
          <View style={{ padding: 16, backgroundColor: palette().raised, borderRadius: 8, gap: 12 }}>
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
        ) : null}
        {storage.error() ? <Text style={{ ...hint(), color: palette().danger, userSelect: "text" }}>{storage.error()}</Text> : null}
      </View>
    </Scroll>
  );
}

export function SettingsPanel(p: { r: Reader; device: DeviceSettings; tasks:Tasks }) {
  const r = p.r,d=r.transfer.dav;
  return (
    <Workspace device={p.device} settings tasks={p.tasks} group={tr("设置")} title={d.log.opened()?local("运行日志","Activity log"):d.preview()?local("恢复预览","Restore preview"):d.visible()?"WebDAV":pages().find(page=>page.id===r.settingsPage())?.label??""}
      entries={pages().map(page=>({id:"settings-"+page.id,title:page.label,icon:page.icon,
        active:r.settingsPage()===page.id,go:()=>r.settingsPage()===page.id&&(d.log.opened()||d.visible()||d.preview())?r.backSettings():r.openSettings(page.id)}))} back={r.backSettings}>
      <View style={{flex:1}}>
        {r.settingsPage() === "general" ? <GeneralOptions device={p.device} /> : null}
        {r.settingsPage() === "reading" ? <ReadingOptions r={r} /> : null}
        {r.settingsPage() === "keys" ? <Scroll style={{flex:1}}><KeyOptions controls={r.controls}/></Scroll> : null}
        {r.settingsPage() === "mix" ? <Scroll style={{ flex: 1 }}><QuotaPanel r={r} /></Scroll> : null}
        {r.settingsPage() === "images" ? <ImageSettings r={r} /> : null}
        {r.settingsPage()==="about"?(d.log.opened()?<LogPanel transfer={r.transfer} workspace/>:<AboutPanel logo={logo} transfer={r.transfer} disabled={r.transfer.locked()}/>):null}
        {r.settingsPage()==="space"||r.settingsPage()==="data"?
          d.visible()||d.preview()?<DavPanel transfer={r.transfer}/>:r.settingsPage()==="space"?<StoragePanel transfer={r.transfer}/>:<LibraryOptions r={r}/>:null}
      </View>
    </Workspace>
  );
}
