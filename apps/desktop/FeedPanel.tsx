import { List, Text, View } from "nsh";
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

export function FeedPanel(p: { feeds: Feeds }) {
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
          <Text style={hint}>添加后点击刷新，即可离线阅读最新摘要。</Text>
        </View>
      ) : (
        <List each={f.subscriptions()} estimatedItemSize={104} style={{ flex: 1 }}>
          {(s, i) => (
            <View style={{ height: 104, justifyContent: "center", borderTopWidth: 1, borderColor: "#ececf5", gap: 5 }}>
              <View style={row}>
                <Text style={{ color: ink, fontSize: 15, fontWeight: "600", flex: 1, numberOfLines: 1 }}>{s().title}</Text>
                <Text style={hint}>{s().count + " 篇"}</Text>
              </View>
              <Text style={{ ...hint, color: s().error ? "#ab3729" : muted, numberOfLines: 1 }}>
                {s().error || s().host + " · " + (s().checked ? new Date(s().checked! * 1000).toLocaleString() : "尚未刷新")}
              </Text>
              <View style={row}>
                <Button id={"feed-read-" + i()} label="阅读" disabled={!s().count || f.refreshing()} press={() => f.source(s().name)} />
                {s().enabled ? <Button id={"feed-fetch-" + i()} label="刷新" disabled={f.refreshing()} press={() => f.refresh(s().id)} /> : null}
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
