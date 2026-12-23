import {signal,Text,View} from "nsh";
import {Button,hint,palette,row} from "../../Ui";
import {local as t,tr} from "../i18n";
import type {createReader} from "../../reader";
import {DavPanel} from "./TransferPanel";

type Transfer=ReturnType<typeof createReader>["transfer"];
function date(time:number){
  const d=new Date(time);
  return d.getFullYear()+"-"+[d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-")+" "+
    [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,"0")).join(":");
}
const names:Record<string,string>={
  startup:"启动",library:"知识库",operation:"操作",import:"导入",folder:"扫描目录",feeds:"订阅刷新",images:"图片缓存",snapshot:"快照",complete:"完整备份",
  restore:"恢复备份",export:"导出备份",backup:"本机备份",recover:"恢复预览",switch:"切换或另存",delta:"增量同步",sync:"版本比较",list:"远端列表",test:"测试连接",
  upload:"上传",download:"下载",checkUpdate:"检查更新",installUpdate:"请求安装",exportLog:"导出日志",save:"保存连接",forget:"删除连接",load:"载入连接",
  pdf:"导入 PDF",watch:"监控",start:"开始",ok:"完成",cancel:"取消",failed:"失败",permission:"权限不足",storage:"存储异常",network:"网络异常",
  conflict:"冲突",validation:"校验失败",interrupted:"中断",merged:"已合并"
};
const label=(key:string)=>t(names[key]??key,key);
const issue=(result:string)=>!["ok","start","cancel","merged"].includes(result);
export function DataTools(p:{transfer:Transfer;disabled:boolean;recovery?:boolean}){
  const d=p.transfer.dav,log=d.log;
  const open=signal(false),errors=signal(false),confirm=signal(false),limit=signal(10);
  const entries=()=>log.entries().filter(e=>!errors()||issue(e.result));
  const title=()=>({fontSize:15,fontWeight:"600",color:palette().ink} as const);
  const wrap={...row,flexWrap:"wrap"} as const;
  return <View style={{gap:10}}>
    {d.preview()?<View style={{minHeight:320}}><DavPanel transfer={p.transfer}/></View>:<View style={{gap:10}}>
      <Text style={title()}>{t("本机恢复点","Local recovery")}</Text>
      {!p.recovery?<View style={{gap:8}}>
        <Text style={hint()}>{t("使用期间每天自动备份一次，保留最近 3 份。恢复时会另建知识库。","Daily while in use. Keep three copies. Restore into a new library.")}</Text>
        <View style={wrap}>
          <Button id="auto-backup" label={d.enabled()?t("自动备份已开","Daily backup on"):t("自动备份已关","Daily backup off")} selected={d.enabled()} press={()=>void d.auto(!d.enabled())}/>
          <Button id="backup-now" label={t("立即备份","Back up now")} disabled={p.disabled} press={()=>d.maintain("backup")}/>
        </View>
      </View>:null}
      {d.points().length?d.points().map((id,i)=><View style={row}>
        <Text style={{...hint(),flex:1}}>{date(id)}</Text>
        <Button id={"point-"+i} label={t("预览恢复","Preview")} disabled={p.disabled} press={()=>d.maintain("recover",id)}/>
      </View>):<Text style={hint()}>{t("暂无本机备份","No local backups yet")}</Text>}
      {!p.recovery?<View style={{gap:8}}>
        <View style={row}>
          <Text style={{...title(),flex:1}}>{"FeedLearn "+d.current}</Text>
          <Button id="check-update" label={t("检查更新","Check for updates")} disabled={p.disabled} press={()=>d.maintain("checkUpdate")}/>
        </View>
        {d.update()?<Button id="install-update" label={t("下载并安装 ","Download and install ")+d.update()?.version+" · "+Math.ceil((d.update()?.size??0)/1048576)+" MB"} disabled={p.disabled} press={()=>d.maintain("installUpdate")}/>:null}
      </View>:null}
      {d.status()||d.error()?<Text style={{...hint(),color:d.error()?palette().danger:palette().accent,userSelect:"text"}}>{d.error()||d.status()}</Text>:null}
      <View style={row}>
        <Text style={{...title(),flex:1}}>{t("运行日志","Activity log")}</Text>
        <Button id="event-log" label={open()?t("收起","Hide"):t("查看日志","View log")} press={()=>{open.set(!open());confirm.set(false);}}/>
      </View>
      {log.failed()?<Text style={{...hint(),color:palette().danger}}>{t("日志读写失败","Cannot access log storage")}</Text>:null}
      {open()?<View style={{gap:8}}>
        <Text style={hint()}>{t("仅本机保存最近 300 条操作和结果，不记录正文和连接信息。","Last 300 events on this device. No note text or account details.")}</Text>
        <View style={wrap}>
          <Button id="log-errors" label={t("只看异常","Errors only")} selected={errors()} press={()=>errors.set(!errors())}/>
          <Button id="log-export" label={t("导出","Export")} disabled={p.disabled} press={()=>d.maintain("exportLog")}/>
          <Button id="log-clear" label={confirm()?t("确认清空","Confirm clear"):t("清空","Clear")} danger={confirm()} press={()=>{if(confirm())log.clear();confirm.set(!confirm());}}/>
          {confirm()?<Button id="log-cancel" label={tr("取消")} press={()=>confirm.set(false)}/>:null}
        </View>
        {entries().length?entries().slice(0,limit()).map(e=><View style={{gap:2}}>
          <Text style={{...hint(),color:issue(e.result)?palette().danger:palette().ink}}>{label(e.event)+" · "+label(e.result)+(e.count?" × "+e.count:"")}</Text>
          <Text style={hint()}>{date(e.time)+(e.duration?" · "+e.duration+" ms":"")}</Text>
        </View>):<Text style={hint()}>{t("没有相关记录","No matching events")}</Text>}
        {entries().length>limit()?<Button id="log-more" label={t("显示更多","Show more")} press={()=>limit.set(limit()+20)}/>:null}
      </View>:null}
    </View>}
  </View>;
}
