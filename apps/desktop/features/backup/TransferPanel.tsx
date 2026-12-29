import { local as t,tr } from "../i18n";
import { Clipboard, Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "../../reader";

import { Button, hint, row, palette } from "../../Ui";
type Transfer = ReturnType<typeof createReader>["transfer"];

export function syncSummary(d:Transfer["dav"]){
  if(d.outcome()==="conflict")return t("两端有冲突，请先比较版本","Conflict · compare versions");
  if(d.review())return t("远端有更新，等待确认","Review remote changes");
  if(d.retry()==="delta")return t("同步未完成，可重试","Sync interrupted · retry");
  if(d.pending())return d.unsent()?t("已保存到本机，等待同步","Saved locally · sync pending"):t("正在等待检查远端","Remote check pending");
  if(d.plan().last)return t("上次同步 ","Last sync ")+new Date(d.plan().last).toLocaleString();
  return d.saved()?t("已保存连接，尚无同步记录","Connection saved · no sync yet"):t("使用 WebDAV 同步知识库","Sync with WebDAV");
}

export function DavPanel(p: { transfer: Transfer }) {
  const d = p.transfer.dav,advanced=signal(false);
  const input = { flex: 1, height: d.phone?44:40, borderRadius: 8, borderWidth: 1, borderColor: palette().line,
    paddingHorizontal: 10, fontSize: 14, color: palette().ink } as const;
  const blocked = () => p.transfer.busy();
  const query=signal(""),page=signal(0),pageSize=12;
  const matches=()=>{
    const q=query().trim().toLowerCase();
    return q?d.missing().filter(v=>v.name.toLowerCase().includes(q)):d.missing();
  };
  const last=()=>Math.max(0,Math.ceil(matches().length/pageSize)-1);
  const current=()=>Math.min(last(),page());
  function turn(n:number){page.set(n);d.recovering.set(0);}
  return <View style={{flex:1}}>{d.preview()?<Scroll style={{flex:1}}><View style={{gap:16,padding:14,borderRadius:10,backgroundColor:palette().raised}}>
    <Text style={{fontSize:16,color:palette().ink}}>{d.summary()||tr("完整备份已通过校验")}</Text>
    <Text style={hint()}>{tr("{0} 份笔记 · {1} 张卡片",d.preview()?.[0]??0,d.preview()?.[1]??0)}</Text>
    {d.diff().length?<Text style={hint()}>{t("仅本地 ","Local only ")+d.diff()[0]+t(" · 仅远端 "," · Remote only ")+d.diff()[1]+t(" · 同名笔记版本或统计不同 "," · Names with different revisions or counts ")+d.diff()[2]}</Text>:null}
    {d.affected().map(([kind,name])=><Text style={{...hint(),numberOfLines:2,color:palette().body}}>{[t("仅本机","Local"),t("仅远端","Remote"),t("版本或统计不同","Different")][kind]+"   "+name}</Text>)}
    {d.missing().length?<View style={{gap:8,paddingVertical:12,borderTopWidth:1,borderColor:palette().line}}>
      <Text style={{fontSize:15,color:palette().ink,fontWeight:"600"}}>{t("单篇恢复到当前库","Restore individual notes")}</Text>
      <Text style={hint()}>{t("仅列出当前库缺少的笔记。保留标记和副本，原件权限需另行确认。","Only missing notes. Marks and copies are kept. Check file access separately.")}</Text>
      {d.missing().length>pageSize||query()?<Input testID="recover-filter" value={query()} placeholder={t("筛选笔记名","Filter by name")}
        onChange={e=>{query.set(e.value);turn(0);}} style={{...input,flex:undefined}}/>:null}
      {!matches().length?<Text style={hint()}>{t("没有匹配的笔记","No matching notes")}</Text>:null}
      {last()>0?<View style={{...row,gap:10}}>
        <Button id="recover-prev" label={t("上一页","Previous")} disabled={!current()} press={()=>turn(current()-1)}/>
        <Text style={hint()}>{(current()+1)+" / "+(last()+1)}</Text>
        <Button id="recover-next" label={t("下一页","Next")} disabled={current()===last()} press={()=>turn(current()+1)}/>
      </View>:null}
      {matches().slice(current()*pageSize,(current()+1)*pageSize).map(v=><View style={{...row,gap:8}}>
        <View style={{flex:1,gap:4}}><Text style={{color:palette().ink,fontSize:14,numberOfLines:2}}>{v.name}</Text>
        <Text style={hint()}>{v.active+tr(" 张卡片  ·  ")+v.favorites+tr(" 张收藏")}</Text></View>
        <Button id={"recover-note-"+v.id} label={d.recovering()===v.id?t("确认恢复","Confirm"):t("恢复这篇","Restore")} press={()=>d.recoverOne(v.id)} disabled={blocked()}/>
      </View>)}
      {d.error()?<Text style={{...hint(),color:palette().danger}}>{d.error()}</Text>:null}
      <Text style={{fontSize:15,color:palette().ink,fontWeight:"600"}}>{t("另存整个知识库","Save a full copy")}</Text>
    </View>:null}
    <Text style={hint()}>{tr("恢复到新目录，原库保留。切换后自动刷新关闭，请重新配置 WebDAV。仅打开可信备份。")}</Text>
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="dav-discard" label={tr("取消")} press={d.discard}/>
      <Button id="dav-copy" label={tr("另存为独立库")} disabled={blocked()} press={()=>d.accept(false)}/>
      <Button id="dav-switch" label={d.phone?tr("切换知识库"):tr("打开并重启")} primary disabled={blocked()} press={()=>d.accept(true)}/>
    </View>
    {d.error()?<Text style={{...hint(),color:palette().danger,userSelect:"text"}}>{d.error()}</Text>:null}
  </View></Scroll> : (
    <View style={{ flex: 1, gap: 12 }}>
      <Scroll style={{ flex: 1 }}>
        {d.confirm() ? (
          <View style={{ gap: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
              {d.confirm()==="cleanDelta"?t("清理远端未引用的数据块？","Clean up unused remote blocks?"):d.confirm()==="delta"?t("开始增量同步？","Start incremental sync?"):d.confirm() === "upload" ? tr("上传当前知识库？") : d.confirm() === "save" ? tr("在本机保存此连接？") : tr("删除本机保存的连接？")}
            </Text>
            {d.confirm() !== "forget" ? <Text style={{ ...hint(), userSelect: "text" }}>{d.user().trim() + "  ·  " + d.address().trim()}</Text> : null}
            <Text style={{ ...hint(), fontSize: 14, lineHeight: 22 }}>
              {d.confirm()==="cleanDelta"?t("仅用于 FeedLearn 专用目录。请暂停其他设备同步。将独占锁定目录，核对当前清单，永久删除最多 100 个未使用的旧块。保留完整备份。若中断，请等待锁过期后重新清理。","Dedicated folder only. Pause other devices. Locks the folder and permanently deletes up to 100 unused blocks after verifying the snapshot. Full backups are kept. Retry after lock expiry if interrupted."):d.confirm()==="delta"?t("首次上传整个知识库，之后只传变化的数据块。服务端可读取笔记和附件，并保留旧块。远端更新会先预览。","First sync sends the whole library. Later syncs transfer changed blocks. The server can read and retain them. Preview remote changes first."):d.confirm() === "upload" ? tr("将上传完整 ZIP，包含笔记、记录、订阅地址、附件和图片缓存。服务端可读取内容，每次新增一个版本。")
                : d.confirm() === "save" ? d.phone ? tr("使用 Android 密钥库加密保存，不随备份上传。") : tr("连接信息通过当前 Windows 用户加密后写入本机数据库，替换之前的连接，不随备份上传。")
                  : d.confirm()==="forget"?tr("只删除此设备上 FeedLearn 保存的 WebDAV 连接。不会删除服务器中的备份。"):""}
            </Text>
          </View>
        ) : d.busy() ? (
          <Text style={hint()}>{tr("可以关闭面板继续阅读。上传会继续执行，关闭面板会放弃本次下载预览。")}</Text>
        ) : (
          <View style={{ gap: 12 }}>
            <Text testID="sync-state" style={{...hint(),color:d.review()||d.retry()==="delta"?palette().warning:palette().ink,fontSize:15,fontWeight:"600"}}>{syncSummary(d)}</Text>
            <Text style={hint()}>{t("请使用专用 HTTPS 目录和应用密码。下载更改前会请你确认。","Use a dedicated HTTPS folder and app password. Review incoming changes before applying.")}</Text>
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
            </View>
            <View style={{...row,flexWrap:"wrap",gap:8}}>
              <Button id="dav-load" label={tr("载入连接")} press={() => d.account("load")} />
              <Button id="dav-save" label={tr("保存连接")} disabled={d.saved()} press={() => d.request("save")} />
              <Button id="dav-forget" label={tr("忘记连接")} press={() => d.request("forget")} />
            </View>
            <View style={{gap:8,borderTopWidth:1,borderColor:palette().line,paddingVertical:12}}>
              <Text style={hint()}>{t("开启后，修改会自动发送到已保存的 HTTPS 目录。未完成的同步在下次打开时重试，远端变化由你确认。","Send edits to the saved HTTPS folder. Retry unfinished sync on reopen. Review incoming changes first.")}</Text>
              <View style={{...row,flexWrap:"wrap"}}>
                <Button id="auto-delta" label={d.plan().sync?t("关闭自动同步","Disable auto sync"):t("开启自动同步","Enable auto sync")} selected={d.plan().sync}
                  disabled={!d.plan().sync&&(!d.saved()||!/^https:\/\//i.test(d.address()))} press={()=>d.configure({sync:!d.plan().sync})}/>
                {d.retry()==="delta"?<Button id="delta-retry" label={t("重试","Retry")} press={()=>{if(!d.saved()&&!d.address())d.account("load");d.request("delta");}}/>:null}
              </View>

            </View>
            <View style={{...row,flexWrap:"wrap"}}>
              <Button id="dav-advanced" selected={advanced()} label={advanced()?t("收起高级选项","Hide advanced"):t("高级选项","Advanced")} press={()=>advanced.set(!advanced())}/>
            </View>
            {advanced()?<View style={{...row,flexWrap:"wrap"}}>
              <Button id="dav-clean" disabled={blocked()||d.http()} label={t("清理远端旧块","Clean unused blocks")} press={()=>d.request("cleanDelta")}/>
              <Text style={hint()}>{t("需要 HTTPS、独占锁与强 ETag","Requires HTTPS, exclusive locks and strong ETags")}</Text>
            </View>:null}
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
          <Button id="dav-confirm" label={d.confirm()==="cleanDelta"?t("确认清理","Delete unused blocks"):d.confirm()==="delta"?t("确认同步","Sync now"):d.confirm() === "upload" ? tr("确认上传") : d.confirm() === "save" ? tr("确认保存") : tr("确认删除")}
            primary danger={d.confirm() === "forget"||d.confirm()==="cleanDelta"} press={d.proceed} />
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
  const compact=()=>windowSize().height<700||windowSize().width<960;
  const store=p.transfer,result=store.localResult,copied=signal(""),advanced=signal(false);
  async function copy(){
    const path=result()?.path;
    if(!path)return;
    try{
      const status=await Clipboard.writeText(path);
      if(result()?.path===path)copied.set(status==="failed"?tr("复制失败"):tr("已复制"));
    }catch{if(result()?.path===path)copied.set(tr("复制失败"));}
  }
  function save(kind:"snapshot"|"complete"){
    copied.set("");
    store.saveLocal(kind);
  }
  const title=()=>({fontSize:15,fontWeight:"600",color:palette().ink} as const);
  return <View style={{gap:12}}>
    <View style={row}>
      <View style={{flex:1,gap:4}}>
        <Text style={title()}>{t("手动备份","Manual backups")}</Text>
        <Text style={hint()}>{compact()?t("含记录与附件，不含外部原件。","No external files."):t("含笔记、学习记录、附件和已保存的 PDF 副本，不含外部原件或缓存。请把副本另存到库外。","Includes notes, progress, assets and saved PDFs. Excludes external originals and cache. Copy it outside this library.")}</Text>
      </View>
      <Button id="backup-images" label={t("完整备份","Full backup")} disabled={p.disabled||store.saving()==="complete"} press={()=>save("complete")}/>
      <Button id="backup-advanced" selected={advanced()} label={advanced()?t("收起高级选项","Hide advanced"):t("高级选项","Advanced")} press={()=>advanced.set(!advanced())}/>
    </View>
    {advanced()?<View style={row}>
      <Text style={{...hint(),flex:1}}>{t("快照只包含数据库，不含图片等附件。","Snapshots contain only the database, without attachments.")}</Text>
      <Button id="snapshot" label={tr("数据库快照")} disabled={p.disabled||store.saving()==="snapshot"} press={()=>save("snapshot")}/>
    </View>:null}
    {result()?<View style={{padding:12,gap:8,borderRadius:8,backgroundColor:result()?.error?palette().warningBg:palette().tint}}>
      <View style={row}>
        <Text style={{...title(),flex:1,color:result()?.error?palette().danger:palette().accent}}>
          {result()?.error?t("备份失败","Backup failed"):result()?.kind==="complete"?t("完整备份已创建","Full backup created"):t("数据库快照已创建","Snapshot created")}
        </Text>
        {result()?.path&&!store.dav.phone?<Button id="local-backup-folder" quiet label={t("打开文件夹","Open folder")} press={store.showLocalFolder}/>:null}
        {result()?.path?<Button id="local-backup-copy" label={copied()||t("复制路径","Copy path")} press={()=>void copy()}/>:null}
        <Button id="local-backup-dismiss" label={t("收起","Dismiss")} press={()=>result.set(null)}/>
      </View>
      {store.folderError()?<Text style={{...hint(),color:palette().warning}}>{store.folderError()}</Text>:null}
      {result()?.error?<Text testID="local-backup-error" style={{...hint(),color:palette().danger,userSelect:"text"}}>{result()?.error}</Text>:
        <Text testID="local-backup-path" style={{...hint(),color:palette().ink,userSelect:"text"}}>{result()?.path}</Text>}
    </View>:null}
    <View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingTop:12}}>
      <View style={{flex:1,gap:4}}>
        <Text style={title()}>{t("跨设备同步","Device sync")}</Text>
        {!compact()||store.dav.plan().last||store.dav.review()||store.dav.pending()?<Text style={hint()}>{syncSummary(store.dav)}</Text>:null}
      </View>
      <Button id="webdav" label={store.dav.busy()?tr("WebDAV 处理中…"):tr("WebDAV 同步")} disabled={p.disabled} press={()=>store.dav.visible.set(true)}/>
    </View>
  </View>;
}
