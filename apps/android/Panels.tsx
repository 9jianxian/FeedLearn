import { appInfo,Scroll,Text,View,List,signal } from "nsh";
import { tr } from "../desktop/features/i18n";
import { NotesPanel } from "../desktop/NotesPanel";
import { FeedPanel } from "../desktop/FeedPanel";
import { FolderPanel } from "../desktop/FolderPanel";
import { StudyPanel } from "../desktop/features/study/StudyPanel";
import { Search } from "./Search";
import { ManageCards } from "./ManageCards";
import { ImportPreview } from "../desktop/features/import/ImportPreview";
import { PdfProgress } from "../desktop/features/import/PdfPreview";
import { PdfOptions } from "../desktop/features/import/PdfOptions";
import { ArchiveList } from "../desktop/features/notes/ArchiveList";
import { ArchiveDetail } from "../desktop/features/notes/ArchiveDetail";
import { Typography } from "./Typography";
import { ImageSettings } from "../desktop/features/settings/ImageSettings";
import { Icon } from "../shared/Art";
import { QuotaPanel } from "../desktop/features/reader/QuotaPanel";
import { Care,LogPanel,date } from "../desktop/features/backup/DataTools";
import { DavPanel } from "../desktop/features/backup/TransferPanel";
import { palette as c,small,focusRing } from "../desktop/Ui";
import { Action,Segment,Segments,compact,inset,Line,row,Section } from "./MobileUi";
import { t,type Props } from "./reader";

export function Settings(props:Props){
  const p=props.p;
  const r=p.r,d=p.device;
  return <Scroll style={{flex:1}}>
    <View style={{paddingHorizontal:inset(),gap:4,paddingBottom:24}}>
      <Section title={t("显示与阅读","Display and reading")}/>
      <Line id="appearance" icon="settings" label={t("外观与语言","Appearance and language")} press={()=>r.openSettings("general")}/>
      <Line id="reading" icon="book" label={t("阅读排版","Typography")} press={()=>r.openSettings("reading")}/>
      <Line id="images" icon="photos" label={tr("图片与缓存")} press={()=>r.openSettings("images")}/>
      <Line id="mix" icon="stream" label={tr("来源配额")} press={r.editQuota}/>
      {d.error()||r.appearance.error()?<Text style={{...small(),color:c().danger}}>{d.error()||r.appearance.error()}</Text>:null}
      <View style={{height:1,marginTop:8,backgroundColor:c().line}}/>
      <Section title={t("数据与备份","Data and backups")}/>
      <Line id="data" icon="backup" label={t("数据管理与 WebDAV","Data and WebDAV")} press={()=>r.openSettings("data")}/>
      <Text style={{...small(),padding:12}}>{"FeedLearn · Android "+(appInfo().version??"")}</Text>
    </View>
  </Scroll>;
}

function Appearance(props:Props){
  const d=props.p.device;
  return <Scroll style={{flex:1}}>
    <View style={{gap:4}}>
      <Section title={t("主题","Theme")}/>
      <Segments>
        {(["system","light","dark"] as const).map((scheme,i)=><Segment id={"theme-"+scheme} active={d.value().scheme===scheme}
          label={[t("跟随系统","System"),t("浅色","Light"),t("深色","Dark")][i]} press={()=>void d.save({scheme})}/>)}
      </Segments>
      <Section title={t("语言","Language")}/>
      <Segments>
        <Segment id="lang-zh" active={!d.value().lang} label="简体中文" press={()=>void d.save({lang:undefined})}/>
        <Segment id="lang-en" active={d.value().lang==="en"} label="English" press={()=>void d.save({lang:"en"})}/>
      </Segments>
      {d.error()?<Text style={{...small(),color:c().danger}}>{d.error()}</Text>:null}
    </View>
  </Scroll>;
}

function Data(props:Props){
  const p=props.p;
  const r=p.r,d=r.transfer.dav,libs=p.libraries,confirm=signal<string|null>(null);
  const busy=()=>r.transfer.busy()||r.imageCache.busy()||r.folder.scanning()||r.notes.images.busy();
  const expanded=signal(false);
  const latest=()=>d.points()[0];
  const divider=()=>({height:1,backgroundColor:c().line,marginTop:8});
  const sub=()=>({...small(),lineHeight:20} as const);
  return <View style={{flex:1}}>
    {d.log.opened()?<LogPanel transfer={r.transfer} workspace/>:d.visible()||d.preview()?<DavPanel transfer={r.transfer}/>:<Scroll style={{flex:1}}>
      <View style={{paddingBottom:24}}>
        <View style={{...row,gap:8,paddingVertical:16}}>
          <View style={{flex:1,gap:4}}>
            <Text style={{fontSize:18,fontWeight:"600",color:c().ink}}>{t("本机备份","Local backup")}</Text>
            <Text style={sub()}>{latest()?t("最近 ","Last ")+date(latest()).slice(5,16):t("还没有备份","No backups yet")}</Text>
          </View>
          <Action id="backup-now" primary label={t("立即备份","Back up")} disabled={busy()} press={()=>d.maintain("backup")}/>
        </View>
        <View role="switch" testID="auto-backup" accessibilityState={{checked:d.enabled()}} accessibilityLabel={t("自动备份","Auto backup")}
          style={{...row,minHeight:64,paddingHorizontal:12,gap:12,borderRadius:8}} pressedStyle={{backgroundColor:c().hover}}
          focusVisibleStyle={focusRing()} onPress={()=>void d.auto(!d.enabled())}>
          <Icon name="clock" color={c().muted} size={20}/>
          <View style={{flex:1,gap:4}}>
            <Text style={{color:c().ink,fontSize:16}}>{t("自动备份","Auto backup")}</Text>
            <Text style={sub()}>{d.plan().hours+" h · "+d.plan().keep+t(" 份"," copies")}</Text>
          </View>
          <View style={{width:40,height:24,padding:4,borderRadius:12,backgroundColor:d.enabled()?c().fill:c().border,alignItems:d.enabled()?"flex-end":"flex-start"}}>
            <View style={{width:16,height:16,borderRadius:8,backgroundColor:d.enabled()?"#ffffff":c().muted}}/>
          </View>
        </View>
        <Care transfer={r.transfer}/>
        {latest()?<Line id="recovery-list" icon="history" label={t("恢复备份","Recovery points")} hint={expanded()?t("收起","Hide"):d.points().length+t(" 份"," saved")} press={()=>expanded.set(!expanded())}/>:null}
        {expanded()?d.points().map((id,i)=><Line id={"point-"+i} icon="restore" label={date(id)} hint={t("预览","Preview")} disabled={busy()} press={()=>d.maintain("recover",id)}/>):null}
        {d.status()||d.error()?<Text style={{...sub(),color:d.error()?c().danger:c().accent,paddingVertical:8}}>{d.error()||d.status()}</Text>:null}
        <View style={divider()}/>
        <Section title={t("同步与迁移","Sync and transfer")}/>
        <Line id="dav" icon="backup" label={t("WebDAV 同步","WebDAV sync")} disabled={busy()} press={()=>d.visible.set(true)}/>
        <Line id="export" icon="external" label={t("导出完整备份","Export backup")} hint="ZIP" disabled={busy()} press={()=>d.local(false)}/>
        <Line id="restore" icon="import" label={t("从文件恢复","Restore from file")} hint="ZIP" disabled={busy()} press={()=>d.local(true)}/>
        <Text style={{...sub(),paddingHorizontal:12,paddingBottom:8}}>{t("ZIP 含笔记、学习记录、订阅地址和图片，未加密，请妥善保管。","The ZIP includes notes, study history, feed URLs and images. Keep this unencrypted file private.")}</Text>
        <View style={divider()}/>
        <Section title={t("应用与诊断","App and diagnostics")}/>
        <Line id="check-update" icon="up" label={t("检查更新","Check for updates")} hint={d.current} disabled={busy()} press={()=>d.maintain("checkUpdate")}/>
        {d.update()?<Action primary id="install-update" label={t("下载并安装 ","Download and install ")+d.update()?.version+" · "+Math.ceil((d.update()?.size??0)/1048576)+" MB"} disabled={busy()} press={()=>d.maintain("installUpdate")}/>:null}
        <Line id="event-log" icon="memo" label={t("运行日志","Activity log")} hint={d.log.failed()?t("读写异常","Error"):t("30 天","30 days")} press={d.log.show}/>
        <View style={divider()}/>
        <Section title={tr("切换知识库")}/>
        {["",...libs.current()!.copies].map((name,i)=><Line id={"switch-"+i} label={name||t("初始知识库","Original library")}
          choice disabled={busy()} icon={name===libs.active()?"check":"library"} active={name===libs.active()} press={()=>{if(name!==libs.active()&&!busy())confirm.set(name);}}/>)}
        {confirm()!==null?<View style={{gap:5}}>
          <Text style={small()}>{confirm()||t("初始知识库","Original library")}</Text>
          <Action id="activate" primary label={tr("切换知识库")} disabled={busy()} press={()=>void libs.activate(confirm()!)}/>
          <Action id="keep" label={tr("取消")} press={()=>confirm.set(null)}/>
        </View>:null}
      </View>
    </Scroll>}
  </View>;
}

function QuickPreview(props:Props){
  const p=props.p;
  const r=p.r;
  const risk=()=>!!(r.review()?.counts.toArchive||r.review()?.counts.conflicts);
  return <View style={{flex:1,gap:12}}>
    <Text style={{color:c().ink,fontSize:20,fontWeight:"600",numberOfLines:2}}>{r.draft()?.name}</Text>
    <Text style={small()}>{r.draft()?.titles.length+tr(" 张卡片")}</Text>
    {risk()?<Text style={{...small(),color:c().warning}}>{t("同名更新涉及归档或匹配冲突，已保留旧卡。请进入更新审查。","Review archived or conflicting sections before updating.")}</Text>:null}
    <List style={{flex:1}} each={r.draft()?.titles??[]} estimatedItemSize={44}>
      {(title,i)=><Text style={{fontSize:16,lineHeight:24,color:c().body,paddingVertical:12,borderBottomWidth:1,borderColor:c().line}}>{(i()+1)+".  "+title()}</Text>}
    </List>
    <Action id="advanced" label={risk()?t("进入更新审查","Review changes"):t("查看正文、切分与插图选项","Content, splitting and images")} press={()=>p.advanced.set(true)}/>
    <View style={{...row,gap:8}}>
      <Action id="cancel" expand label={tr("取消")} press={p.back}/>
      {!risk()?<Action id="confirm" expand primary label={t("确认导入","Import")} press={r.save}/>:null}
    </View>
  </View>;
}

export function Panel(props:Props){
  const p=props.p;
  const r=p.r,o=r.overlay;
  const quick=()=>o()==="preview"&&!p.advanced()&&!r.draft()?.pdf&&r.folderItem()===null;
  const management=()=>r.study.opened()||!quick()&&["notes","feeds","folder","preview","pdfOptions","archive","archiveDetail"].includes(o())||
    o()==="settings"&&r.settingsPage()==="images";
  return <View style={{flex:1,paddingHorizontal:management()?12:inset(),paddingBottom:12}}>
    {management()?<View testID="mobile-panel" style={{flex:1,gap:12}}>
        {r.study.opened()?r.study.tab()==="cards"?<ManageCards p={p}/>:<StudyPanel r={r}/>:o()==="notes"?<NotesPanel notes={r.notes} cards={r.cards}/>:
         o()==="folder"?<FolderPanel folder={r.folder} phone/>:o()==="feeds"?<FeedPanel feeds={r.feeds}/>:
         o()==="archive"?<ArchiveList r={r} compact={compact} dismiss={p.back}/>:
         o()==="archiveDetail"?<ArchiveDetail r={r} compact={compact}/>:o()==="pdfOptions"?<PdfOptions r={r}/>:
         o()==="preview"?<ImportPreview r={r} compact={compact} dismiss={p.back}/>:<ImageSettings r={r}/>}
    </View>:o()==="message"?<Scroll style={{flex:1}}>
      <Text style={{color:c().body,fontSize:16,userSelect:"text"}}>{r.message()}</Text>
      <Action id="dismiss" label={tr("关闭")} press={p.back}/>
    </Scroll>:o()==="search"?<Search p={p}/>:o()==="pdf"?<PdfProgress r={r}/>:
      quick()?<QuickPreview p={p}/>:r.settingsPage()==="data"?<Data p={p}/>:
      r.settingsPage()==="general"?<Appearance p={p}/>:
      r.settingsPage()==="reading"?<Scroll style={{flex:1}}><Typography p={p}/></Scroll>:
      <Scroll style={{flex:1}}><QuotaPanel r={r}/></Scroll>}
  </View>;
}
