import { tr } from "../i18n";
import { Application } from "nsh/desktop";
import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

type Counts = [number,number];
type DavResult = { cancelled?:boolean; exported?:boolean; ids?: string[]; uploaded?: string; preview?: Counts; state?: "upload"|"download"|"first"|"same"|"conflict" };
type DavAccount = "save" | "load" | "forget";
type DavTask = "test" | "sync" | "list" | "download" | "upload";

export function createDav(db: Notebook, report: (text: string) => void, restored?:(path:string,open:boolean)=>Promise<void>) {
  const visible = signal(false), busy = signal(false), saved = signal(false);
  const address = signal(""), user = signal(""), password = signal("");
  const status = signal(""), error = signal("");
  const preview = signal<Counts|null>(null);
  const http = () => /^http:/i.test(address().trim());
  let version = "";
  const confirm = signal<"upload" | "save" | "forget" | "">("");
  const ids = signal<string[]>([]);
  let generation = 0;

  function clear() {
    generation++;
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
      password.set(""); saved.set(action !== "forget");
      if (result) { address.set(result.address); user.set(result.user); ids.set([]); }
      if (action === "forget") { address.set(""); user.set(""); ids.set([]); }
      status.set(action === "forget" ? tr("已删除本机保存的连接") : action === "save" ? tr("连接已加密保存到本机数据库") : tr("已载入保存的连接"));
    } catch (e) { error.set(reason(e)); }
  }
  function discard(){
    db.discardDownload();
    preview.set(null);
  }
  async function accept(change:boolean){
    if(busy())return;
    busy.set(true);
    try {
      const path=read<string>(db.acceptDownload(!restored&&change));
      preview.set(null);
      if(restored){
        await restored(path,change);
        status.set(tr("已另存为独立库，可在数据管理中切换"));
      }else if(change) Application.restart();
      else status.set(tr("已另存为独立知识库，当前库保持不变\n\n")+path);
    }catch(e){error.set(reason(e));}finally{busy.set(false);}
  }
  function request(action: DavTask | "save" | "forget", id=""){
    if (busy()) return;
    if (action!=="forget" && (!address().trim() || !user().trim() || (!saved() && !password()))) {
      error.set(tr("请先填写目录、账号和应用密码，或载入已保存的连接"));
      return;
    }
    version=id;
    if(action==="save"||action==="forget"||action==="upload") confirm.set(action);
    else start(action);
  }
  function proceed(){
    const action=confirm();
    if(action==="save"||action==="forget")account(action);
    else if(action)start(action);
  }
  function start(action: DavTask|"export"|"restore") {
    if (busy()) return;
    const token = generation;
    busy.set(true); error.set(""); confirm.set("");
    status.set(action==="export"||action==="restore"?tr("处理中…"):action==="sync"?tr("正在比较本地与远端…"):action==="test"?tr("正在测试连接…"):action === "list" ? tr("正在读取版本列表…") : action === "upload" ? tr("正在上传并回读校验…") : tr("正在下载并校验…"));
    function failed(e: unknown) {
      busy.set(false); status.set("");
      if (token === generation) error.set(reason(e));
      else report(reason(e));
    }
    function poll() {
      try {
        const result = read<DavResult | null>(db.pollDav());
        if (!result) { setTimeout(poll, 200); return; }
        busy.set(false); status.set("");
        if (token !== generation) {
          if (result.preview) db.discardDownload();
          if (result.uploaded) report(tr("WebDAV 备份已上传并校验"));
          return;
        }
        if(result.cancelled)return;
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
      if(action==="export"||action==="restore")read(db.phoneArchive(action==="restore"));
      else read(db.startDav(action, connection(), version));
      setTimeout(poll, 120);
    } catch (e) { failed(e); }
  }
  return { phone:!!restored, local:(restore:boolean)=>start(restore?"restore":"export"),visible, busy, saved, address, user, password, error, status, confirm, ids, clear, edit, account, http, preview, request, proceed, discard, accept };
}
