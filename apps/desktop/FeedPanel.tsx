import { List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

type Feeds = ReturnType<typeof createReader>["feeds"];
const ink = "#20263c", accent = "#5145c7", muted = "#666b82";
const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
const hint = { color: muted, fontSize: 13, lineHeight: 18 } as const;

function Button(p: { id: string; label: string; press: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <View testID={p.id} role="button" onPress={() => { if (!p.disabled) p.press(); }}
      style={{ height: 34, paddingHorizontal: 11, borderRadius: 8, alignItems: "center", justifyContent: "center",
        cursor: p.disabled ? "default" : "pointer",
        backgroundColor: p.disabled ? "#f4f4f8" : p.primary ? accent : "#eeecff" }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: p.disabled ? muted : p.primary ? "#fff" : accent }}>
        {p.label}
      </Text>
    </View>
  );
}

function RuleInput(p: { id: string; label: string; hint: string; value: Feeds["titleField"] }) {
  return (
    <View style={row}>
      <Text style={{ width: 68, fontSize: 14, color: ink }}>{p.label}</Text>
      <Input testID={p.id} value={p.value()} onChange={e => p.value.set(e.value)}
        placeholder={p.hint} style={{ flex: 1, height: 37, borderRadius: 8, borderWidth: 1, borderColor: "#dfe1ec",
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
          <View style={{ gap: 10, backgroundColor: "#f6f6fd", borderRadius: 10, padding: 16 }}>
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

export function FeedPanel(p: { feeds: Feeds }) {
  return (
    <View style={{ flex: 1 }}>
      {p.feeds.editing() ? <FeedRulesPanel feeds={p.feeds} /> : <FeedList feeds={p.feeds} />}
    </View>
  );
}

function FeedList(p: { feeds: Feeds }) {
  const f = p.feeds;
  const hasArticles = () => f.subscriptions().some(s => s.count > 0);
  return (
    <View style={{ flex: 1, gap: 11 }}>
      <View style={row}>
        <Button id="feed-mixed" label="混合阅读" primary disabled={!hasArticles() || f.refreshing()} press={() => f.read("mixed")} />
        <Button id="feed-articles" label="只读订阅" disabled={!hasArticles() || f.refreshing()} press={() => f.read("articles")} />
        <Button id="feed-notes" label="只读笔记" disabled={f.refreshing()} press={() => f.read("notes")} />
      </View>
      <Text style={hint}>混合阅读每 10 张含 7 张笔记和 3 篇订阅，数量不足时自动补位。</Text>
      <View style={row}>
        <Input testID="feed-url" value={f.address()} onChange={e => f.address.set(e.value)}
          placeholder="粘贴 HTTPS 订阅地址（RSS / Atom）"
          style={{ flex: 1, height: 38, paddingHorizontal: 11, borderWidth: 1, borderColor: "#dfe1ec",
            borderRadius: 9, fontSize: 14, color: ink }} />
        <Button id="feed-add" label="添加" primary disabled={!f.address().trim() || f.refreshing()} press={f.add} />
      </View>
      <View style={row}>
        <Text style={{ ...hint, color: f.status() ? ink : muted, flex: 1, numberOfLines: 2 }}>
          {f.status() || "手动刷新才联网。停订后仍保留本地摘要和阅读记录。"}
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
            <View style={{ height: 104, justifyContent: "center", borderTopWidth: 1, borderColor: "#ececf5", gap: 5 }}>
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
                <Button id={"feed-toggle-" + i()} label={s().enabled ? "停订" : "恢复订阅"} disabled={f.refreshing()} press={() => f.enable(s())} />
              </View>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
