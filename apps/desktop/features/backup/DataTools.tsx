import {Input} from "nsh/base";
import {appInfo,Image,Clipboard,computed,Scroll,signal,Text,View,windowSize} from "nsh";
import {Icon,type Glyph} from "../../Art";
import {Button,focusRing,hint,palette,row} from "../../Ui";
import {local as t,tr} from "../i18n";
import type {createReader} from "../../reader";
import {CacheStorage,size} from "../settings/CacheStorage";
import {BackupActions,DavPanel} from "./TransferPanel";

type Transfer=ReturnType<typeof createReader>["transfer"];
export function date(time:number){
  const d=new Date(time);
  return d.getFullYear()+"-"+[d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-")+" "+
    [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,"0")).join(":");
}
const names:Record<string,string>={
  discardTrash:"删除回收站副本",cacheLimit:"缓存上限",clearImages:"清空图片缓存",
  repair:"恢复与索引修复",cleanDelta:"清理远端旧块",exportMarks:"导出批注",backupVault:"备用目录备份",recoverTrash:"回收站恢复",startup:"启动",library:"知识库",operation:"操作",import:"导入",folder:"扫描目录",feeds:"订阅刷新",images:"图片缓存",snapshot:"快照",complete:"完整备份",
  restore:"恢复备份",export:"导出备份",backup:"本机备份",recover:"恢复预览",switch:"切换或另存",delta:"增量同步",sync:"版本比较",list:"远端列表",test:"测试连接",
  upload:"上传",download:"下载",checkUpdate:"检查更新",installUpdate:"请求安装",exportLog:"导出日志",save:"保存连接",forget:"删除连接",load:"载入连接",
  pdf:"导入 PDF",watch:"监控",start:"开始",ok:"完成",cancel:"取消",failed:"失败",permission:"权限不足",storage:"存储异常",network:"网络异常",
  conflict:"冲突",validation:"校验失败",interrupted:"中断",merged:"已合并"
};
const label=(key:string)=>t(names[key]??key,key);
const issue=(result:string)=>!["ok","start","cancel","merged"].includes(result);
const wrap={...row,gap:8,flexWrap:"wrap"} as const;
const divider=()=>({borderTopWidth:1,borderColor:palette().line,paddingTop:12,gap:12});
const title=()=>({fontSize:15,fontWeight:"600",color:palette().ink} as const);

function Disclosure(p:{id:string;label:string;detail?:string;icon:Glyph;phone:boolean;open:boolean;press:()=>void}){
  return <View testID={p.id} role="button" accessibilityLabel={p.label} accessibilityState={{expanded:p.open}}
    focusVisibleStyle={focusRing()} onPress={p.press} pressedStyle={{opacity:0.7}} hoverStyle={{backgroundColor:palette().hover}}
    style={{...row,gap:12,paddingHorizontal:p.phone?12:8,minHeight:p.phone?56:44,cursor:"pointer",borderRadius:8,
      backgroundColor:p.open&&!p.phone?palette().tint:"transparent"}}>
    <View style={{width:p.phone?32:20,alignItems:"center"}}><Icon name={p.icon} size={18} color={palette().muted}/></View>
    <Text style={{flex:1,color:palette().ink,fontSize:p.phone?16:15}}>{p.label}</Text>
    {p.detail?<Text style={{...hint(),fontVariant:"tabular-nums"}}>{p.detail}</Text>:null}
    <Icon name={p.open?"up":"down"} color={palette().muted} size={16}/>
  </View>;
}

export function BackupPlan(p:{transfer:Transfer}){
  const d=p.transfer.dav,open=signal(false);
  return <View>
    <View style={row}>
      <View style={{flex:1}}><Disclosure id="care-plan" phone={d.phone} label={t("备份策略","Backup policy")} icon="clock" open={open()} press={()=>open.set(!open())}
      detail={d.plan().hours+" h · "+d.plan().keep+t(" 份"," copies")}/></View>
      {!d.phone?<Button id="auto-backup" label={d.enabled()?t("自动备份已开","Auto backup on"):t("自动备份已关","Auto backup off")} selected={d.enabled()} press={()=>void d.auto(!d.enabled())}/>:null}
    </View>
    {open()?<View style={{gap:10,paddingVertical:8}}>
      <Text style={hint()}>{t("使用期间的备份间隔","Backup interval while active")}</Text>
      <View style={wrap}>{[6,12,24,72,168].map(hours=><Button id={"interval-"+hours} label={hours<24?hours+" h":hours/24+t(" 天"," d")} selected={d.plan().hours===hours} press={()=>d.configure({hours})}/>)}</View>
      <Text style={hint()}>{t("每个目录保留的份数","Copies kept per folder")}</Text>
      <View style={wrap}>{[3,7,14,30].map(keep=><Button id={"keep-"+keep} label={String(keep)} selected={d.plan().keep===keep} press={()=>d.configure({keep})}/>)}</View>
      <View style={wrap}>{[false,true].map(vault=><Button id={vault?"vault":"regular"} label={vault?t("备用目录","Alternate"):t("默认目录","Default")} selected={d.plan().vault===vault} press={()=>d.configure({vault})}/>)}</View>
      <Text style={hint()}>{(d.plan().vault?"library/recovery-vault/":"library/auto-backups/")+t("  ·  同一设备，异地保存请另行导出。","  ·  Same device. Export for off-device storage.")}</Text>
    </View>:null}
  </View>;
}

export function StoragePanel(p:{transfer:Transfer}){
  const d=p.transfer.dav,selection=signal<number[]>([]);
  const colors=()=>[palette().accent,palette().blue,palette().progress,palette().archive,palette().muted,palette().border,palette().warning];
  const labels=()=>[t("笔记与索引","Database"),t("附件","Assets"),t("备份","Backups"),t("回收站","Trash"),t("日志","Logs"),t("其他","Other"),t("图片缓存","Image cache")];
  const amounts=computed(()=>{
    const values=d.bytes().slice(),cached=p.transfer.usage().cached;
    if(values.length){values[5]=Math.max(0,values[5]-cached);values.push(cached);}
    return values;
  });
  const total=()=>amounts().reduce((n,v)=>n+v,0);
  return <Scroll testID="space-scroll" style={{flex:1}}>
    <View testID="care-files" style={{gap:20,paddingBottom:28,paddingTop:d.phone?10:0}}>
      <View style={{gap:12}}>
        <View style={row}>
          <Text style={{flex:1,fontSize:d.phone?20:22,fontWeight:"600",color:palette().ink,fontVariant:"tabular-nums"}}>{t("已用空间 ","Used ")+size(total())}</Text>
          <Button id="refresh-storage" label={t("刷新","Refresh")} disabled={p.transfer.locked()} press={()=>{selection.set([]);p.transfer.inspectStorage();}}/>
        </View>
        <View style={{flexDirection:"row",height:10,borderRadius:5,overflow:"hidden",backgroundColor:palette().line}}>
          {amounts().map((v,i)=>v?<View style={{width:`${100*v/Math.max(1,total())}%`,backgroundColor:colors()[i]}}/>:null)}
        </View>
        <View style={{flexDirection:"row",flexWrap:"wrap"}}>
          {amounts().map((v,i)=><View style={{...row,gap:8,width:d.phone||windowSize().width<960?"100%":"50%",minHeight:d.phone?32:29,paddingRight:d.phone?0:24}}>
            <View style={{width:8,height:8,borderRadius:4,backgroundColor:colors()[i]}}/>
            <Text style={{...hint(),flex:1,color:palette().body}}>{labels()[i]}</Text>
            <Text style={{...hint(),fontVariant:"tabular-nums"}}>{size(v)}</Text>
          </View>)}
        </View>
        {d.error()||d.status()?<Text style={{...hint(),color:d.error()?palette().danger:palette().accent}}>{d.error()||d.status()}</Text>:null}
      </View>
      <View style={divider()}><CacheStorage transfer={p.transfer}/></View>
      <View style={divider()}>
        <View style={row}>
          <Text style={{flex:1,fontSize:15,fontWeight:"600",color:palette().ink}}>{t("回收站","Trash")+" · "+d.trash().length}</Text>
          {d.trash().length&&!selection().length?<Button id="empty-trash" label={t("清空回收站","Empty trash")} disabled={p.transfer.locked()} press={()=>selection.set(d.trash().slice())}/>:null}
        </View>
        {selection().length?<View style={{gap:9}}>
          <Text style={{...hint(),color:palette().warning}}>{t("永久删除 ","Permanently delete ")+(selection().length===1?date(selection()[0]):selection().length+t(" 份副本"," copies"))+t("？无法撤销。当前知识库和自动备份会保留。","? This cannot be undone. The live library and automatic backups are kept.")}</Text>
          <View style={wrap}>
            <Button id="cancel-trash" label={tr("取消")} press={()=>selection.set([])}/>
            <Button id="confirm-trash" danger disabled={p.transfer.locked()} label={t("永久删除","Delete forever")} press={()=>{p.transfer.discardTrash(selection());selection.set([]);}}/>
          </View>
        </View>:d.trash().length?<View style={{gap:8}}>
          <Text style={hint()}>{t("删除前的整库副本保留 30 天，可恢复到新库。","Pre-deletion snapshots are kept for 30 days. Restore into a new library.")}</Text>
          {d.trash().map((id,i)=><View style={wrap}>
            <Text style={{...hint(),fontVariant:"tabular-nums"}}>{date(id)}</Text>
            <Button id={"trash-"+i} label={t("预览恢复","Preview")} disabled={p.transfer.locked()} press={()=>d.maintain("recoverTrash",id)}/>
            <Button id={"discard-trash-"+i} label={t("删除","Delete")} disabled={p.transfer.locked()} press={()=>selection.set([id])}/>
          </View>)}
        </View>:<Text style={hint()}>{t("回收站为空","Trash is empty")}</Text>}
      </View>
    </View>
  </Scroll>;
}

function Versions(p:{transfer:Transfer}){
  const d=p.transfer.dav,open=signal(false),older=signal(false);
  return <View>
    <Disclosure id="care-release" phone={d.phone} icon="history" label={t("版本记录","Version history")} open={open()} press={()=>open.set(!open())}/>
    {open()?<View style={{gap:8,paddingVertical:8}}>
      <Text testID="release-notes" style={{...title(),fontSize:15}}>{d.current.replace(/-rc\.(\d+)$/," RC$1")}</Text>
      <Text style={hint()}>{t("切换应用时及时保存进度，短卡片补充上下文。","Saves reading progress on app switch and adds context for short cards.")}</Text>
      <Text style={hint()}>{d.phone?t("升级前请先导出完整备份，并保留原始文件。","Export a full backup before upgrading. Keep the original files."):t("窗口记住上次的位置、大小和最大化状态。","The window remembers its position, size and maximized state.")}</Text>
      <Text style={hint()}>{"0.37.0   "+t("定位批注与 PDF 原页，支持撤销评分","Locate notes and PDF pages, undo a grade")}</Text>
      <Text style={hint()}>{"0.36.0   "+t("筛选收藏和摘录，调整随机阅读范围","Filter favorites and excerpts, customize shuffle")}</Text>
      <Disclosure id="older-releases" phone={d.phone} icon="history" label={t("早期版本","Earlier versions")} open={older()} press={()=>older.set(!older())}/>
      {older()?<View style={{gap:8}}>
      <Text style={hint()}>{"0.35.0   "+t("上节提示、跨页搜索、摘录筛选与批注重新定位","Section context, grouped results, excerpt filters and passage repair")}</Text>
      <Text style={hint()}>{"0.34.0   "+t("书架、阅读历史、遮挡回顾与备份说明","Shelf, history, answer review and backup details")}</Text>
      <Text style={hint()}>{"0.33.0   "+t("选字遮挡与相关内容","Hide answers and explore related notes")}</Text>
      <Text style={hint()}>{"0.31.0   "+t("顺着读、分篇续读和单篇恢复","Reading paths, document positions and note recovery")}</Text>
      <Text style={hint()}>{"0.30.0   "+t("切换阅读模式、文件夹混读和更新预览","Reading modes, mixed folders and change previews")}</Text>
      <Text style={hint()}>{"0.29.0   "+t("原文连读、稍后再遇和原件检查","Continuous reading, snooze and source checks")}</Text>
      <Text style={hint()}>{"0.28.1   "+t("记住单文件 PDF 的原件位置，重启后可直接查看原页","Keep original PDF locations across restarts")}</Text>
      <Text style={hint()}>{"0.28.0   "+t("分卡上下文、随机续读和文件夹迁移","Card context, shuffle resume and folder relocation")}</Text>
      {!d.phone?<Text style={hint()}>{"0.27.1   "+t("修复普通用户安装和切换权限后的原件定位","Per-user setup and original note locations")}</Text>:null}
      <Text style={hint()}>{"0.27.0   "+t("阅读范围、原件联动与跨端续读","Reading scope, original files and resume")}</Text>
      <Text style={hint()}>{"0.26.0   "+t("搜索定位、最近浏览与打开原笔记","Search navigation, recent cards and original notes")}</Text>
      <Text style={hint()}>{"0.24.0   "+t("重整设置，将存储、备份与诊断分开","Separate settings for storage, backup and diagnostics")}</Text>
      {d.phone?<Text style={hint()}>{"0.23.3   "+t("记住随机阅读，表格和代码滑到边缘后可切卡","Remember shuffle and turn cards at table and code edges")}</Text>:null}
      <Text style={hint()}>{"0.23.2   "+t("优化批注编辑与备份、缓存管理","Simpler notes, backups and image settings")}</Text>
      <Text style={hint()}>{"0.23.1   "+t("自定义图片缓存上限与回收站管理","Custom cache limits and trash management")}</Text>
      <Text style={hint()}>{"0.23.0   "+t("书架、回顾、搜索与设置改版","Updated shelves, review, search and settings")}</Text>
      <Text style={hint()}>{"0.22.0   "+t("章节目录、书架分组、批注练习和备份策略","Chapters, shelves, recall and backup settings")}</Text>
      <Text style={hint()}>{"0.18.1   "+t("图片手势、按日日志","Image gestures and daily logs")}</Text>
      <Text style={hint()}>{"0.18.0   "+t("增量同步、恢复点、应用更新","Delta sync, recovery and updates")}</Text>
      </View>:null}
    </View>:null}
  </View>;
}

export function CareStatus(p:{transfer:Transfer;about?:boolean}){
  const d=p.transfer.dav;
  return <View style={{gap:8}}>
    {d.status()||d.error()?<Text style={{...hint(),color:d.error()?palette().danger:palette().accent,userSelect:"text"}}>{d.error()||d.status()}</Text>:null}
    {p.about&&d.update()?.notes?<Text style={{...hint(),userSelect:"text"}}>{d.update()?.notes}</Text>:null}
    {p.about&&d.busy()&&d.activity()===t("应用更新","App update")?<Text style={hint()}>{d.percent()?t("下载并校验 ","Downloading ")+d.percent()+"%":t("正在检查发布信息…","Checking release…")}</Text>:null}
    {d.retry()&&d.retry()!=="delta"&&!!p.about===(d.retry()==="checkUpdate"||d.retry()==="installUpdate")?<Button id="retry-care" label={t("重试上次任务","Retry")} disabled={d.busy()} press={()=>{const op=d.retry();if(op&&op!=="delta")d.maintain(op);}}/>:null}
    {!p.about&&d.review()?<Text style={{...hint(),color:palette().warning}}>{t("远端变化待确认，请在 WebDAV 中重新同步并预览。","Pending remote changes. Sync to preview.")}</Text>:null}
  </View>;
}

export function DataTools(p:{transfer:Transfer;disabled:boolean;recovery?:boolean}){
  const d=p.transfer.dav,log=d.log;
  const expanded=signal(false);
  const latest=()=>d.points()[0];
  return <View style={{gap:12}}>
    {p.recovery&&log.opened()?<View style={{height:360}}><LogPanel transfer={p.transfer}/></View>:d.preview()?<View style={{minHeight:320}}><DavPanel transfer={p.transfer}/></View>:<View style={{gap:12}}>
      {!p.recovery?<View style={{gap:4}}>
        <View style={{...row,gap:12,paddingHorizontal:12,paddingVertical:12,borderRadius:8,backgroundColor:palette().side}}>
          <View style={{flex:1,gap:4}}>
            <Text style={{...title(),fontSize:17}}>{t("本机恢复点","Local recovery")}</Text>
            {d.bytes().length?<Text style={{...hint(),fontVariant:"tabular-nums"}}>{t("已用空间 ","Used ")+size(d.bytes().reduce((n,v)=>n+v,0))}</Text>:null}
            <Text style={hint()}>{latest()?t("最近恢复点 ","Last restore point ")+date(latest()):t("备份后可从这里恢复到新库。","Back up here to restore into a new library.")}</Text>
          </View>
          <Button id="backup-now" primary label={t("立即备份","Back up now")} disabled={p.disabled} press={()=>d.maintain("backup")}/>
        </View>
        <BackupPlan transfer={p.transfer}/>
        {latest()?<Disclosure id="recovery-list" label={t("恢复备份","Restore backup")} phone={false} icon="history" detail={d.points().length+t(" 份"," copies")}
          open={expanded()} press={()=>expanded.set(!expanded())}/>:null}
      </View>:d.points().length?<View style={{gap:10}}>
        <Text style={title()}>{t("本机恢复点","Local recovery")}</Text>
        <Text style={hint()}>{t("从最近的可用备份重建搜索索引，预览后再打开副本。当前库不会被修改。","Reindex the newest valid backup in a separate library for preview.")}</Text>
        <Button id="startup-repair" label={t("查找并修复副本","Find and repair a copy")} disabled={p.disabled} press={()=>d.maintain("repair")}/>
      </View>:null}
      {p.recovery||expanded()?d.points().length?d.points().map((id,i)=><View style={{...row,paddingVertical:4,borderBottomWidth:d.phone?0:1,borderColor:palette().line}}>
        <Text style={{...hint(),flex:1}}>{date(id)}</Text>
        <Button id={"point-"+i} label={t("预览恢复","Preview")} disabled={p.disabled} press={()=>d.maintain("recover",id)}/>
      </View>):<Text style={hint()}>{t("暂无本机备份","No local backups yet")}</Text>:null}
      <CareStatus transfer={p.transfer}/>
      {!p.recovery?<View style={divider()}><BackupActions transfer={p.transfer} disabled={p.disabled}/></View>:
        <LogEntry transfer={p.transfer}/>}
    </View>}
  </View>;
}

function LogEntry(p:{transfer:Transfer}){
  const log=p.transfer.dav.log;
  return <View style={divider()}>
    <View style={{...row,gap:12}}>
      <View style={{flex:1,gap:5}}>
        <Text style={title()}>{t("运行日志","Activity log")}</Text>
        <Text style={hint()}>{t("仅存本机，每天一个文件，保留 30 天。","Stored locally. One file per day, kept for 30 days.")}</Text>
      </View>
      <Button id="event-log" label={t("查看日志","View log")} press={log.show}/>
    </View>
    {log.failed()?<Text style={{...hint(),color:palette().danger}}>{t("日志读写失败","Cannot access logs")}</Text>:null}
  </View>;
}

export function AboutPanel(p:{transfer:Transfer;disabled:boolean;logo:Parameters<typeof Image>[0]["src"]}){
  const d=p.transfer.dav;
  const bridge=d.phone&&appInfo().name==="FeedLearnBridge";
  const portable=d.channel==="portable"||d.channel==="compact";
  const edition=d.phone?"Android":d.channel==="setup"?t("Windows 安装版","Windows installer"):d.channel==="compact"?t("精简便携版","Compact portable"):t("标准便携版","Portable");
  const version=d.current.replace(/-rc\.(\d+)$/," RC$1");
  return <Scroll testID="about-scroll" style={{flex:1}}>
    <View style={{gap:14,paddingTop:d.phone?16:4,paddingBottom:24}}>
      <View style={{...row,gap:10}}>
        <Image src={p.logo} style={{width:d.phone?36:44,height:d.phone?36:44}}/>
        <View style={{flex:1,gap:5}}>
          <Text style={{...title(),fontSize:d.phone?19:22}}>FeedLearn</Text>
          <Text style={hint()}>{edition+"  ·  "+version}</Text>
        </View>
        {!bridge&&d.channel!=="disabled"?<Button id="check-update" label={t("检查更新","Check for updates")} disabled={p.disabled} press={()=>d.maintain("checkUpdate")}/>:null}
      </View>
      {bridge?<Text style={{...hint(),color:palette().warning}}>{t("旧签名过渡版。请先把完整备份导出到应用外，核对备份后再更换安装包。","Migration build. Export and verify a full backup outside the app before switching packages.")}</Text>:
        d.channel==="disabled"?<Text style={hint()}>{t("测试版 · 请手动更新","Test build · Update manually")}</Text>:d.current.includes("-rc.")?<Text style={hint()}>{t("候选版 · 仅检查已公开的正式更新","Release candidate · Checks for public stable updates only")}</Text>:null}
      <CareStatus transfer={p.transfer} about/>
      {d.update()?<Button primary id="install-update" label={(portable?t("保存便携版 ZIP ","Save portable ZIP "):t("下载并安装 ","Download and install "))+d.update()?.version+" · "+Math.ceil((d.update()?.size??0)/1048576)+" MB"} disabled={p.disabled} press={()=>d.maintain("installUpdate")}/>:null}
      {portable&&(d.update()||d.savedZip())?<View style={{gap:8}}>
        <Text style={hint()}>{t("当前知识库 · ","Current library · ")+d.updateLibrary()}</Text>
        <Text style={hint()}>{t("完全退出后再解压。保留 library 和 .local 文件，换目录后请打开原库。","Quit before extracting. Keep library and .local files. Reopen your library if you move the app.")}</Text>
        {d.savedZip()?<Button id="update-folder" label={t("打开保存目录","Open download folder")} press={d.showUpdateFolder}/>:null}
      </View>:null}
      <Versions transfer={p.transfer}/>
      <LogEntry transfer={p.transfer}/>
    </View>
  </Scroll>;
}

export function LogPanel(p:{transfer:Transfer;workspace?:boolean}){
  const d=p.transfer.dav,log=d.log;
  const errors=signal(false),confirm=signal(false),limit=signal(40);
  const index=()=>log.dates().indexOf(log.selected());
  const query=signal(""),level=signal(0),copied=signal("");
  const severity=(v:string)=>v==="conflict"||v==="interrupted"?1:issue(v)?2:0;
  const entries=computed(()=>log.entries().filter(e=>(!errors()||issue(e.result))&&(!level()||level()===severity(e.result)+1)&&
    [label(e.event),e.event,label(e.result),e.result,date(e.time)].join(" ").toLowerCase().includes(query().trim().toLowerCase())));
  async function copy(report:boolean){
    const rows=entries();
    const text=report?["FeedLearn "+d.current+(d.phone?" Android":" Windows"),log.selected()+" · "+rows.length+" events",
      ...rows.filter(e=>issue(e.result)).slice(0,40).map(e=>[date(e.time),e.event,e.result,e.duration+"ms"].join(" "))].join("\n"):
      rows.map(e=>[date(e.time),e.event,e.result,e.count,e.duration+"ms"].join(" ")).join("\n");
    try{copied.set(await Clipboard.writeText(text)==="failed"?tr("复制失败"):tr("已复制"));}
    catch{copied.set(tr("复制失败"));}
  }
  function shift(step:number){
    const target=log.dates()[index()+step];
    if(target){log.select(target);limit.set(40);confirm.set(false);}
  }
  const number=()=>({...hint(),fontVariant:"tabular-nums"} as const);
  const column=()=>({...number(),width:d.phone?64:96,textAlign:"right"} as const);
  const separator=()=>({borderBottomWidth:1,borderColor:palette().line});
  const file=()=> "feedlearn-"+log.selected()+".log";
  return <Scroll style={{flex:1}}>
    <View testID="log-panel" style={{gap:12,paddingTop:d.phone?8:0,paddingBottom:24}}>
      {!p.workspace?<View style={{...row,gap:12}}>
        <Button id="event-log" label={t("返回","Back")} press={()=>log.opened.set(false)}/>
        <Text style={{color:palette().ink,fontSize:d.phone?17:20,fontWeight:"600",flex:1}}>{t("运行日志","Activity log")}</Text>
      </View>:null}
      <View style={{...row,flexWrap:"wrap",backgroundColor:palette().raised,padding:10,borderRadius:10}}>
        <Button id="log-older" label="‹" disabled={index()<0||index()+1>=log.dates().length} press={()=>shift(1)}/>
        <Text style={{...number(),fontSize:15,fontWeight:"600",color:palette().ink}}>{log.selected()}</Text>
        <Button id="log-newer" label="›" disabled={index()<=0} press={()=>shift(-1)}/>
        <View style={{flex:1}}/>
        <Text style={hint()}>{entries().length+t(" 条记录"," events")+(d.phone?"":t("  ·  本机保留 30 天","  ·  Kept locally for 30 days"))}</Text>
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Input testID="log-find" placeholder={t("搜索操作、结果、时间","Search events")} value={query()} onChange={e=>{query.set(e.value);limit.set(40);}} style={{flex:1,minWidth:d.phone?"100%":180,height:d.phone?44:40,color:palette().ink,backgroundColor:palette().control,paddingHorizontal:9,borderRadius:6}}/>
        {[t("全部","All"),t("信息","Info"),t("警告","Warn"),t("错误","Error")].map((label,i)=><Button id={"log-level-"+i} label={label} selected={!errors()&&level()===i} press={()=>{errors.set(false);level.set(i);limit.set(40);}}/>)}
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="log-copy" label={t("复制结果","Copy results")} disabled={!entries().length} press={()=>void copy(false)}/>
        <Button id="log-diagnose" label={t("复制诊断报告","Copy diagnostics")} press={()=>void copy(true)}/>
        <Text style={hint()}>{copied()}</Text>
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="log-errors" label={t("只看异常","Errors only")} selected={errors()} press={()=>{errors.set(!errors());level.set(0);limit.set(40);}}/>
        {!d.phone?<View style={{flex:1}}/>:null}
        <Button id="log-export" label={t("导出当天","Export day")} disabled={!log.entries().length||p.transfer.busy()} press={()=>d.maintain("exportLog")}/>
        <Button id="log-clear" label={t("清空","Clear")} disabled={!log.dates().length||p.transfer.busy()} press={()=>confirm.set(true)}/>
      </View>
      {confirm()?<View style={{...row,flexWrap:"wrap",padding:12,backgroundColor:palette().dangerBg,borderRadius:8}}>
        <Text style={{...hint(),color:palette().ink}}>{t("清空当前库全部日期的日志？","Clear all days in this library?")}</Text>
        <Button id="log-cancel" label={tr("取消")} press={()=>confirm.set(false)}/>
        <Button id="log-confirm" label={t("确认清空","Clear all")} danger press={()=>{log.clear();confirm.set(false);}}/>
      </View>:null}
      {log.failed()?<Text style={{...hint(),color:palette().danger}}>{t("无法读写日志，请检查存储权限或空间","Cannot read or write logs. Check storage.")}</Text>:null}
      {d.activity()===t("导出日志","Export log")?<Text style={{...hint(),color:d.error()?palette().danger:palette().accent}}>{d.error()||d.status()}</Text>:null}
      <View>
        <View style={{...row,...separator(),paddingHorizontal:d.phone?0:12,minHeight:36,backgroundColor:d.phone?"transparent":palette().control}}>
          <Text style={{...hint(),width:d.phone?60:88}}>{t("时间","Time")}</Text>
          <Text style={{...hint(),flex:1}}>{t("操作","Action")}</Text>
          <Text style={{...hint(),flex:1}}>{t("结果","Result")}</Text>
          {!d.phone?<Text style={column()}>{t("数量","Count")}</Text>:null}
          <Text style={column()}>{t("耗时","Duration")}</Text>
        </View>
        {entries().length?entries().slice(0,limit()).map(e=><View hoverStyle={{backgroundColor:palette().hover}}
          style={{...row,...separator(),paddingHorizontal:d.phone?0:12,paddingVertical:12,minHeight:44,backgroundColor:issue(e.result)?palette().dangerBg:palette().surface}}>
          <Text style={{...number(),width:d.phone?60:88}}>{date(e.time).slice(-8)}</Text>
          <Text style={{fontSize:14,lineHeight:20,flex:1,color:palette().ink}}>{label(e.event)+(d.phone&&e.count?" × "+e.count:"")}</Text>
          <Text style={{...hint(),flex:1,color:issue(e.result)?palette().danger:e.result==="ok"?palette().accent:palette().muted}}>{label(e.result)}</Text>
          {!d.phone?<Text style={column()}>{e.count||"—"}</Text>:null}
          <Text style={column()}>{e.duration>=1000?(e.duration/1000).toFixed(1)+" s":e.duration?e.duration+" ms":"—"}</Text>
        </View>):<Text style={{...hint(),textAlign:"center",paddingVertical:32}}>{errors()?t("当天没有异常记录","No errors on this day"):t("当天暂无日志","No events on this day")}</Text>}
      </View>
      {entries().length>limit()?<Button id="log-more" label={t("显示更多","Show more")} press={()=>limit.set(limit()+40)}/>:null}
      <Text style={{...hint(),userSelect:"text"}}>{d.phone?t("仅保存在本机，保留 30 天","On this device for 30 days"):
        (p.transfer.directory?p.transfer.directory+"/logs/"+file():t("临时知识库","Temporary library"))}</Text>
    </View>
  </Scroll>;
}
