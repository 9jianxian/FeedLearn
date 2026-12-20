import { tr } from "../i18n";
import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";

export type ImportInfo = { documents: number; cards: number; subscriptions: number; archived: number; favorites: number; current_cards: number };

type DavResult = { ids?: string[]; uploaded?: string; preview?: ImportInfo };
type DavAccount = "save" | "load" | "forget";
type DavTask = "list" | "download" | "upload";

export function createDav(db: Notebook, preview: (info: ImportInfo) => void, report: (text: string) => void) {
  const visible = signal(false), busy = signal(false), saved = signal(false);
  const address = signal(""), user = signal(""), password = signal("");
  const status = signal(""), error = signal("");
  const confirm = signal<"upload" | "save" | "forget" | "">("");
  const ids = signal<string[]>([]);
  let generation = 0;

  function clear() {
    generation++;
    address.set(""); user.set(""); password.set(""); saved.set(false);
    ids.set([]); confirm.set(""); error.set(""); status.set("");
    visible.set(false);
  }
  function edit(field: "address" | "user" | "password", value: string) {
    if (busy()) return;
    if (field !== "password") password.set("");
    ({ address, user, password })[field].set(value);
    saved.set(false); ids.set([]); status.set(""); error.set(""); confirm.set("");
  }
  const connection = () => JSON.stringify({
    address: address().trim(), user: user().trim(), password: password(), saved: saved(),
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
      status.set(action === "forget" ? tr("已删除本机保存的连接") : action === "save" ? tr("已保存到 Windows 凭据管理器") : tr("已载入保存的连接"));
    } catch (e) { error.set(reason(e)); }
  }
  function start(action: DavTask, id = "") {
    if (busy()) return;
    const token = generation;
    busy.set(true); error.set(""); confirm.set("");
    status.set(action === "list" ? tr("正在读取版本列表…") : action === "upload" ? tr("正在上传并回读校验…") : tr("正在下载并校验…"));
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
          if (result.preview) db.discardJson();
          if (result.uploaded) report(tr("WebDAV 备份已上传并校验"));
          return;
        }
        if (result.ids) {
          ids.set(result.ids);
          status.set(result.ids.length ? tr("共 ") + result.ids.length + tr(" 份备份") : tr("连接成功，目录中没有备份"));
        } else if (result.uploaded) {
          ids.set([result.uploaded, ...ids()]);
          status.set(tr("上传和回读校验成功"));
        } else if (result.preview) preview(result.preview);
      } catch (e) { failed(e); }
    }
    try {
      read(db.startDav(action, connection(), id));
      setTimeout(poll, 120);
    } catch (e) { failed(e); }
  }
  return { visible, busy, saved, address, user, password, error, status, confirm, ids, clear, edit, account, start };
}
