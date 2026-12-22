import { computed,signal,Text,View,Scroll } from "nsh";
import { Dialog } from "nsh/base";
import { Button,box,row,palette,hint } from "../Ui";
import { tr } from "./i18n";
import type { createReader } from "../reader";

export function createTasks(r:ReturnType<typeof createReader>){
  const opened=signal(false);
  const list=computed(()=>{
    const all:{name:string;info:string;cancel?:()=>void}[]=[];
    const add=(name:string,info:string,cancel?:()=>void)=>all.push({name,info,cancel});
    const c=r.imageCache,cache=c.progress(),file=r.folder.progress(),copy=r.imports.progress(),pdf=r.pdf.progress();
    if(c.busy()||cache)add(tr("图片与缓存"),(c.busy()?tr("处理中…"):cache?.cancelled?tr("已停止"):tr("已完成"))+
      " "+(cache?.done??0)+"/"+(cache?.total??0)+" · "+tr("失败 {0}",cache?.failed??0),c.busy()?c.cancel:undefined);
    if(c.scanning())add(tr("图片与缓存"),tr("检查中…"));
    if(r.folder.scanning())add(tr("文件夹管理"),file?file.completed+"/"+file.total:tr("检查中…"),r.folder.reset);
    if(r.folder.watch.busy())add(tr("目录监测"),tr("检查中…"),r.folder.watch.pause);
    if(r.feeds.refreshing()||r.feeds.status())add(tr("订阅管理"),r.feeds.status(),r.feeds.refreshing()?r.feeds.stop:undefined);
    if(r.overlay()==="pdf")add(tr("导入 PDF"),pdf.done+"/"+pdf.total,r.close);
    for(const task of [r.imports,r.notes.images]){
      if(task.busy()){
        const progress=task===r.imports?copy:task.progress();
        add(tr("保存插图"),progress?progress.done+"/"+progress.total:tr("处理中…"),r.close);
      }
    }
    if(r.transfer.dav.busy())add("WebDAV",r.transfer.dav.status());
    return all;
  });
  return {list,opened,open:()=>opened.set(true),close:()=>opened.set(false)};
}
export function TaskCenter(p:{tasks:ReturnType<typeof createTasks>}){
  const t=p.tasks;
  return <Dialog open={t.opened()} onOpenChange={e=>{if(!e.open)t.close();}} style={box} backdropStyle={{backgroundColor:palette().dim}}>
    <View style={{width:520,maxHeight:480,gap:14,padding:24,borderRadius:12,backgroundColor:palette().surface,cursor:"default"}}>
      <View style={row}><Text style={{fontSize:19,fontWeight:"700",color:palette().ink,flex:1}}>{tr("后台任务")}</Text>
        <Button id="tasks-close" label={tr("关闭")} press={t.close}/></View>
      {!t.list().length?<Text style={hint()}>{tr("暂无后台任务")}</Text>:null}
      <Scroll style={{maxHeight:350}}>{t.list().map(task=><View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingVertical:12}}>
        <View style={{flex:1,gap:6}}>
          <Text style={{fontSize:15,color:palette().ink}}>{task.name}</Text>
          <Text style={hint()}>{task.info}</Text>
        </View>
        {task.cancel?<Button id={"task-stop-"+task.name} label={tr("停止")} press={()=>{task.cancel?.();t.close();}}/>:null}
      </View>)}</Scroll>
    </View>
  </Dialog>;
}
