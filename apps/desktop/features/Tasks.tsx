import { computed,linkedSignal,windowSize,signal,Text,View,Scroll } from "nsh";
import { Popover } from "nsh/base";
import { clickable, Button,IconButton,popupSurface,box,row,palette,hint,HintView } from "../Ui";
import { Icon } from "../Art";
import { local,tr } from "./i18n";
import type { createReader } from "../reader";

export function createTasks(r:ReturnType<typeof createReader>){
  const opened=signal(false);
  const list=computed(()=>{
    const all:{name:string;info:string;cancel?:()=>void;active:boolean;toast:boolean}[]=[];
    const add=(name:string,info:string,cancel?:()=>void,active=true,toast=false)=>all.push({name,info,cancel,active,toast});
    const c=r.imageCache,cache=c.progress(),file=r.folder.progress(),copy=r.imports.progress(),pdf=r.pdf.progress();
    if(c.busy()||cache)add(tr("图片与缓存"),(c.busy()?tr("处理中…"):cache?.cancelled?tr("已停止"):tr("已完成"))+
      " "+(cache?.done??0)+"/"+(cache?.total??0)+" · "+tr("失败 {0}",cache?.failed??0),c.busy()?c.cancel:undefined,c.busy(),
        !(r.overlay()==="settings"&&r.settingsPage()==="images"));
    if(r.folder.scanning())add(local("本地来源","Local sources"),file?file.completed+"/"+file.total:tr("检查中…"),r.folder.reset,true,r.overlay()!=="folder");
    else if(r.folder.scanError())add(local("本地来源","Local sources"),r.folder.scanError(),undefined,false);
    else if(r.folder.scan())add(local("本地来源","Local sources"),local("扫描完成，请到本地来源查看变更","Review changes in Local sources"),undefined,false);
    if(r.folder.watch.busy())add(tr("目录监测"),tr("检查中…"),r.folder.watch.pause,true,true);
    if(r.feeds.refreshing()||r.feeds.status())add(tr("订阅管理"),r.feeds.status(),r.feeds.refreshing()?r.feeds.stop:undefined,r.feeds.refreshing(),r.overlay()!=="feeds");
    if(r.overlay()==="pdf")add(tr("导入 PDF"),pdf.done+"/"+pdf.total,r.close);
    for(const task of [r.imports,r.notes.images]){
      if(task.busy()){
        const progress=task===r.imports?copy:task.progress();
        add(tr("保存插图"),progress?progress.done+"/"+progress.total:tr("处理中…"),r.close);
      }
    }
    const d=r.transfer.dav;
    if(d.busy())add(d.activity()||"WebDAV",d.status());
    else if(r.phone&&d.outcome())add(d.activity(),d.error()||d.summary()||d.status()||
      (d.outcome()==="cancel"?tr("已停止"):d.outcome()==="failed"?local("失败","Failed"):tr("已完成")),undefined,false);
    return all;
  });
  // Keep completed runs in the task center only. A stored status is not live work.
  const running=computed(()=>list().filter(t=>t.active));
  const background=computed(()=>running().filter(t=>t.toast));
  // Progress ticks must not reopen a dismissed notification.
  const kinds=computed(()=>background().map(task=>task.name).join("|"));
  const hidden=linkedSignal(()=>{kinds();return false;});
  const inPanel=()=>r.study.opened()||!!r.overlay()&&r.overlay()!=="detail";
  const showingResult=()=>!!r.notice()||!!r.study.manage.undo();
  return {shortcut:()=>r.controls.label("tasks"),showingResult,inPanel,list,running,background,hidden,opened,open:()=>opened.set(true),close:()=>opened.set(false)};
}
export type Tasks=ReturnType<typeof createTasks>;

export function TaskButton(p:{tasks:Tasks;workspace?:boolean}){
  const n=()=>p.tasks.running().length;
  const t=p.tasks;
  return <View>{n()||t.opened()?<Popover open={t.opened()&&!!p.workspace===t.inPanel()} onOpenChange={e=>e.open?t.open():t.close()}
    placement="bottom" align="end" offset={6} popupStyle={popupSurface()}
    trigger={<HintView testID={p.workspace?"dialog-tasks":"tasks"} role="button"
    accessibilityLabel={tr("后台任务")} hint={tr("后台任务")+" · "+t.shortcut()}
    hoverStyle={{backgroundColor:palette().hover}} style={{...row,...box,userSelect:"none",opacity:n()||t.opened()?1:0.75,gap:4,height:34,paddingHorizontal:8,borderRadius:6}}>
    <Icon name="tasks" color={n()?palette().accent:palette().muted} size={n()?18:16}/>
    {n()?<Text style={{fontSize:13,color:palette().accent,fontWeight:"700"}}>{n()}</Text>:null}
  </HintView>}>
    <TaskCenter tasks={t}/>
  </Popover>:null}</View>;
}
export function TaskToast(p:{tasks:Tasks}){
  const t=p.tasks;
  const first=()=>t.background()[0];
  return <View style={{position:"absolute",bottom:t.showingResult()?154:74,right:16,zIndex:24}}>
    {first()&&!t.hidden()&&!t.opened()?<View testID="task-toast" style={{...row,gap:8,width:286,padding:10,
        borderRadius:9,backgroundColor:palette().surface,borderWidth:1,borderColor:palette().strongBorder,boxShadow:"0 4px 14px #162c2620"}}>
      <View testID="task-details" role="button" onPress={t.open} style={{...row,flex:1,...clickable}}>
        <Icon name="tasks" color={palette().accent} size={18}/>
        <View style={{flex:1,gap:3}}>
          <Text style={{fontSize:14,fontWeight:"600",color:palette().ink,numberOfLines:1}}>
            {first()?.name+(t.background().length>1?"  +"+(t.background().length-1):"")}
          </Text>
          <Text style={{...hint(),numberOfLines:2}}>{first()?.info||tr("处理中…")}</Text>
        </View>
      </View>
      <HintView testID="task-dismiss" role="button" accessibilityLabel={tr("收起提示")} hint={tr("收起提示")}
        onPress={()=>t.hidden.set(true)} style={{...box,userSelect:"none",width:27,height:28}}>
        <Icon name="close" size={15} color={palette().muted}/>
      </HintView>
    </View>:null}
  </View>;
}

export function TaskCenter(p:{tasks:ReturnType<typeof createTasks>}){
  const t=p.tasks;
  return <View testID="task-popup" style={{width:Math.min(362,windowSize().width-24),gap:12,padding:16}}>
      <View style={row}><Icon name="tasks" size={20} color={palette().accent}/><Text style={{fontSize:17,fontWeight:"600",color:palette().ink,flex:1}}>{tr("后台任务")}</Text>
        <IconButton icon="close" id="tasks-close" label={tr("关闭")} press={t.close}/></View>
      {!t.list().length?<Text style={{...hint(),paddingVertical:22,textAlign:"center"}}>{tr("暂无后台任务")}</Text>:null}
      {t.list().length?<Scroll style={{maxHeight:Math.min(300,windowSize().height*0.55)}}>{t.list().map(task=><View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingVertical:12}}>
        <View style={{flex:1,gap:6}}>
          <Text style={{fontSize:15,fontWeight:"500",color:task.active?palette().accent:palette().ink}}>{task.name}</Text>
          <Text style={hint()}>{task.info}</Text>
        </View>
        {task.cancel?<Button id={"task-stop-"+task.name} label={tr("停止")} press={()=>{task.cancel?.();t.close();}}/>:null}
      </View>)}</Scroll>:null}
    </View>;
}
