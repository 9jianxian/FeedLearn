import { local as t,tr } from "../i18n";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "../../reader";

import { Button, hint, row, palette } from "../../Ui";
type Transfer = ReturnType<typeof createReader>["transfer"];

export function DavPanel(p: { transfer: Transfer }) {
  const d = p.transfer.dav;
  const input = { flex: 1, height: 36, borderRadius: 7, borderWidth: 1, borderColor: palette().line,
    paddingHorizontal: 10, fontSize: 14, color: palette().ink } as const;
  const blocked = () => p.transfer.busy();
  return <View style={{flex:1}}>{d.preview()?<View style={{gap:16}}>
    <Text style={{fontSize:16,color:palette().ink}}>{d.summary()||tr("完整备份已通过校验")}</Text>
    <Text style={hint()}>{tr("{0} 份笔记 · {1} 张卡片",d.preview()?.[0]??0,d.preview()?.[1]??0)}</Text>
    <Text style={hint()}>{tr("恢复到新目录，原库保留。切换后自动刷新关闭，请重新配置 WebDAV。仅打开可信备份。")}</Text>
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="dav-discard" label={tr("取消")} press={d.discard}/>
      <Button id="dav-copy" label={tr("另存为独立库")} disabled={blocked()} press={()=>d.accept(false)}/>
      <Button id="dav-switch" label={d.phone?tr("切换知识库"):tr("打开并重启")} primary disabled={blocked()} press={()=>d.accept(true)}/>
    </View>
    {d.error()?<Text style={{...hint(),color:palette().danger,userSelect:"text"}}>{d.error()}</Text>:null}
  </View> : (
    <View style={{ flex: 1, gap: 12 }}>
      <Scroll style={{ flex: 1 }}>
        {d.confirm() ? (
          <View style={{ gap: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
              {d.confirm()==="delta"?t("开始增量同步？","Start incremental sync?"):d.confirm() === "upload" ? tr("上传当前知识库？") : d.confirm() === "save" ? tr("在本机保存此连接？") : tr("删除本机保存的连接？")}
            </Text>
            {d.confirm() !== "forget" ? <Text style={{ ...hint(), userSelect: "text" }}>{d.user().trim() + "  ·  " + d.address().trim()}</Text> : null}
            <Text style={{ ...hint(), fontSize: 14, lineHeight: 22 }}>
              {d.confirm()==="delta"?t("首次上传整个知识库，之后只传变化的数据块。服务端可读取笔记和附件，并保留旧块。远端更新会先预览。","First sync sends the whole library. Later syncs transfer changed blocks. The server can read and retain them. Preview remote changes first."):d.confirm() === "upload" ? tr("将上传完整 ZIP，包含笔记、记录、订阅地址、附件和图片缓存。服务端可读取内容，每次新增一个版本。")
                : d.confirm() === "save" ? d.phone ? tr("使用 Android 密钥库加密保存，不随备份上传。") : tr("连接信息通过当前 Windows 用户加密后写入本机数据库，替换之前的连接，不随备份上传。")
                  : d.confirm()==="forget"?tr("只删除此设备上 FeedLearn 保存的 WebDAV 连接。不会删除服务器中的备份。"):""}
            </Text>
          </View>
        ) : d.busy() ? (
          <Text style={hint()}>{tr("可以关闭面板继续阅读。上传会继续执行，关闭面板会放弃本次下载预览。")}</Text>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={hint()}>{tr("填写已有的 WebDAV 文件夹地址，推荐 HTTPS 和专用应用密码。同步先比较两端，再由你选择方向。")}</Text>
            {d.http()?<View testID="dav-http-warning" style={{backgroundColor:palette().warningBg,borderRadius:8,padding:10}}>
              <Text style={{...hint(),color:palette().warning}}>{tr("HTTP 不加密传输，账号、密码和备份可能被截获或篡改。仅在可信网络中继续。")}</Text>
            </View>:null}
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("目录")}</Text>
              <Input testID="dav-address" value={d.address()} onChange={e => d.edit("address", e.value)}
                placeholder="https://example.org/dav/FeedLearn/" style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("账号")}</Text>
              <Input testID="dav-user" value={d.user()} onChange={e => d.edit("user", e.value)} placeholder={tr("WebDAV 用户名")} style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("密码")}</Text>
              <Input testID="dav-password" value={d.password()} masked onChange={e => d.edit("password", e.value)}
                placeholder={d.saved() ? tr("使用已保存的应用密码") : tr("本次使用，默认不保存")} style={input} />
            </View>
            <View style={{ ...row, flexWrap: "wrap" }}>
              <Button id="dav-delta" label={t("增量同步","Incremental sync")} primary disabled={blocked()} press={()=>d.request("delta")}/>
              <Button id="dav-test" label={tr("测试连接")} disabled={blocked()} press={()=>d.request("test")} />
              <Button id="dav-load" label={tr("载入连接")} press={() => d.account("load")} />
              <Button id="dav-save" label={tr("保存连接")} disabled={d.saved()} press={() => d.request("save")} />
              <Button id="dav-forget" label={tr("忘记连接")} press={() => d.request("forget")} />
            </View>
            {d.ids().length ? <View style={{ height: 1, backgroundColor: palette().line }} /> : null}
            {d.ids().map(id => (
              <View style={row}>
                <Text style={{ ...hint(), color: palette().ink, flex: 1 }}>
                  {new Date(Number(id.slice(13, 26))).toISOString().slice(0, 19).replace("T"," ") + " UTC  ·  " + id.slice(-6)}
                </Text>
                <Button id={"dav-preview-" + id} label={tr("下载预览")} disabled={blocked()} press={() => d.request("download", id)} />
              </View>
            ))}
          </View>
        )}
      </Scroll>
      {!d.confirm() && (d.error() || d.status()) ? <Text style={{ ...hint(), userSelect:"text", color: d.error() ? palette().danger : palette().accent }}>{d.error() || d.status()}</Text> : null}
      {d.confirm() ? (
        <View style={row}>
          <Button id="dav-cancel" label={tr("取消")} press={() => d.confirm.set("")} />
          <View style={{ flex: 1 }} />
          <Button id="dav-confirm" label={d.confirm()==="delta"?t("确认同步","Sync now"):d.confirm() === "upload" ? tr("确认上传") : d.confirm() === "save" ? tr("确认保存") : tr("确认删除")}
            primary danger={d.confirm() === "forget"} press={d.proceed} />
        </View>
      ) : (
        <View style={{ ...row, flexWrap: "wrap" }}>
          <Button id="dav-back" label={tr("返回")} disabled={d.busy()} press={d.clear} />
          <View style={{ flex: 1 }} />
          <Button id="dav-list" label={tr("查看备份")} disabled={blocked()} press={() => d.request("list")} />
          <Button id="dav-upload" label={tr("上传新备份")} disabled={blocked()} press={() => d.request("upload")} />
          <Button id="dav-sync" label={t("比较版本","Compare")} disabled={blocked()} press={()=>d.request("sync")} />
        </View>
      )}
    </View>
  )}</View>;
}

export function BackupActions(p:{transfer:Transfer;disabled:boolean}){
  const t=p.transfer;
  return <View style={{gap:10}}>
    <Text style={{color:palette().ink,fontSize:15,fontWeight:"600"}}>{tr("知识库备份")}</Text>
    <Text style={hint()}>{tr("完整备份保留附件。数据库快照只保存文字与记录。")}</Text>
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="backup-images" label={tr("完整备份（含图片）")} disabled={p.disabled} press={t.complete}/>
      <Button id="snapshot" label={tr("数据库快照")} disabled={p.disabled} press={t.backup}/>
      <Button id="webdav" label={t.dav.busy()?tr("WebDAV 处理中…"):tr("WebDAV 同步")} primary disabled={p.disabled} press={()=>t.dav.visible.set(true)}/>
    </View>
  </View>;
}
