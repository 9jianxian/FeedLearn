import {computed,Scroll,signal,Text,View} from "nsh";
import {Button,hint,palette,row} from "../../Ui";
import {local as t,tr} from "../i18n";
import type {createReader} from "../../reader";
import {DavPanel} from "./TransferPanel";

type Transfer=ReturnType<typeof createReader>["transfer"];
export function date(time:number){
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
  const title=()=>({fontSize:15,fontWeight:"600",color:palette().ink} as const);
  const wrap={...row,flexWrap:"wrap"} as const;
  return <View style={{gap:12}}>
    {p.recovery&&log.opened()?<View style={{height:360}}><LogPanel transfer={p.transfer}/></View>:d.preview()?<View style={{minHeight:320}}><DavPanel transfer={p.transfer}/></View>:<View style={{gap:10}}>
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
      <View style={{...row,paddingTop:12,borderTopWidth:1,borderColor:palette().line}}>
        <View style={{flex:1,gap:4}}>
          <Text style={title()}>{t("运行日志","Activity log")}</Text>
          <Text style={hint()}>{t("每天一个文件，保留最近 30 天","One file per day, kept for 30 days")}</Text>
        </View>
        <Button id="event-log" label={t("查看日志","View log")} press={log.show}/>
      </View>
      {log.failed()?<Text style={{...hint(),color:palette().danger}}>{t("日志读写失败","Cannot access logs")}</Text>:null}
    </View>}
  </View>;
}

export function LogPanel(p:{transfer:Transfer;workspace?:boolean}){
  const d=p.transfer.dav,log=d.log;
  const errors=signal(false),confirm=signal(false),limit=signal(40);
  const index=()=>log.dates().indexOf(log.selected());
  const entries=computed(()=>log.entries().filter(e=>!errors()||issue(e.result)));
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
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="log-older" label="‹" disabled={index()<0||index()+1>=log.dates().length} press={()=>shift(1)}/>
        <Text style={{...number(),fontSize:15,fontWeight:"600",color:palette().ink}}>{log.selected()}</Text>
        <Button id="log-newer" label="›" disabled={index()<=0} press={()=>shift(-1)}/>
        <View style={{flex:1}}/>
        <Text style={hint()}>{entries().length+t(" 条记录"," events")+(d.phone?"":t("  ·  本机保留 30 天","  ·  Kept locally for 30 days"))}</Text>
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="log-errors" label={t("只看异常","Errors only")} selected={errors()} press={()=>{errors.set(!errors());limit.set(40);}}/>
        {!d.phone?<View style={{flex:1}}/>:null}
        <Button id="log-export" label={t("导出当天","Export day")} disabled={!log.entries().length||p.transfer.busy()} press={()=>d.maintain("exportLog")}/>
        <Button id="log-clear" label={t("清空","Clear")} disabled={!log.dates().length||p.transfer.busy()} press={()=>confirm.set(true)}/>
      </View>
      {confirm()?<View style={{...row,flexWrap:"wrap",padding:12,backgroundColor:palette().control,borderRadius:8}}>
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
          style={{...row,...separator(),paddingHorizontal:d.phone?0:12,paddingVertical:12,minHeight:44}}>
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
