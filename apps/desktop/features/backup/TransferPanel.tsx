import { tr } from "../i18n";
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "../../reader";

import { Button, hint, row, palette } from "../../Ui";
type Transfer = ReturnType<typeof createReader>["transfer"];

function DavPanel(p: { transfer: Transfer }) {
  const d = p.transfer.dav;
  const input = { flex: 1, height: 36, borderRadius: 7, borderWidth: 1, borderColor: palette().line,
    paddingHorizontal: 10, fontSize: 14, color: palette().ink } as const;
  const blocked = () => p.transfer.busy();
  const requestConfirmation = (action: "upload" | "save") => {
    if (!d.address().trim() || !d.user().trim() || (!d.saved() && !d.password())) {
      d.error.set(tr("请先填写目录、账号和应用密码，或载入已保存的连接"));
      return;
    }
    d.confirm.set(action);
  };
  const ask = () => {
    const action = d.confirm();
    if (action === "upload") d.start("upload");
    else if (action) d.account(action);
  };
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <Scroll style={{ flex: 1 }}>
        {d.confirm() ? (
          <View style={{ gap: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
              {d.confirm() === "upload" ? tr("上传当前知识库？") : d.confirm() === "save" ? tr("在本机保存此连接？") : tr("删除本机保存的连接？")}
            </Text>
            {d.confirm() !== "forget" ? <Text style={{ ...hint(), userSelect: "text" }}>{d.user().trim() + "  ·  " + d.address().trim()}</Text> : null}
            <Text style={{ ...hint(), fontSize: 14, lineHeight: 22 }}>
              {d.confirm() === "upload" ? tr("将通过 HTTPS 上传明文 JSON，包含笔记正文、阅读记录、本机路径和完整订阅地址。服务端可读取这些内容。请核对目标，每次只新建一个版本。")
                : d.confirm() === "save" ? tr("应用密码将保存在当前用户的 Windows 凭据管理器，替换之前保存的 WebDAV 连接。此操作不测试连接。")
                  : tr("只删除此设备上 FeedLearn 保存的 WebDAV 连接。不会删除服务器中的备份。")}
            </Text>
          </View>
        ) : d.busy() ? (
          <Text style={hint()}>{tr("可以关闭面板继续阅读。上传会继续执行，关闭面板会放弃本次下载预览。")}</Text>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={hint()}>{tr("填写已有的 HTTPS 文件夹地址。使用 Basic 认证，建议使用专用应用密码。")}</Text>
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("目录")}</Text>
              <Input testID="dav-address" value={d.address()} onChange={e => d.edit("address", e.value)}
                placeholder="https://example.org/dav/FeedLearn/" style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("账号")}</Text>
              <Input testID="dav-user" value={d.user()} onChange={e => d.edit("user", e.value)} placeholder={tr("WebDAV 用户名")} style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint(), width: 60 }}>{tr("密码")}</Text>
              <Input testID="dav-password" value={d.password()} masked onChange={e => d.edit("password", e.value)}
                placeholder={d.saved() ? tr("使用已保存的应用密码") : tr("本次使用，默认不保存")} style={input} />
            </View>
            <View style={{ ...row, flexWrap: "wrap" }}>
              <Button id="dav-load" label={tr("载入连接")} press={() => d.account("load")} />
              <Button id="dav-save" label={tr("保存连接")} disabled={d.saved()} press={() => requestConfirmation("save")} />
              <Button id="dav-forget" label={tr("忘记连接")} press={() => d.confirm.set("forget")} />
            </View>
            {d.ids().length ? <View style={{ height: 1, backgroundColor: palette().line }} /> : null}
            {d.ids().map(id => (
              <View style={row}>
                <Text style={{ ...hint(), color: palette().ink, flex: 1 }}>
                  {new Date(Number(id.slice(13, 26))).toISOString().slice(0, 19).replace("T"," ") + " UTC  ·  " + id.slice(-6)}
                </Text>
                <Button id={"dav-preview-" + id} label={tr("下载预览")} disabled={blocked()} press={() => d.start("download", id)} />
              </View>
            ))}
          </View>
        )}
      </Scroll>
      {!d.confirm() && (d.error() || d.status()) ? <Text style={{ ...hint(), color: d.error() ? palette().danger : palette().accent }}>{d.error() || d.status()}</Text> : null}
      {d.confirm() ? (
        <View style={row}>
          <Button id="dav-cancel" label={tr("取消")} press={() => d.confirm.set("")} />
          <View style={{ flex: 1 }} />
          <Button id="dav-confirm" label={d.confirm() === "upload" ? tr("确认上传") : d.confirm() === "save" ? tr("确认保存") : tr("确认删除")}
            primary danger={d.confirm() === "forget"} press={ask} />
        </View>
      ) : (
        <View style={{ ...row, flexWrap: "wrap" }}>
          <Button id="dav-back" label={tr("返回")} disabled={d.busy()} press={d.clear} />
          <View style={{ flex: 1 }} />
          <Button id="dav-list" label={tr("查看备份")} disabled={blocked()} press={() => d.start("list")} />
          <Button id="dav-upload" label={tr("上传新备份")} primary disabled={blocked()} press={() => requestConfirmation("upload")} />
        </View>
      )}
    </View>
  );
}

export function TransferPanel(p: { transfer: ReturnType<typeof createReader>["transfer"] }) {
  const t = p.transfer;
  return (
    <View style={{ flex: 1, gap: 14 }}>
      {t.info() ? (
        <View style={{ flex: 1, gap: 14 }}>
          <Scroll style={{ flex: 1 }}>
            <View style={{ gap: 12 }}>
              <Text style={{ color: palette().ink, fontSize: 16, fontWeight: "600" }}>{tr("迁移包已通过校验")}</Text>
              <Text style={hint()}>{t.info()?.documents + tr(" 份笔记（含示例）  ·  ") + t.info()?.subscriptions + tr(" 个订阅")}</Text>
              <Text style={hint()}>{t.info()?.cards + tr(" 张卡片  ·  ") + t.info()?.favorites + tr(" 张收藏  ·  ") + t.info()?.archived + tr(" 张归档")}</Text>
              <Text style={{ ...hint(), color: palette().danger }}>{tr("选择替换会覆盖当前知识库的全部 ") + t.info()?.current_cards + tr(" 张卡片。两份知识库不会合并。")}</Text>
              <Text style={hint()}>{tr("另存为独立库会在当前数据目录生成新文件夹。替换前会备份当前库，恢复后自动刷新关闭。请只恢复可信来源。")}</Text>
            </View>
          </Scroll>
          <View style={row}>
            <Button id="transfer-cancel" label={tr("取消")} press={t.cancel} />
            <View style={{ flex: 1 }} />
            <Button id="transfer-copy" label={tr("另存为独立库")} press={t.copy} />
            <Button id="transfer-restore" label={tr("备份并替换")} danger press={t.restore} />
          </View>
        </View>
      ) : t.dav.visible() ? <DavPanel transfer={t} /> : (
        <Scroll style={{ flex: 1 }}>
          <View style={{ gap: 15 }}>
            <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>{tr("知识库备份")}</Text>
            <Text style={hint()}>{tr("已保存 {0} 张图片。单库快照、JSON 和 WebDAV 不包含图片文件。",t.usage().count)}</Text>
            {t.directory ? <Text style={{ ...hint(), userSelect: "text" }}>{t.directory}</Text> : null}
            <View style={row}>
              <Button id="backup-images" label={tr("完整备份（含图片）")} primary disabled={t.busy()} press={t.complete} />
              <Button id="snapshot" label={tr("备份知识库")} press={t.backup} />
              <Button id="webdav" label={t.dav.busy() ? tr("WebDAV 处理中…") : tr("WebDAV 备份")}
                disabled={t.busy()} press={() => t.dav.visible.set(true)} />
            </View>
            <View style={{ height: 1, backgroundColor: palette().border }} />
            <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>{tr("迁移到另一台电脑")}</Text>
            <Text style={hint()}>{tr("导出到应用数据目录，复制 JSON 文件到新电脑后选择导入。迁移包为明文，含笔记、文件路径、订阅地址及查询参数，请勿公开分享。")}</Text>
            <View style={row}>
              <Button id="transfer-export" label={tr("导出 JSON")} primary press={t.exportFile} />
              <Button id="transfer-import" label={tr("导入 JSON")} disabled={t.busy()} press={() => void t.pick()} />
            </View>
            <Text style={hint()}>{t.busy() ? tr("请等待订阅刷新完成再导入。") : tr("支持 64 MiB 以内的迁移包。导入前会先预览并确认。")}</Text>
          </View>
        </Scroll>
      )}
    </View>
  );
}
