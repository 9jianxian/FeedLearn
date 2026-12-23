import { local as t,tr } from "../i18n";
import { Application } from "nsh/desktop";
import { appInfo,signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

type Counts = [number,number];
import type { EventLog } from "./log";
import type { PreferencesStore } from "../settings/preferences";
type Release={version:string;digest:string;size:number};
type Maintenance="backup"|"recover"|"checkUpdate"|"installUpdate"|"exportLog";
type DavResult = {point?:number;update?:Release|false;installer?:boolean;log?:boolean;delta?:number;received?:number;deltaState?:string; cancelled?:boolean; exported?:boolean; ids?: string[]; uploaded?: string; preview?: Counts; state?: "upload"|"download"|"first"|"same"|"conflict" };
type DavAccount = "save" | "load" | "forget";
type DavTask = "delta" | "test" | "sync" | "list" | "download" | "upload";

export function createDav(db: Notebook, prefs:PreferencesStore, log:EventLog,report: (text: string) => void, restored?:(path:string,open:boolean)=>Promise<void>) {
  const visible = signal(false), busy = signal(false), saved = signal(false);
  const address = signal(""), user = signal(""), password = signal("");
  const status = signal(""), error = signal("");
  const preview = signal<Counts|null>(null);
  const http = () => /^http:/i.test(address().trim());
  let version = "";
  const confirm = signal<"delta" | "upload" | "save" | "forget" | "">("");
  const ids = signal<string[]>([]);
  let generation = 0;
  const activity=signal(""),summary=signal(""),update=signal<Release|null>(null);
  const enabled=signal(true),current=appInfo().version??"",autoKey="feedlearn.autoBackup.v1";
  const outcome=signal<""|"ok"|"failed"|"cancel"|"conflict">("");
  const persistent=!!db.storagePath();
  let autoReady=false,touched=false;
  function readPoints(){
    try{return read<number[]>(db.restorePoints());}
    catch(e){log.error("recover",e);error.set(reason(e));return [];}
  }
  const points=signal<number[]>(readPoints());
  void prefs.getItem(autoKey).then(v=>{if(!touched)enabled.set(v!=="off");autoReady=true;}).catch(e=>{log.error("backup",e);enabled.set(false);});
  async function auto(on:boolean){
    touched=true;
    try{await prefs.setItem(autoKey,on?"on":"off");enabled.set(on);autoReady=true;}
    catch(e){error.set(reason(e));log.error("backup",e);}
  }
  function schedule(blocked:()=>boolean){
    let timer:number;
    function check(){
      const due=persistent&&autoReady&&enabled()&&Date.now()-(points()[0]??0)>=86400000;
      const deferred=due&&(busy()||!!preview()||blocked());
      if(due&&!deferred)maintain("backup");
      timer=setTimeout(check,deferred?60000:3600000);
    }
    timer=setTimeout(check,30000);
    return ()=>clearTimeout(timer);
  }
  function maintain(op:Maintenance,id=0){
    if(busy()||preview())return;
    const value=op==="recover"?String(id):op==="exportLog"?log.dump():JSON.stringify([current,update()?.version??"",update()?.digest??""]);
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
  function discard(){
    db.discardDownload();
    preview.set(null);summary.set("");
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
        status.set(tr("已另存为独立库，可在数据管理中切换"));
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
    if(action==="save"||action==="forget"||action==="upload"||action==="delta") confirm.set(action);
    else start(action);
  }
  function proceed(){
    const action=confirm();
    if(action==="save"||action==="forget")account(action);
    else if(action)start(action);
  }
  function start(action: DavTask|"export"|"restore"|Maintenance,value="") {
    if (busy()) return;
    const token = generation,started=Date.now();
    log.add(action,"start");
    summary.set("");
    const task=action==="backup"?t("本机备份","Local backup"):action==="recover"||action==="restore"?t("恢复备份","Restore backup"):
      action==="exportLog"?t("导出日志","Export log"):action==="export"?t("导出备份","Export backup"):
      action==="checkUpdate"||action==="installUpdate"?t("应用更新","App update"):action==="delta"?t("增量同步","Incremental sync"):"WebDAV";
    activity.set(task);
    outcome.set("");
    if(action==="checkUpdate")update.set(null);
    busy.set(true); error.set(""); confirm.set("");
    status.set(value||action==="delta"?task+" · "+tr("处理中…"):action==="export"||action==="restore"?tr("处理中…"):action==="sync"?tr("正在比较本地与远端…"):action==="test"?tr("正在测试连接…"):action === "list" ? tr("正在读取版本列表…") : action === "upload" ? tr("正在上传并回读校验…") : tr("正在下载并校验…"));
    function failed(e: unknown) {
      log.error(action,e,started);
      outcome.set("failed");
      busy.set(false); status.set("");
      if (token === generation) error.set(reason(e));
      else report(reason(e));
    }
    function poll() {
      try {
        const result = read<DavResult | null>(db.pollDav());
        if (!result) { setTimeout(poll, 200); return; }
        outcome.set(result.cancelled?"cancel":result.deltaState==="conflict"?"conflict":"ok");
        busy.set(false); status.set("");
        log.add(action,result.cancelled?"cancel":result.deltaState==="conflict"?"conflict":result.deltaState==="merged"?"merged":"ok",result.delta??result.received??0,started);
        if(result.point)points.set(readPoints());
        if(result.update!==undefined)update.set(result.update||null);
        if (token !== generation) {
          if (result.preview) db.discardDownload();
          if(result.delta!==undefined)report(t("增量同步完成","Sync complete"));
          if (result.uploaded) report(tr("WebDAV 备份已上传并校验"));
          return;
        }
        if(result.cancelled)return;
        if(result.point){status.set(t("本机备份已校验","Local backup verified"));return;}
        if(result.log){status.set(t("日志已导出","Log exported"));return;}
        if(result.update!==undefined){status.set(result.update?t("可更新至 ","Available ")+result.update.version:t("已是最新版本","Up to date"));return;}
        if(result.installer){status.set(t("请在系统安装器中确认","Confirm in the system installer"));return;}
        if(result.delta!==undefined){status.set(result.delta?t("已上传变化块 ","Changed blocks uploaded ")+result.delta:tr("本地与远端已同步"));return;}
        if(result.deltaState){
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
        } else if (result.preview) preview.set(result.preview);
      } catch (e) { failed(e); }
    }
    try {
      if(value)read(db.startMaintenance(action,value));
      else if(action==="export"||action==="restore")read(db.phoneArchive(action==="restore"));
      else read(db.startDav(action, connection(), version));
      setTimeout(poll, 120);
    } catch (e) { failed(e); }
  }
  return { log,schedule,activity,outcome,summary,maintain,enabled,auto,current,update,points,phone:!!restored, local:(restore:boolean)=>start(restore?"restore":"export"),visible, busy, saved, address, user, password, error, status, confirm, ids, clear, edit, account, http, preview, request, proceed, discard, accept };
}
