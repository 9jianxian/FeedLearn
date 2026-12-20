import { Image, Text, View, Scroll } from "nsh";
import { TextView } from "nsh/base";
import { Button, inlineRow as row, small, safe, box, accent, ink } from "../../Ui";
import type { createReader } from "../../reader";

export function DetailPanel(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 15, overflow: "hidden" }}>
      <Text style={{ ...small, numberOfLines: 1 }}>
        {r.current()?.name + "   /   " + (r.current()?.rss ? "订阅内容" : r.current()?.trail || "正文")}
      </Text>
      {!r.current()?.rss && /\.pdf$/i.test(r.current()?.name ?? "") ? (
        <View style={{ gap: 6 }}>
          <View style={{ ...row, gap: 10 }}>
            {r.original.url() ? (
              <Button id="pdf-text" label="返回文字" press={r.original.clear} />
            ) : (
              <Button id="pdf-original" label={r.original.busy() ? "正在定位…" : "查看原页"}
                press={() => void r.original.open()} disabled={r.original.busy()} />
            )}
            <Button id="pdf-locate" label="重新选择原件" press={() => void r.original.open(true)} disabled={r.original.busy()} />
            <Text style={{ ...small, flex: 1 }}>原件仅在本次会话中使用</Text>
          </View>
          {r.original.error() ? <Text style={{ ...small, color: "#994621" }}>{r.original.error()}</Text> : null}
        </View>
      ) : null}
      {r.feeds.article() ? (
        <View style={{ ...row, gap: 12 }}>
          <Text style={{ ...small, flex: 1, userSelect: "text", numberOfLines: 2 }}>{r.feeds.article() ?? ""}</Text>
          <View testID="open-article" role="button" onPress={() => void r.feeds.openArticle()}
            style={{ ...box, paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: "#eef3f0" }}>
            <Text style={{ color: accent, fontSize: 14 }}>浏览器打开原文 ↗</Text>
          </View>
        </View>
      ) : null}
      {r.original.url() ? (
        <Scroll testID="pdf-sheet" style={{ flex: 1 }}>
          <Image testID="pdf-image" src={r.original.url()} style={{ width: "100%", height: r.original.height() }}
            onError={() => { r.original.clear(); r.original.error.set("无法显示原页，请重新选择原件"); }} />
        </Scroll>
      ) : (
      <Scroll testID="detail-scroll" style={{ flex: 1 }}>
        {r.current()?.rss || /\.(txt|pdf)$/i.test(r.current()?.name ?? "") ? (
          <Text
            style={{
              userSelect: "text",
              fontSize: compact() ? 15 : 17,
              color: ink,
              lineHeight: compact() ? 25 : 30,
            }}
          >
            {r.body()}
          </Text>
        ) : (
          <TextView
            selectable
            markdown={r.body()}
            options={safe}
            styles={{
              root: { fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 29, color: ink },
              codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
              codeBlockCode: {
                color: "#eef0fb",
                fontSize: compact() ? 13 : 14,
                lineHeight: compact() ? 20 : 22,
              },
            }}
          />
        )}
      </Scroll>
      )}
    </View>
  );
}
