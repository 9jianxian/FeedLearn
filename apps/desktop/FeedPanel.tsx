import { List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

import { Button, accent, hint, ink, line, muted, row } from "./Ui";
type Feeds = ReturnType<typeof createReader>["feeds"];

function RuleInput(p: { id: string; label: string; hint: string; value: Feeds["titleField"] }) {
  return (
    <View style={row}>
      <Text style={{ width: 68, fontSize: 14, color: ink }}>{p.label}</Text>
      <Input testID={p.id} value={p.value()} onChange={e => p.value.set(e.value)}
        placeholder={p.hint} style={{ flex: 1, height: 37, borderRadius: 8, borderWidth: 1, borderColor: "#dbe2de",
          paddingHorizontal: 11, fontSize: 14, color: ink }} />
    </View>
  );
}

function FeedRulesPanel(p: { feeds: Feeds }) {
  const f = p.feeds;
  const select = (manual: boolean) => {
    f.settingsError.set("");
    f.manual.set(manual);
  };
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <Text style={{ color: ink, fontSize: 15, fontWeight: "600", numberOfLines: 1 }}>
        {f.editing()?.name}
      </Text>
      <View style={row}>
        <Button id="parse-auto" label="自动解析" primary={!f.manual()} press={() => select(false)} />
        <Button id="parse-manual" label="手动设置" primary={f.manual()} press={() => select(true)} />
        <Text style={{ ...hint, flex: 1, textAlign: "right" }}>仅此订阅</Text>
      </View>
      <Scroll style={{ flex: 1 }}>
        {f.manual() ? (
          <View style={{ gap: 11, paddingVertical: 3 }}>
            <Text style={hint}>填写每篇文章的 XML 子标签名，区分大小写。留空或没有内容时自动识别。</Text>
            <RuleInput id="parse-title" label="标题" hint="title" value={f.titleField} />
            <RuleInput id="parse-summary" label="摘要" hint="summary 或 description" value={f.summaryField} />
            <RuleInput id="parse-content" label="正文" hint="content 或 content:encoded" value={f.contentField} />
            <RuleInput id="parse-length" label="截取长度" hint="1 到 800 字符" value={f.excerptLength} />
            <Text style={hint}>缺少摘要时才从正文截取。选择自动解析并保存，即可恢复默认设置。</Text>
          </View>
        ) : (
          <View style={{ gap: 10, backgroundColor: "#f5f7f5", borderRadius: 10, padding: 16 }}>
            <Text style={{ color: ink, fontSize: 15, fontWeight: "600" }}>优先使用订阅源提供的摘要</Text>
            <Text style={hint}>自动读取 summary 或 description。没有摘要时，从正文开头截取最多 320 个字符。</Text>
            <Text style={hint}>详情展示 content 或 content:encoded 中的文字。来源只提供摘要时，详情保留摘要与出处。</Text>
          </View>
        )}
      </Scroll>
      {f.settingsError() ? <Text style={{ ...hint, color: "#a83228" }}>{f.settingsError()}</Text> : null}
      <View style={row}>
        <Button id="parse-cancel" label="取消" press={() => f.editing.set(null)} />
        <View style={{ flex: 1 }} />
        <Button id="parse-save" label="保存" press={() => f.saveRules(false)} />
        {f.editing()?.enabled ? <Button id="parse-refresh" label="保存并刷新" primary press={() => f.saveRules(true)} /> : null}
      </View>
    </View>
  );
}

type Transfer = ReturnType<typeof createReader>["transfer"];

function DavPanel(p: { transfer: Transfer }) {
  const d = p.transfer.dav;
  const input = { flex: 1, height: 36, borderRadius: 7, borderWidth: 1, borderColor: line,
    paddingHorizontal: 10, fontSize: 14, color: ink } as const;
  const blocked = () => p.transfer.busy();
  const requestConfirmation = (action: "upload" | "save") => {
    if (!d.address().trim() || !d.user().trim() || (!d.saved() && !d.password())) {
      d.error.set("请先填写目录、账号和应用密码，或载入已保存的连接");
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
            <Text style={{ fontSize: 16, fontWeight: "600", color: ink }}>
              {d.confirm() === "upload" ? "上传当前知识库？" : d.confirm() === "save" ? "在本机保存此连接？" : "删除本机保存的连接？"}
            </Text>
            {d.confirm() !== "forget" ? <Text style={{ ...hint, userSelect: "text" }}>{d.user().trim() + "  ·  " + d.address().trim()}</Text> : null}
            <Text style={{ ...hint, fontSize: 14, lineHeight: 22 }}>
              {d.confirm() === "upload" ? "将通过 HTTPS 上传明文 JSON，包含笔记正文、阅读记录、本机路径和完整订阅地址。服务端可读取这些内容。请核对目标，每次只新建一个版本。"
                : d.confirm() === "save" ? "应用密码将保存在当前用户的 Windows 凭据管理器，替换之前保存的 WebDAV 连接。此操作不测试连接。"
                  : "只删除此设备上 FeedLearn 保存的 WebDAV 连接。不会删除服务器中的备份。"}
            </Text>
          </View>
        ) : d.busy() ? (
          <Text style={hint}>可以关闭面板继续阅读。上传会继续执行，关闭面板会放弃本次下载预览。</Text>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={hint}>填写已有的 HTTPS 文件夹地址。使用 Basic 认证，建议使用专用应用密码。</Text>
            <View style={row}>
              <Text style={{ ...hint, width: 60 }}>目录</Text>
              <Input testID="dav-address" value={d.address()} onChange={e => d.edit("address", e.value)}
                placeholder="https://example.org/dav/FeedLearn/" style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint, width: 60 }}>账号</Text>
              <Input testID="dav-user" value={d.user()} onChange={e => d.edit("user", e.value)} placeholder="WebDAV 用户名" style={input} />
            </View>
            <View style={row}>
              <Text style={{ ...hint, width: 60 }}>密码</Text>
              <Input testID="dav-password" value={d.password()} masked onChange={e => d.edit("password", e.value)}
                placeholder={d.saved() ? "使用已保存的应用密码" : "本次使用，默认不保存"} style={input} />
            </View>
            <View style={{ ...row, flexWrap: "wrap" }}>
              <Button id="dav-load" label="载入连接" press={() => d.account("load")} />
              <Button id="dav-save" label="保存连接" disabled={d.saved()} press={() => requestConfirmation("save")} />
              <Button id="dav-forget" label="忘记连接" press={() => d.confirm.set("forget")} />
            </View>
            {d.ids().length ? <View style={{ height: 1, backgroundColor: line }} /> : null}
            {d.ids().map(id => (
              <View style={row}>
                <Text style={{ ...hint, color: ink, flex: 1 }}>
                  {new Date(Number(id.slice(13, 26))).toISOString().slice(0, 19).replace("T"," ") + " UTC  ·  " + id.slice(-6)}
                </Text>
                <Button id={"dav-preview-" + id} label="下载预览" disabled={blocked()} press={() => d.start("download", id)} />
              </View>
            ))}
          </View>
        )}
      </Scroll>
      {!d.confirm() && (d.error() || d.status()) ? <Text style={{ ...hint, color: d.error() ? "#a83228" : accent }}>{d.error() || d.status()}</Text> : null}
      {d.confirm() ? (
        <View style={row}>
          <Button id="dav-cancel" label="取消" press={() => d.confirm.set("")} />
          <View style={{ flex: 1 }} />
          <Button id="dav-confirm" label={d.confirm() === "upload" ? "确认上传" : d.confirm() === "save" ? "确认保存" : "确认删除"}
            primary danger={d.confirm() === "forget"} press={ask} />
        </View>
      ) : (
        <View style={{ ...row, flexWrap: "wrap" }}>
          <Button id="dav-back" label="返回" disabled={d.busy()} press={d.clear} />
          <View style={{ flex: 1 }} />
          <Button id="dav-list" label="查看备份" disabled={blocked()} press={() => d.start("list")} />
          <Button id="dav-upload" label="上传新备份" primary disabled={blocked()} press={() => requestConfirmation("upload")} />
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
              <Text style={{ color: ink, fontSize: 16, fontWeight: "600" }}>迁移包已通过校验</Text>
              <Text style={hint}>{t.info()?.documents + " 份笔记（含示例）  ·  " + t.info()?.subscriptions + " 个订阅"}</Text>
              <Text style={hint}>{t.info()?.cards + " 张卡片  ·  " + t.info()?.favorites + " 张收藏  ·  " + t.info()?.archived + " 张归档"}</Text>
              <Text style={{ ...hint, color: "#a83228" }}>{"选择替换会覆盖当前知识库的全部 " + t.info()?.current_cards + " 张卡片。两份知识库不会合并。"}</Text>
              <Text style={hint}>另存为独立库会在当前数据目录生成新文件夹。替换前会备份当前库，恢复后自动刷新关闭。请只恢复可信来源。</Text>
            </View>
          </Scroll>
          <View style={row}>
            <Button id="transfer-cancel" label="取消" press={t.cancel} />
            <View style={{ flex: 1 }} />
            <Button id="transfer-copy" label="另存为独立库" press={t.copy} />
            <Button id="transfer-restore" label="备份并替换" danger press={t.restore} />
          </View>
        </View>
      ) : t.dav.visible() ? <DavPanel transfer={t} /> : (
        <Scroll style={{ flex: 1 }}>
          <View style={{ gap: 15 }}>
            <Text style={{ color: ink, fontSize: 15, fontWeight: "600" }}>知识库备份</Text>
            <Text style={hint}>将完整数据库快照保存到当前知识库目录，用于回退或留存。</Text>
            {t.directory ? <Text style={{ ...hint, userSelect: "text" }}>{t.directory}</Text> : null}
            <View style={row}>
              <Button id="snapshot" label="备份知识库" press={t.backup} />
              <Button id="webdav" label={t.dav.busy() ? "WebDAV 处理中…" : "WebDAV 备份"}
                disabled={t.busy()} press={() => t.dav.visible.set(true)} />
            </View>
            <View style={{ height: 1, backgroundColor: "#dbe2de" }} />
            <Text style={{ color: ink, fontSize: 15, fontWeight: "600" }}>迁移到另一台电脑</Text>
            <Text style={hint}>导出到应用数据目录，复制 JSON 文件到新电脑后选择导入。迁移包为明文，含笔记、文件路径、订阅地址及查询参数，请勿公开分享。</Text>
            <View style={row}>
              <Button id="transfer-export" label="导出 JSON" primary press={t.exportFile} />
              <Button id="transfer-import" label="导入 JSON" disabled={t.busy()} press={() => void t.pick()} />
            </View>
            <Text style={hint}>{t.busy() ? "请等待订阅刷新完成再导入。" : "支持 64 MiB 以内的迁移包。导入前会先预览并确认。"}</Text>
          </View>
        </Scroll>
      )}
    </View>
  );
}

function SchedulePanel(p: { feeds: Feeds }) {
  const f = p.feeds;
  const option = (minutes: number, label: string) => (
    <Button id={"auto-" + minutes} label={label} primary={f.interval() === minutes} press={() => f.changeInterval(minutes)} />
  );
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 13 }}>
          <Text style={{ color: ink, fontSize: 16, fontWeight: "600" }}>多久获取一次新文章？</Text>
          <Text style={hint}>选择后立即保存。应用运行时自动检查到期的订阅，启动时补拉错过的更新。暂停的来源会跳过。</Text>
          {option(0, "关闭，仅手动刷新")}
          {option(15, "每 15 分钟")}
          {option(30, "每 30 分钟")}
          {option(60, "每 1 小时")}
          {option(180, "每 3 小时")}
          <Text style={hint}>仅访问订阅文件，不加载文章网页和图片。退出应用后停止检查。</Text>
        </View>
      </Scroll>
      <Button id="auto-back" label="返回订阅" press={() => f.scheduleOpen.set(false)} />
    </View>
  );
}

function RemovePanel(p: { feeds: Feeds }) {
  const f = p.feeds;
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 14 }}>
          <Text style={{ color: ink, fontSize: 17, fontWeight: "600" }}>{f.removing()?.name}</Text>
          <Text style={hint}>{f.removing()?.host}</Text>
          <Text style={{ ...hint, color: "#a83228" }}>{"将从当前知识库删除此订阅和 " + f.removing()?.count + " 篇文章，包括收藏、稍后、阅读记录和解析设置。此操作无法撤销。"}</Text>
          <Text style={hint}>其他订阅、本地笔记和已有备份不受影响。想保留文章，请返回选择暂停。</Text>
        </View>
      </Scroll>
      <View style={row}>
        <Button id="remove-cancel" label="取消" press={() => f.removing.set(null)} />
        <View style={{ flex: 1 }} />
        <Button id="remove-confirm" label="退订并删除" danger press={f.removeFeed} />
      </View>
    </View>
  );
}

export function FeedPanel(p: { feeds: Feeds }) {
  return (
    <View style={{ flex: 1 }}>
      {p.feeds.removing() ? <RemovePanel feeds={p.feeds} /> : p.feeds.scheduleOpen() ? <SchedulePanel feeds={p.feeds} /> : p.feeds.editing() ? <FeedRulesPanel feeds={p.feeds} /> : <FeedList feeds={p.feeds} />}
    </View>
  );
}

function FeedList(p: { feeds: Feeds }) {
  const f = p.feeds;
  return (
    <View style={{ flex: 1, gap: 13 }}>
      <View style={row}>
        <Text style={{ ...hint, flex: 1 }}>{f.subscriptions().length + " 个订阅源"}</Text>
        <Button id="feed-auto" label={f.interval() ? "自动刷新 · " + f.interval() + " 分钟" : "自动刷新 · 关"} disabled={f.refreshing()} press={() => f.scheduleOpen.set(true)} />
      </View>
      <View style={row}>
        <Input testID="feed-url" value={f.address()} onChange={e => f.address.set(e.value)}
          placeholder="粘贴 HTTPS 订阅地址（RSS / Atom）"
          style={{ flex: 1, height: 38, paddingHorizontal: 11, borderWidth: 1, borderColor: "#dbe2de",
            borderRadius: 7, fontSize: 14, color: ink }} />
        <Button id="feed-add" label="添加" primary disabled={!f.address().trim() || f.refreshing()} press={f.add} />
      </View>
      <View style={row}>
        <Text style={{ ...hint, color: f.status() ? ink : muted, flex: 1, numberOfLines: 2 }}>
          {f.status() || (f.interval() ? "应用运行时自动更新。暂停可保留文章。" : "仅手动刷新。暂停保留文章，退订会删除。")}
        </Text>
        {f.refreshing() ? (
          <Button id="feed-stop" label="停止刷新" press={f.stop} />
        ) : (
          <Button id="feed-refresh" label="全部刷新" disabled={!f.subscriptions().some(s => s.enabled)} press={() => f.refresh()} />
        )}
      </View>
      {!f.subscriptions().length ? (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 8 }}>
          <Text style={{ fontWeight: "600", fontSize: 16, color: ink }}>还没有订阅</Text>
          <Text style={hint}>添加后点击刷新，即可离线阅读摘要和源内正文。</Text>
        </View>
      ) : (
        <List each={f.subscriptions()} estimatedItemSize={104} style={{ flex: 1 }}>
          {(s, i) => (
            <View style={{ height: 104, justifyContent: "center", borderTopWidth: 1, borderColor: "#dbe2de", gap: 5 }}>
              <View style={row}>
                <Text style={{ color: ink, fontSize: 15, fontWeight: "600", flex: 1, numberOfLines: 1 }}>{s().title}</Text>
                {s().rules ? <Text style={{ ...hint, color: accent }}>手动解析</Text> : null}
                <Text style={hint}>{s().count + " 篇"}</Text>
              </View>
              <Text style={{ ...hint, color: s().error ? "#ab3729" : muted, numberOfLines: 1 }}>
                {s().error || s().host + " · " + (s().checked ? new Date(s().checked! * 1000).toLocaleString() : "尚未刷新")}
              </Text>
              <View style={row}>
                <Button id={"feed-read-" + i()} label="阅读" disabled={!s().count || f.refreshing()} press={() => f.source(s().name)} />
                {s().enabled ? <Button id={"feed-fetch-" + i()} label="刷新" disabled={f.refreshing()} press={() => f.refresh(s().id)} /> : null}
                <Button id={"feed-rules-" + i()} label="解析设置" disabled={f.refreshing()} press={() => f.editRules(s())} />
                <View style={{ flex: 1 }} />
                <Button id={"feed-toggle-" + i()} label={s().enabled ? "暂停" : "恢复订阅"} disabled={f.refreshing()} press={() => f.enable(s())} />
                <Button id={"feed-remove-" + i()} label="退订" disabled={f.refreshing()} press={() => f.removing.set(s())} />
              </View>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
