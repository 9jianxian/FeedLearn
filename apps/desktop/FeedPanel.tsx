import { tr, local as t, nativeMessage } from "./features/i18n";
import {Icon} from "./Art";
import { List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

import { Button, handset, hint, row, palette } from "./Ui";
type Feeds = ReturnType<typeof createReader>["feeds"];

function RuleInput(p: { id: string; label: string; hint: string; value: Feeds["titleField"] }) {
  return (
    <View style={row}>
      <Text style={{ width: 68, fontSize: 14, color: palette().ink }}>{p.label}</Text>
      <Input testID={p.id} value={p.value()} onChange={e => p.value.set(e.value)}
        placeholder={p.hint} style={{ flex: 1, height: 37, borderRadius: 8, borderWidth: 1, borderColor: palette().border,
          paddingHorizontal: 11, fontSize: 14, color: palette().ink }} />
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
      <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600", numberOfLines: 1 }}>
        {f.editing()?.name}
      </Text>
      <View style={row}>
        <Button id="parse-auto" label={tr("自动解析")} primary={!f.manual()} press={() => select(false)} />
        <Button id="parse-manual" label={tr("手动设置")} primary={f.manual()} press={() => select(true)} />
        <Text style={{ ...hint(), flex: 1, textAlign: "right" }}>{tr("仅此订阅")}</Text>
      </View>
      <Button id="feed-cache" label={f.cacheFeed() ? tr("刷新时缓存图片 · 开") : tr("刷新时缓存图片 · 关")} primary={f.cacheFeed()} press={() => f.cacheFeed.set(!f.cacheFeed())} />
      <Scroll style={{ flex: 1 }}>
        {f.manual() ? (
          <View style={{ gap: 11, paddingVertical: 3 }}>
            <Text style={hint()}>{tr("填写每篇文章的 XML 子标签名，区分大小写。留空或没有内容时自动识别。")}</Text>
            <RuleInput id="parse-title" label={tr("标题")} hint="title" value={f.titleField} />
            <RuleInput id="parse-summary" label={tr("摘要")} hint={tr("summary 或 description")} value={f.summaryField} />
            <RuleInput id="parse-content" label={tr("正文")} hint={tr("content 或 content:encoded")} value={f.contentField} />
            <RuleInput id="parse-length" label={tr("截取长度")} hint={tr("1 到 800 字符")} value={f.excerptLength} />
            <Text style={hint()}>{tr("缺少摘要时才从正文截取。选择自动解析并保存，即可恢复默认设置。")}</Text>
          </View>
        ) : (
          <View style={{ gap: 10, backgroundColor: palette().side, borderRadius: 10, padding: 16 }}>
            <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>{tr("优先使用订阅源提供的摘要")}</Text>
            <Text style={hint()}>{tr("自动读取 summary 或 description。没有摘要时，从正文开头截取最多 320 个字符。")}</Text>
            <Text style={hint()}>{tr("详情展示 content 或 content:encoded 中的文字。来源只提供摘要时，详情保留摘要与出处。")}</Text>
          </View>
        )}
      </Scroll>
      {f.settingsError() ? <Text style={{ ...hint(), color: palette().danger }}>{f.settingsError()}</Text> : null}
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="parse-cancel" label={tr("取消")} press={() => f.editing.set(null)} />
        <View style={{ flex: 1 }} />
        <Button id="parse-save" label={tr("保存")} press={() => f.saveRules(false)} />
        {f.editing()?.enabled ? <Button id="parse-refresh" label={tr("保存并刷新")} primary press={() => f.saveRules(true)} /> : null}
      </View>
    </View>
  );
}

function SchedulePanel(p: { feeds: Feeds }) {
  const f = p.feeds;
  const option = (minutes: number, label: string) => (
    <Button id={"auto-" + minutes} label={label} primary={f.interval() === minutes} disabled={f.refreshing()} press={() => f.changeInterval(minutes)} />
  );
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 13 }}>
          <Text style={{ color: palette().ink, fontSize: 16, fontWeight: "600" }}>{tr("多久获取一次新文章？")}</Text>
          <Text style={hint()}>{tr("选择后立即保存。应用运行时自动检查到期的订阅，启动时补拉错过的更新。暂停的来源会跳过。")}</Text>
          {option(0, tr("关闭，仅手动刷新"))}
          {option(15, tr("每 15 分钟"))}
          {option(30, tr("每 30 分钟"))}
          {option(60, tr("每 1 小时"))}
          {option(180, tr("每 3 小时"))}
          <Text style={hint()}>{tr("仅访问订阅文件，不加载文章网页和图片。退出应用后停止检查。")}</Text>
        </View>
      </Scroll>
      <Button id="auto-back" label={tr("返回订阅")} press={() => f.scheduleOpen.set(false)} />
    </View>
  );
}

function RemovePanel(p: { feeds: Feeds }) {
  const f = p.feeds;
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 14 }}>
          <Text style={{ color: palette().ink, fontSize: 17, fontWeight: "600" }}>{f.removing()?.name}</Text>
          <Text style={hint()}>{f.removing()?.host}</Text>
          <Text style={{ ...hint(),padding:12,borderRadius:8,backgroundColor:palette().dangerBg,color: palette().danger }}>{tr("将从当前知识库删除此订阅和 ") + ((f.removing()?.count??0)-(f.keepArticles()?f.keepCount():0)) + t(" 篇文章。此操作无法撤销。"," articles. This cannot be undone.")}</Text>
          {f.keepCount()?<View style={{gap:8}}>
            <Button id="keep-articles" selected={f.keepArticles()} press={()=>f.keepArticles.set(!f.keepArticles())}
              label={(f.keepArticles()?t("保留","Keep"):tr("删除"))+" "+f.keepCount()+t(" 篇有标记的文章"," marked articles")}/>
            <Text style={hint()}>{f.keepArticles()?t("收藏、稍后再看或有批注的文章将转为本地文字笔记，保留原始链接。","Marked articles will be saved locally with source links."):t("收藏、稍后再看和批注也会被删除。","Saved items and annotations will also be removed.")}</Text>
          </View>:null}
          <Text style={hint()}>{tr("其他订阅、本地笔记和已有备份不受影响。想保留文章，请返回选择暂停。")}</Text>
        </View>
      </Scroll>
      <View style={row}>
        <Button id="remove-cancel" label={tr("取消")} press={() => f.removing.set(null)} />
        <View style={{ flex: 1 }} />
        <Button id="remove-confirm" label={f.keepArticles()&&f.keepCount()?t("退订并保留标记","Keep marked items"):tr("退订并删除")} danger press={f.removeFeed} />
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
        <Icon name="rss" size={22} color={palette().warning}/>
        <Text style={{fontSize:16,fontWeight:"600",color:palette().ink,flex:1}}>{f.subscriptions().length + tr(" 个订阅源")}</Text>
        <Button id="feed-auto" label={f.interval() ? tr("自动刷新 · ") + f.interval() + tr(" 分钟") : tr("自动刷新 · 关")} disabled={f.refreshing()} press={() => f.scheduleOpen.set(true)} />
      </View>
      <View style={row}>
        <Input testID="feed-url" value={f.address()} onChange={e => f.address.set(e.value)}
          placeholder={tr("粘贴 HTTPS 订阅地址（RSS / Atom）")}
          style={{ flex: 1, height: handset()?44:40, paddingHorizontal: 11, borderWidth: 1, borderColor: palette().border,
            borderRadius: 7, fontSize: 14, color: palette().ink }} />
        <Button id="feed-add" label={tr("添加")} primary disabled={!f.address().trim() || f.refreshing()} press={f.add} />
      </View>
      <View style={row}>
        <Text style={{ ...hint(), color: f.status() ? palette().ink : palette().muted, flex: 1, numberOfLines: 2 }}>
          {f.status() || (f.interval() ? tr("应用运行时自动更新。暂停可保留文章。") : tr("仅手动刷新。暂停保留文章，退订会删除。"))}
        </Text>
        {f.refreshing() ? (
          <Button id="feed-stop" label={tr("停止刷新")} press={f.stop} />
        ) : f.subscriptions().length ? (
          <Button id="feed-refresh" label={tr("全部刷新")} disabled={!f.subscriptions().some(s => s.enabled)} press={() => f.refresh()} />
        ) : null}
      </View>
      {!f.subscriptions().length ? (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 8 }}>
          <View style={{width:60,height:60,alignItems:"center",justifyContent:"center",borderRadius:14,backgroundColor:palette().warningBg}}>
            <Icon name="rss" size={32} color={palette().warning}/>
          </View>
          <Text style={{ fontWeight: "600", fontSize: 18, color: palette().ink }}>{tr("还没有订阅")}</Text>
          <Text style={hint()}>{tr("添加后点击刷新，即可离线阅读摘要和源内正文。")}</Text>
        </View>
      ) : (
        <List contentOffset={f.scroll.start()} onScroll={f.scroll.scroll} each={f.subscriptions()} estimatedItemSize={handset()?158:104} style={{ flex: 1 }}>
          {(s, i) => (
            <View style={{ minHeight: handset()?128:112,paddingVertical:handset()?10:8, justifyContent: "center", borderTopWidth: 1, borderColor: palette().line, gap: 7 }}>
              <View style={row}>
                <View style={{width:7,height:7,borderRadius:4,backgroundColor:s().error?palette().danger:!s().enabled?palette().faint:palette().accent}}/>
                <Text style={{ color: palette().ink, fontSize: 16, fontWeight: "600", flex: 1, numberOfLines: 1 }}>{s().title}</Text>
                {!s().enabled ? <Text style={{ ...hint(), color: palette().warning }}>{tr("已暂停")}</Text> : null}
                {s().rules ? <Text style={{ ...hint(), color: palette().accent }}>{tr("手动解析")}</Text> : null}
                <Text style={hint()}>{s().count + tr(" 篇")}</Text>
              </View>
              <Text style={{ ...hint(), color: s().error ? palette().danger : palette().muted, numberOfLines: s().error?2:1 }}>
                {nativeMessage(s().error ?? "") || s().host + " · " + (s().checked ? new Date(s().checked! * 1000).toLocaleString() : tr("尚未刷新"))}
              </Text>
              <View style={{...row,flexWrap:"wrap",gap:handset()?5:8}}>
                {s().count ? <Button id={"feed-read-" + i()} label={tr("阅读")} disabled={f.refreshing()} press={() => f.source(s().name)} /> : null}
                {s().enabled ? <Button id={"feed-fetch-" + i()} label={tr("刷新")} disabled={f.refreshing()} press={() => f.refresh(s().id)} /> : null}
                <Button id={"feed-rules-" + i()} label={tr("解析设置")} disabled={f.refreshing()} press={() => f.editRules(s())} />
                <View style={{ flex: 1 }} />
                <Button id={"feed-toggle-" + i()} label={s().enabled ? tr("暂停") : tr("恢复订阅")} disabled={f.refreshing()} press={() => f.enable(s())} />
                <Button id={"feed-remove-" + i()} label={tr("退订")} disabled={f.refreshing()} press={() => {f.keepArticles.set(true);f.removing.set(s());}} />
              </View>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
