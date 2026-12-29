import { local as t,tr } from "../i18n";
import { Application } from "nsh/desktop";
import { appInfo,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

type Counts = [number,number];
import type { EventLog } from "./log";
import type { PreferencesStore } from "../settings/preferences";
type Release={notes:string;version:string;digest:string;size:number};
type Maintenance="repair"|"exportMarks"|"recoverTrash"|"backupVault"|"backup"|"recover"|"checkUpdate"|"installUpdate"|"exportLog";
type DavResult = {repaired?:number;cleaned?:number;diff?:number[];affected?:[number,string][];point?:number;update?:Release|false;installer?:boolean;portableSaved?:boolean;log?:boolean;delta?:number;received?:number;deltaState?:string; cancelled?:boolean; exported?:boolean; ids?: string[]; uploaded?: string; preview?: Counts; state?: "upload"|"download"|"first"|"same"|"conflict" };
type DavAccount = "save" | "load" | "forget";
type DavTask = "cleanDelta" | "delta" | "test" | "sync" | "list" | "download" | "upload";

export function createDav(db: Notebook, prefs:PreferencesStore, log:EventLog,report: (text: string,warning?:boolean) => void, restored?:(path:string,open:boolean)=>Promise<void>,recovered?:()=>void) {
  const visible = signal(false), busy = signal(false), saved = signal(false);
  const address = signal(""), user = signal(""), password = signal("");
  const status = signal(""), error = signal("");
  const preview = signal<Counts|null>(null);
  const http = () => /^http:/i.test(address().trim());
  let version = "";
  const confirm = signal<"cleanDelta"|"delta" | "upload" | "save" | "forget" | "">("");
  const ids = signal<string[]>([]);
  let generation = 0;
  const activity=signal(""),summary=signal(""),update=signal<Release|null>(null);
  const channel=db.updateChannel(),savedZip=signal(false);
  const updateLibrary=()=>db.storagePath();
  function showUpdateFolder(){
    try{read(db.showUpdateFolder());}catch(e){error.set(reason(e));}
  }
  const enabled=signal(true),current=appInfo().version??"",autoKey="feedlearn.autoBackup.v1";
  const outcome=signal<""|"ok"|"failed"|"cancel"|"conflict">("");
  const persistent=!!db.storagePath();
  let autoReady=false,touched=false;
  function readPoints(){
    try{return read<number[]>(db.restorePoints());}
    catch(e){log.error("recover",e);error.set(reason(e));return [];}
  }
  const points=signal<number[]>(readPoints());
  if(persistent){try{read(db.trashPoints());}catch(e){log.error("recoverTrash",e);}}
  void prefs.getItem(autoKey).then(v=>{if(!touched)enabled.set(v!=="off");autoReady=true;}).catch(e=>{log.error("backup",e);enabled.set(false);});
  async function auto(on:boolean){
    touched=true;
    try{await prefs.setItem(autoKey,on?"on":"off");enabled.set(on);autoReady=true;}
    catch(e){error.set(reason(e));log.error("backup",e);}
  }
  const policyKey="feedlearn.maintenance.v2:"+db.storagePath();
  const plan=signal({hours:24,keep:3,vault:false,sync:false,last:0});
  const pending=signal(false),review=signal(false),percent=signal(0),retry=signal<Maintenance|"delta"|"">("");
  const affected=signal<[number,string][]>([]);
  const trash=signal<number[]>([]),bytes=signal<number[]>([]),diff=signal<number[]>([]);
  let foreground=true,ready=false,next=Date.now()+20000,revision=0,attempts=0;
  let writes=Promise.resolve();
  // The database is the outbox. Store only a per-library dirty bit. Never
  // persist credentials or the contents of a pending change in preferences.
  const dirtyKey=policyKey+".pending";
  const unsent=signal(false);
  let stopped=false;
  let wake:(delay:number)=>void=()=>{};
  let leaving=()=>{};
  function setUnsent(value:boolean){
    if(unsent()===value)return;
    unsent.set(value);
    writes=writes.then(()=>value?prefs.setItem(dirtyKey,"1"):prefs.removeItem(dirtyKey))
      .catch(e=>{log.error("delta",e);error.set(reason(e));});
  }
  // A failure survives reopening settings, without persisting raw paths or errors.
  const failureKey=policyKey+".backupFailed";
  const backupFailed=signal(0),backupCooldown=signal(false);
  let backupChanged=false;
  if(persistent)void prefs.getItem(failureKey).then(raw=>{
    const time=Number(raw);
    if(!backupChanged&&Number.isSafeInteger(time)&&time>(points()[0]??0))backupFailed.set(time);
  }).catch(e=>log.error("backup",e));
  function backupOutcome(ok:boolean){
    backupChanged=true;
    const time=ok?0:Date.now();
    backupFailed.set(time);
    if(ok){backupCooldown.set(true);setTimeout(()=>backupCooldown.set(false),900);}
    if(persistent)writes=writes.then(()=>ok?prefs.removeItem(failureKey):prefs.setItem(failureKey,String(time)))
      .catch(e=>log.error("backup",e));
  }
  function checkpoint(){return writes;}

  function configure(patch:Partial<ReturnType<typeof plan>>){
    const value={...plan(),...patch};
    ready=true;
    plan.set(value);
    writes=writes.then(()=>prefs.setItem(policyKey,JSON.stringify(value))).catch(e=>{
      error.set(reason(e));log.error("operation",e);
      if(value.sync)plan.set({...plan(),sync:false});
    });
    if(patch.sync!==undefined){
      pending.set(patch.sync);attempts=0;next=Date.now()+3000;
      if(!patch.sync){setUnsent(false);review.set(false);}
      else wake(3000);
    }
  }
  void Promise.all([prefs.getItem(policyKey),prefs.getItem(dirtyKey)]).then(([raw,dirty])=>{
    if(raw&&!ready){
      const v=JSON.parse(raw);
      plan.set({hours:[6,12,24,72,168].includes(v.hours)?v.hours:24,keep:[3,7,14,30].includes(v.keep)?v.keep:3,
        vault:v.vault===true,sync:v.sync===true,last:Number.isSafeInteger(v.last)?v.last:0});
      pending.set(plan().sync);
      if(plan().sync){
        unsent.set(dirty==="1");
        if(revision>0)setUnsent(true);
        next=Date.now()+(unsent()?1200:5000);
        wake(unsent()?1200:5000);
      }
    }
    ready=true;
  }).catch(e=>{log.error("operation",e);ready=true;});
  function inspectFiles(){
    try{trash.set(read<number[]>(db.trashPoints()));bytes.set(JSON.parse(db.diskUsage()));}
    catch(e){error.set(reason(e));}
  }
  function changed(){
    revision++;
    if(!plan().sync)return;
    pending.set(true);
    if(!unsent()){
      setUnsent(true);
      if(!attempts){next=Date.now()+3000;wake(3000);}
    }
  }
  function focus(active:boolean){
    if(!active&&foreground&&unsent()&&!attempts)leaving();
    if(active&&!foreground&&plan().sync){
      pending.set(true);
      if(!attempts)next=Date.now()+(unsent()?1000:5000);
      wake(Math.max(0,next-Date.now()));
    }
    foreground=active;
  }
  function schedule(blocked:()=>boolean){
    let timer:number;
    let backupRetry=0;
    stopped=false;
    wake=(delay)=>{
      if(stopped)return;
      clearTimeout(timer);
      timer=setTimeout(()=>check(false),Math.min(15000,delay));
    };
    leaving=()=>check(true);
    function check(background=false){
      const now=Date.now();
      if(persistent&&ready&&foreground&&!busy()&&!preview()&&!blocked()&&!visible()&&!confirm()){
        if(!background&&autoReady&&enabled()&&now>=backupRetry&&now-(points()[0]??0)>=plan().hours*3600000){
          backupRetry=now+3600000;maintain("backup");
        }else if(plan().sync&&pending()&&!review()&&(now>=next||background)){
          next=now+300000;
          try{
            const a=read<{address:string;user:string}>(db.davAccount("load",""));
            if(!a||!/^https:\/\//i.test(a.address))throw new Error(t("请重新保存 HTTPS 连接","Save an HTTPS connection again"));
            start("delta","",JSON.stringify({...a,password:"",saved:true,http:false}));
          }catch(e){
            attempts++;
            next=Date.now()+Math.min(3600000,60000*2**Math.min(6,attempts-1));
            retry.set("delta");log.error("delta",e);error.set(reason(e));
            if(attempts===1)report(reason(e),true);
          }
        }
      }
      if(!background)wake(pending()&&foreground&&next>now?next-now:15000);
    }
    wake(5000);
    return ()=>{stopped=true;leaving=()=>{};clearTimeout(timer);};
  }
  function maintain(op:Maintenance,id=0){
    if(busy()||preview())return;
    if((op==="backup"||op==="backupVault")&&backupCooldown())return;
    if(op==="backup"&&plan().vault)op="backupVault";
    const value=op==="backup"||op==="backupVault"?String(plan().keep):op==="recover"||op==="recoverTrash"?String(id):op==="exportLog"?log.dump():JSON.stringify([current,update()?.version??"",update()?.digest??""]);
    start(op,value);
  }

  function clear() {
    generation++;
    log.opened.set(false);
    if (preview()) discard();
    address.set(""); user.set(""); password.set(""); saved.set(false);
    ids.set([]); confirm.set(""); error.set(""); if(!busy()) status.set("");
    visible.set(false);
  }
  function edit(field: "address" | "user" | "password", value: string) {
    if (busy()) return;
    if (field !== "password") password.set("");
    ({ address, user, password })[field].set(value);
    saved.set(false); ids.set([]); status.set(""); error.set(""); confirm.set("");
  }
  const connection = () => JSON.stringify({
    address: address().trim(), user: user().trim(), password: password(), saved: saved(), http:http(),
  });
  function account(action: DavAccount) {
    if (busy()) return;
    error.set(""); status.set(""); confirm.set("");
    try {
      if(action!=="load")configure({sync:false,last:0});
      const result = read<{ address: string; user: string } | null>(
        db.davAccount(action, action === "save" ? connection() : ""),
      );
      log.add(action,"ok");
      password.set(""); saved.set(action !== "forget");
      if (result) { address.set(result.address); user.set(result.user); ids.set([]); }
      if (action === "forget") { address.set(""); user.set(""); ids.set([]); }
      status.set(action === "forget" ? tr("已删除本机保存的连接") : action === "save" ? tr("连接已加密保存到本机数据库") : tr("已载入保存的连接"));
    } catch (e) { log.error(action,e);error.set(reason(e)); }
  }
  type Missing={id:number;name:string;active:number;favorites:number};
  const missing=signal<Missing[]>([]),recovering=signal(0);
  function recoverOne(id:number){
    if(busy()||!preview()||!missing().some(v=>v.id===id))return;
    if(recovering()!==id){recovering.set(id);return;}
    try{
      read(db.recoverNote(id));missing.set(missing().filter(v=>v.id!==id));recovering.set(0);
      recovered?.();changed();error.set("");report(t("已恢复到当前知识库","Restored to this library"));
    }catch(e){error.set(reason(e));}
  }
  function discard(){
    db.discardDownload();
    preview.set(null);summary.set("");diff.set([]);affected.set([]);missing.set([]);recovering.set(0);
  }
  async function accept(change:boolean){
    if(busy())return;
    busy.set(true);
    try {
      const path=read<string>(db.acceptDownload(!restored&&change));
      preview.set(null);
      if(restored){
        await restored(path,change);
        log.add("switch","ok");
        status.set(t("已另存为独立库，可在备份与同步中切换","Saved as a separate library. Switch libraries under Backup & sync."));
      }else{
        log.add("switch","ok");
        if(change){await log.flush();Application.restart();}
        else status.set(tr("已另存为独立知识库，当前库保持不变\n\n")+path);
      }
    }catch(e){log.error("switch",e);error.set(reason(e));}finally{busy.set(false);}
  }
  function request(action: DavTask | "save" | "forget", id=""){
    if (busy()) return;
    if (action!=="forget" && (!address().trim() || !user().trim() || (!saved() && !password()))) {
      error.set(tr("请先填写目录、账号和应用密码，或载入已保存的连接"));
      return;
    }
    version=id;
    if(action==="save"||action==="forget"||action==="upload"||action==="delta"||action==="cleanDelta") confirm.set(action);
    else start(action);
  }
  function proceed(){
    const action=confirm();
    if(action==="save"||action==="forget")account(action);
    else if(action)start(action);
  }
  function start(action: DavTask|"export"|"restore"|Maintenance,value="",automatic="") {
    if (busy()) return;
    const token = generation,started=Date.now(),initial=revision;
    const tracked=!!automatic||saved()||!plan().sync;
    retry.set("");percent.set(0);diff.set([]);affected.set([]);
    if(action==="delta"&&tracked)review.set(false);
    log.add(action,"start");
    summary.set("");
    const task=action==="repair"?t("恢复并重建索引","Recover and rebuild index"):action==="cleanDelta"?t("清理远端旧块","Clean up remote blocks"):action==="exportMarks"?t("导出批注","Export notes"):action==="backup"||action==="backupVault"?t("本机备份","Local backup"):action==="recover"||action==="recoverTrash"||action==="restore"?t("恢复备份","Restore backup"):
      action==="exportLog"?t("导出日志","Export log"):action==="export"?t("导出备份","Export backup"):
      action==="checkUpdate"||action==="installUpdate"?t("应用更新","App update"):action==="delta"?t("增量同步","Incremental sync"):"WebDAV";
    activity.set(task);
    outcome.set("");
    if(action==="checkUpdate"){update.set(null);savedZip.set(false);}
    busy.set(true); error.set(""); confirm.set("");
    status.set(value||action==="delta"?task+" · "+tr("处理中…"):action==="export"||action==="restore"?tr("处理中…"):action==="sync"?tr("正在比较本地与远端…"):action==="test"?tr("正在测试连接…"):action === "list" ? tr("正在读取版本列表…") : action === "upload" ? tr("正在上传并回读校验…") : tr("正在下载并校验…"));
    function failed(e: unknown) {
      log.error(action,e,started);
      if(action==="backup"||action==="backupVault")backupOutcome(false);
      if(action==="delta"&&tracked){
        retry.set("delta");pending.set(true);if(plan().sync)setUnsent(true);attempts++;
        next=Date.now()+Math.min(3600000,60000*2**Math.min(6,attempts-1));
      }else if(action==="installUpdate"||action==="checkUpdate"||action==="backup"||action==="backupVault")retry.set(action);
      outcome.set("failed");
      busy.set(false); status.set("");
      const raw=reason(e);
      const info=action!=="delta"?raw:/401|403|授权|认证/.test(raw)?t("连接被拒绝，请检查账号和应用密码","Check the account and app password"):
        /超时|连接失败|timeout/i.test(raw)?t("暂时连不上服务器，稍后重试","Server unavailable. Try again later."):raw;
      if (token === generation) error.set(info);
      if(action==="exportMarks"||token!==generation&&!automatic)report(info,true);
    }
    function poll() {
      try {
        const result = read<DavResult | null>(db.pollDav());
        if (!result) { if(action==="installUpdate")percent.set(db.downloadPercent());setTimeout(poll, 200); return; }
        outcome.set(result.cancelled?"cancel":result.deltaState==="conflict"?"conflict":"ok");
        busy.set(false); status.set("");
        log.add(action,result.cancelled?"cancel":result.deltaState==="conflict"?"conflict":result.deltaState==="merged"?"merged":"ok",result.delta??result.received??0,started);
        if(result.point){points.set(readPoints());backupOutcome(true);}
        if(result.delta!==undefined&&!result.deltaState&&tracked&&!result.cancelled){
          configure({last:Date.now()});attempts=0;
          const changedWhileSending=revision!==initial;
          pending.set(changedWhileSending);setUnsent(plan().sync&&changedWhileSending);
          next=Date.now()+(changedWhileSending?3000:60000);
          if(changedWhileSending)wake(3000);
        }
        if(result.deltaState&&tracked){
          review.set(true);pending.set(true);
          if(automatic)report(t("远端有更新，请在备份与同步中预览","Review remote changes in Backup & sync"));
        }
        if(result.diff){diff.set(result.diff);affected.set(result.affected??[]);}
        if(action==="exportMarks")report(result.cancelled?t("已取消导出","Export cancelled"):t("已导出 Markdown","Markdown exported"));
        if(result.update!==undefined)update.set(result.update||null);
        if (token !== generation) {
          if (result.preview) db.discardDownload();
          // Completed background sync stays in task history.
          if (result.uploaded) report(tr("WebDAV 备份已上传并校验"));
          return;
        }
        if(result.cancelled)return;
        if(result.repaired)summary.set(t("已校验恢复点并重建索引 · ","Verified and reindexed · ")+new Date(result.repaired).toLocaleString());
        if(result.cleaned!==undefined){status.set(t("已清理远端旧块 ","Unused blocks removed ")+result.cleaned);return;}
        if(result.point){status.set(t("本机备份已校验","Local backup verified"));return;}
        if(result.log){status.set(action==="exportMarks"?t("已导出 Markdown","Markdown exported"):t("日志已导出","Log exported"));return;}
        if(result.update!==undefined){status.set(result.update?t("可更新至 ","Available ")+result.update.version:t("已是最新版本","Up to date"));return;}
        if(result.portableSaved){update.set(null);savedZip.set(true);status.set(t("ZIP 已校验并保存","ZIP verified and saved"));return;}
        if(result.installer){status.set(t("请在系统安装器中确认","Confirm in the system installer"));return;}
        if(result.delta!==undefined){status.set(result.delta?t("已上传变化块 ","Changed blocks uploaded ")+result.delta:tr("本地与远端已同步"));return;}
        if(result.deltaState&&tracked){
          summary.set(t("下载变化块 ","Downloaded blocks ")+result.received+" · "+(result.deltaState==="merged"?
            t("学习记录已合并。切换后再同步一次，将合并结果发回另一端。","Study history merged. Sync again after switching to publish it."):
            result.deltaState==="conflict"?t("两端内容冲突，以下为远端副本。建议另存，两端原库都保留。","Conflict. Save the remote copy separately."):
            t("远端副本已校验","Remote copy verified")));
        }
        if(result.exported){status.set(tr("完整备份已导出"));return;}
        if (result.ids) {
          ids.set(result.ids);
          const state=result.state;
          status.set(state==="same"?tr("本地与远端已同步"):
            state==="conflict"?tr("两端都有变化。上传为新版本或下载预览，不会自动覆盖。"):
            state==="first"?tr("首次同步。请选择上传本地或下载远端版本。"):
            state==="upload"?tr("建议上传本地知识库为新版本"):
            state==="download"?tr("远端已更新，请下载列表首项并确认切换"):
            action==="test"?tr("连接成功，可读取目录"):result.ids.length ? tr("共 ") + result.ids.length + tr(" 份备份") : tr("连接成功，目录中没有备份"));
        } else if (result.uploaded) {
          ids.set([result.uploaded, ...ids()]);
          status.set(tr("上传和回读校验成功"));
        } else if (result.preview) {
          missing.set([]);recovering.set(0);preview.set(result.preview);
          if(action==="recoverTrash")missing.set(read<Missing[]>(db.missingNotes()));
        }
      } catch (e) { failed(e); }
    }
    try {
      if(value)read(db.startMaintenance(action,value));
      else if(action==="export"||action==="restore")read(db.phoneArchive(action==="restore"));
      else read(db.startDav(action, automatic||connection(), version));
      setTimeout(poll, 120);
    } catch (e) { failed(e); }
  }
  function exportMarks(markdown:string){
    if(busy()||preview()){report(t("请先完成数据任务","Finish pending tasks first"));return;}
    start("exportMarks",markdown);
  }
  return { backupFailed,backupCooldown,unsent,checkpoint,channel,savedZip,updateLibrary,showUpdateFolder,missing,recoverOne,recovering,plan,configure,pending,review,percent,retry,trash,bytes,diff,affected,inspectFiles,focus,changed,exportMarks,log,schedule,activity,outcome,summary,maintain,enabled,auto,current,update,points,phone:!!restored, local:(restore:boolean)=>start(restore?"restore":"export"),visible, busy, saved, address, user, password, error, status, confirm, ids, clear, edit, account, http, preview, request, proceed, discard, accept };
}
