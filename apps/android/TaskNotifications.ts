import {cleanup,effect,lifecycle,untracked} from "nsh";
import {t,type Phone} from "./reader";
import {tr} from "../desktop/features/i18n";

// Never send file names, URLs, server responses or exception text to the lock screen.
export function useTaskNotifications(p:Phone){
  const tasks=p.tasks;
  let prior:string[]=[],last="",timer:number|undefined;
  function open(){
    if(p.r.phoneTasks("")){
      p.closeSheet();
      tasks.open();
    }
  }
  effect(()=>{
    if(lifecycle()==="active")untracked(open);
  });
  effect(()=>{
    const running=tasks.running(),names=running.map(task=>task.name);
    const finished=prior.filter(name=>!names.includes(name));
    const result=finished.map(name=>{
      const state=tasks.list().find(item=>!item.active&&item.name===name);
      const d=p.r.transfer.dav,result=d.activity()===name?d.outcome():"";
      if(result==="conflict")return name+t("有冲突，请查看预览"," needs review");
      if(result==="ok"&&d.preview())return t("校验通过，请确认是否恢复","Verified. Review before restoring.");
      const failed=result==="failed"||name===t("本地来源","Local sources")&&p.r.folder.scanError()||
        name===tr("图片与缓存")&&(p.r.imageCache.error()||p.r.imageCache.progress()?.failed)||
        name===tr("目录监测")&&p.r.folder.watch.error()||/失败 [1-9]|[1-9]\d* failed/i.test(state?.info??"");
      const stopped=result==="cancel"||state&&/停止|取消|stopped|cancel/i.test(state.info);
      return name+(failed?t("出现异常"," had errors"):stopped?t("已停止"," stopped"):t("已完成"," finished"));
    });
    prior=names;
    const active=running[0];
    const count=active?.info.match(/(\d+)\s*\/\s*(\d+)/);
    const payload=JSON.stringify({title:active?"FeedLearn · "+active.name:"",
      detail:active?[(count?count[0]:t("处理中","Working")),names.length>1?"+"+(names.length-1):"",t("点按查看详情","Tap for details")].join("  "):"",
      done:Number(count?.[1]??0),total:Number(count?.[2]??0),toast:result.join(" · ")});
    if(payload!==last){p.r.phoneTasks(payload);last=payload;}
    if(active&&timer===undefined)timer=setInterval(open,600);
    if(!active&&timer!==undefined){clearInterval(timer);timer=undefined;untracked(open);}
  });
  cleanup(()=>{clearInterval(timer);p.r.phoneTasks("{}");});
}
