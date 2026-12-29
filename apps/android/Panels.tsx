import logo from "./icon.svg";
import {Input} from "nsh/base";
import {catalog,matchesSetting,type Page} from "../desktop/features/settings/catalog";
import { appInfo,Scroll,Text,View,List,signal } from "nsh";
import { tr } from "../desktop/features/i18n";
import { NotesPanel } from "../desktop/NotesPanel";
import { FeedPanel } from "../desktop/FeedPanel";
import { FolderPanel } from "../desktop/FolderPanel";
import { StudyPanel } from "../desktop/features/study/StudyPanel";
import { Search } from "./Search";
import { ManageCards } from "./ManageCards";
import { Comparison,chapterHint,ImportPreview } from "../desktop/features/import/ImportPreview";
import { PdfProgress } from "../desktop/features/import/PdfPreview";
import { PdfOptions } from "../desktop/features/import/PdfOptions";
import { ArchiveList } from "../desktop/features/notes/ArchiveList";
import { ArchiveDetail } from "../desktop/features/notes/ArchiveDetail";
import { Typography } from "./Typography";
import { ImageSettings } from "../desktop/features/settings/ImageSettings";
import { Icon } from "../shared/Art";
import { QuotaPanel } from "../desktop/features/reader/QuotaPanel";
import { AboutPanel,BackupPlan,CareStatus,StoragePanel,LogPanel,date } from "../desktop/features/backup/DataTools";
import { DavPanel,syncSummary } from "../desktop/features/backup/TransferPanel";
import { palette as c,small,focusRing } from "../desktop/Ui";
import { Action,Group,Segment,Segments,compact,inset,Line,row,Section } from "./MobileUi";
import { t,type Props } from "./reader";

export function Settings(props:Props){
  const p=props.p;
  const r=p.r,d=p.device,q=signal("");
  const pages=()=>catalog(true).filter(page=>matchesSetting(page,q()));
  const hint=(id:Page)=>id==="general"?({system:t("跟随系统","System"),dark:t("深色","Dark"),light:t("浅色","Light")})[d.value().scheme]:
    id==="reading"?[t("默认","Default"),t("暖纸","Warm"),t("浅绿","Green"),t("炭灰","Charcoal"),"OLED"][r.appearance.value().paper]:
    id==="mix"?"RSS":id==="data"?"WebDAV":id==="about"?appInfo().version?.replace(/-rc\.(\d+)$/," RC$1"):undefined;
  const section=(data:boolean)=>{
    const entries=()=>pages().filter(e=>["space","data","about"].includes(e.id)===data);
    return entries().length?<View>
      <Section title={data?t("数据与应用","Data and app"):t("显示与阅读","Display and reading")}/>
      <Group>
        {entries().map((e,i)=><View>
          {i?<View style={{height:1,backgroundColor:c().line,marginLeft:48,marginRight:12}}/>:null}
          <Line id={e.id==="general"?"appearance":e.id} icon={e.icon} label={e.label} hint={hint(e.id)} press={()=>r.openSettings(e.id)}/>
        </View>)}
      </Group>
    </View>:null;
  };
  return <Scroll style={{flex:1,backgroundColor:c().side}}>
    <View style={{paddingHorizontal:inset(),paddingTop:10,paddingBottom:24,maxWidth:720,width:"100%",alignSelf:"center"}}>
      <View style={{...row,gap:8,paddingLeft:16,borderRadius:10,backgroundColor:c().surface}}>
        <Icon name="search" size={18} color={c().muted}/>
        <Input testID="find-settings" value={q()} placeholder={t("搜索设置","Find settings")} onChange={e=>q.set(e.value)}
          style={{height:48,flex:1,fontSize:16,color:c().ink}}/>
        {q()?<Action id="clear-settings" icon="close" label={t("清空","Clear")} press={()=>q.set("")}/>:null}
      </View>
      {section(false)}
      {section(true)}
      {!pages().length?<Text style={{...small(),paddingVertical:24}}>{t("未找到设置项","No settings found")}</Text>:null}
      {d.error()||r.appearance.error()?<Text style={{...small(),color:c().danger}}>{d.error()||r.appearance.error()}</Text>:null}
    </View>
  </Scroll>;
}

function Appearance(props:Props){
  const d=props.p.device;
  return <Scroll style={{flex:1}}>
    <View style={{gap:4}}>
      <Section title={t("主题","Theme")}/>
      <View style={{...row,gap:8}}>
        {(["system","light","dark"] as const).map((scheme,i)=>
          <View testID={"theme-"+scheme} role="button" accessibilityState={{selected:d.value().scheme===scheme}}
            onPress={()=>void d.save({scheme})} style={{flex:1,gap:8,alignItems:"center"}}>
            <View style={{...row,width:"100%",height:88,padding:4,borderWidth:2,borderRadius:12,borderColor:d.value().scheme===scheme?c().accent:c().line}}>
              {(scheme==="system"?[false,true]:[scheme==="dark"]).map(dark=>
                <View style={{flex:1,height:"100%",padding:8,gap:6,justifyContent:"center",borderRadius:6,backgroundColor:dark?"#191a1c":"#f5f6f5"}}>
                  <View style={{height:6,width:"60%",backgroundColor:dark?"#62c9a8":"#09634f",borderRadius:2}}/>
                  {(["100%","88%","68%"] as const).map(width=><View style={{height:4,width,borderRadius:2,backgroundColor:dark?"#778288":"#b5c4be"}}/>)}
                </View>)}
            </View>
            <Text style={{fontSize:14,color:d.value().scheme===scheme?c().accent:c().body}}>{[t("跟随系统","System"),t("浅色","Light"),t("深色","Dark")][i]}</Text>
          </View>)}
      </View>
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
    {d.log.opened()?<LogPanel transfer={r.transfer} workspace/>:d.visible()||d.preview()?<DavPanel transfer={r.transfer}/>:
      r.settingsPage()==="space"?<StoragePanel transfer={r.transfer}/>:r.settingsPage()==="about"?<AboutPanel logo={logo} transfer={r.transfer} disabled={busy()}/>:<Scroll testID="data-scroll" style={{flex:1}}>
      <View style={{paddingBottom:24}}>
        <View style={{...row,gap:8,padding:14,borderRadius:12,backgroundColor:c().tint,marginBottom:8}}>
          <View style={{flex:1,gap:4}}>
            <Text style={{fontSize:18,fontWeight:"600",color:c().ink}}>{t("本机恢复点","Local recovery")}</Text>
            <Text style={sub()}>{latest()?t("最近 ","Last ")+date(latest()).slice(5,16):t("暂无恢复点","No backups yet")}</Text>
            {d.backupFailed()&&!d.error()?<Text style={{...sub(),color:c().warning}}>{date(d.backupFailed()).slice(5,16)+t(" 备份失败，可重试"," · Backup failed. Try again.")}</Text>:null}
          </View>
          <Action id="backup-now" primary label={t("立即备份","Back up")} disabled={busy()||d.backupCooldown()} press={()=>d.maintain("backup")}/>
        </View>
        <View role="switch" testID="auto-backup" accessibilityState={{checked:d.enabled()}} accessibilityLabel={t("自动备份","Auto backup")}
          style={{...row,minHeight:64,paddingHorizontal:12,gap:12,borderRadius:8}} pressedStyle={{backgroundColor:c().hover}}
          focusVisibleStyle={focusRing()} onPress={()=>void d.auto(!d.enabled())}>
          <Icon name="backup" color={c().muted} size={20}/>
          <View style={{flex:1,gap:4}}>
            <Text style={{color:c().ink,fontSize:16}}>{t("自动备份","Auto backup")}</Text>
            <Text style={sub()}>{t("仅在使用时运行，恢复点保存在本机","While open · saved locally")}</Text>
          </View>
          <View style={{width:40,height:24,padding:4,borderRadius:12,backgroundColor:d.enabled()?c().fill:c().border,alignItems:d.enabled()?"flex-end":"flex-start"}}>
            <View style={{width:16,height:16,borderRadius:8,backgroundColor:d.enabled()?"#ffffff":c().muted}}/>
          </View>
        </View>
        <BackupPlan transfer={r.transfer}/>
        {latest()?<Line id="recovery-list" icon="history" label={t("恢复备份","Recovery points")} hint={expanded()?t("收起","Hide"):d.points().length+t(" 份"," saved")} press={()=>expanded.set(!expanded())}/>:null}
        {expanded()?d.points().map((id,i)=><Line id={"point-"+i} icon="restore" label={date(id)} hint={t("预览","Preview")} disabled={busy()} press={()=>d.maintain("recover",id)}/>):null}
        <CareStatus transfer={r.transfer}/>
        <View style={divider()}/>
        <Section title={t("同步与迁移","Sync and transfer")}/>
        <Line id="dav" icon="backup" label={t("WebDAV 同步","WebDAV sync")} hint={syncSummary(d)} disabled={busy()} press={()=>d.visible.set(true)}/>
        <Line id="share-position" icon="book" label={t("同步阅读位置","Sync reading position")} hint={r.activity.share()?t("已开启","On"):t("已关闭","Off")} press={r.activity.enable}/>
        <Line id="export" icon="external" label={t("导出完整备份","Export backup")} hint="ZIP" disabled={busy()} press={()=>d.local(false)}/>
        <Line id="restore" icon="import" label={t("从文件恢复","Restore from file")} hint="ZIP" disabled={busy()} press={()=>d.local(true)}/>
        <Text style={{...sub(),paddingHorizontal:12,paddingBottom:8}}>{t("ZIP 包含笔记、学习记录、订阅、图片和已存的 PDF 副本，不含外部原件。文件未加密，请妥善保管。","The ZIP includes notes, progress, feeds, images and PDF copies, excluding external files. Keep this unencrypted file private.")}</Text>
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
    <View style={{padding:14,borderRadius:10,gap:6,backgroundColor:c().tint}}>
    <Text style={{color:c().ink,fontSize:20,fontWeight:"600",numberOfLines:2}}>{r.draft()?.name}</Text>
    <Text style={small()}>{((r.draft()?.titles.length??0)-r.omitted().size)+tr(" 张卡片")}</Text>
    </View>
    <Comparison r={r}/>
    {risk()?<Text style={{...small(),color:c().warning}}>{t("同名更新涉及归档或匹配冲突，已保留旧卡。请进入更新审查。","Review archived or conflicting sections before updating.")}</Text>:null}
    <List style={{flex:1}} each={r.previewItems()} estimatedItemSize={52}>
      {item=>{const i=()=>item().index;return <View style={{...row,minHeight:52,gap:4,borderBottomWidth:1,borderColor:c().line}}>
        <View role="button" testID={"view-chapter-"+i()} onPress={()=>{p.advanced.set(true);r.openReviewDetail(i());}} style={{flex:1,paddingVertical:12}}>
          <Text style={{fontSize:16,lineHeight:24,color:r.omitted().has(i())?c().muted:c().body,numberOfLines:2}}>{(i()+1)+".  "+item().title}</Text>
        </View>
        <Text style={small()}>{chapterHint(r.review()?.items[i()])}</Text>
        {!r.draft()?.revision?<Action id={"skip-chapter-"+i()} label={r.omitted().has(i())?t("恢复","Undo"):t("跳过","Skip")} press={()=>r.omit(i())}/>:null}
      </View>;}}
    </List>
    <Action id="advanced" label={risk()?t("进入更新审查","Review changes"):t("查看正文、切分与插图选项","Content, splitting and images")} press={()=>p.advanced.set(true)}/>
    <View style={{...row,gap:8}}>
      <Action id="cancel" expand label={tr("取消")} press={p.back}/>
      {!risk()?<Action id="confirm" expand primary disabled={r.draft()?.titles.length===r.omitted().size} label={r.draft()?.revision?t("确认更新","Update"):t("确认导入","Import")} press={r.save}/>:null}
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
        {r.study.opened()?r.study.tab()==="cards"?<ManageCards p={p}/>:<StudyPanel r={r}/>:o()==="notes"?<NotesPanel r={r}/>:
         o()==="folder"?<FolderPanel folder={r.folder} phone/>:o()==="feeds"?<FeedPanel feeds={r.feeds}/>:
         o()==="archive"?<ArchiveList r={r} compact={compact} dismiss={p.back}/>:
         o()==="archiveDetail"?<ArchiveDetail r={r} compact={compact}/>:o()==="pdfOptions"?<PdfOptions r={r}/>:
         o()==="preview"?<ImportPreview r={r} compact={compact} dismiss={p.back}/>:<ImageSettings r={r}/>}
    </View>:o()==="message"?<Scroll style={{flex:1}}>
      <Text style={{color:c().body,fontSize:16,userSelect:"text"}}>{r.message()}</Text>
      <Action id="dismiss" label={tr("关闭")} press={p.back}/>
    </Scroll>:o()==="search"?<Search p={p}/>:o()==="pdf"?<PdfProgress r={r}/>:
      quick()?<QuickPreview p={p}/>:["space","data","about"].includes(r.settingsPage())?<Data p={p}/>:
      r.settingsPage()==="general"?<Appearance p={p}/>:
      r.settingsPage()==="reading"?<Scroll style={{flex:1}}><Typography p={p}/></Scroll>:
      <Scroll style={{flex:1}}><QuotaPanel r={r}/></Scroll>}
  </View>;
}
