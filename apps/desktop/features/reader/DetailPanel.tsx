import { displayTrail, tr } from "../i18n";
import { Image, Text, View, Scroll } from "nsh";
import { TextView } from "nsh/base";
import { Button, inlineRow as row, small, safe, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function DetailPanel(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 15, overflow: "hidden" }}>
      <Text style={{ ...small(), numberOfLines: 1 }}>
        {r.current()?.name + "   /   " + (r.current()?.rss ? tr("订阅内容") : displayTrail(r.current()) || tr("正文"))}
      </Text>
      {!r.current()?.rss && /\.pdf$/i.test(r.current()?.name ?? "") ? (
        <View style={{ gap: 6 }}>
          <View style={{ ...row, gap: 10 }}>
            {r.original.url() ? (
              <Button id="pdf-text" label={tr("返回文字")} press={r.original.clear} />
            ) : (
              <Button id="pdf-original" label={r.original.busy() ? tr("正在定位…") : tr("查看原页")}
                press={() => void r.original.open()} disabled={r.original.busy()} />
            )}
            <Button id="pdf-locate" label={tr("重新选择原件")} press={() => void r.original.open(true)} disabled={r.original.busy()} />
            <Text style={{ ...small(), flex: 1 }}>{tr("原件仅在本次会话中使用")}</Text>
          </View>
          {r.original.error() ? <Text style={{ ...small(), color: palette().warning }}>{r.original.error()}</Text> : null}
        </View>
      ) : null}
      {r.feeds.article() ? (
        <View style={{ ...row, gap: 12 }}>
          <Text style={{ ...small(), flex: 1, userSelect: "text", numberOfLines: 2 }}>{r.feeds.article() ?? ""}</Text>
          <View testID="open-article" role="button" onPress={() => void r.feeds.openArticle()}
            style={{ ...box, paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: palette().control }}>
            <Text style={{ color: palette().accent, fontSize: 14 }}>{tr("浏览器打开原文 ↗")}</Text>
          </View>
        </View>
      ) : null}
      {r.original.url() ? (
        <Scroll testID="pdf-sheet" style={{ flex: 1 }}>
          <Image testID="pdf-image" src={r.original.url()} style={{ width: "100%", aspectRatio: r.original.aspectRatio() }}
            onError={() => { r.original.clear(); r.original.error.set(tr("无法显示原页，请重新选择原件")); }} />
        </Scroll>
      ) : (
      <Scroll testID="detail-scroll" style={{ flex: 1 }}>
        {r.current()?.rss || /\.(txt|pdf)$/i.test(r.current()?.name ?? "") ? (
          <Text
            style={{
              userSelect: "text",
              ...r.appearance.type(compact()), color: palette().ink,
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
              root: { ...r.appearance.type(compact()), color: palette().ink },
              codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
              codeBlockCode: {
                color: "#eef0fb",
                ...r.appearance.type(compact(), true),
              },
            }}
          />
        )}
      </Scroll>
      )}
    </View>
  );
}
