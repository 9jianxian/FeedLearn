import { List, Scroll, Text, View } from "nsh";
import { Button, hint, inlineRow as row, palette } from "../../Ui";
import type { createReader } from "../../reader";
import type { PdfReport } from "./pdf";

type Reader = ReturnType<typeof createReader>;

export function PdfProgress(p: { r: Reader }) {
  const pdf = p.r.pdf;
  return (
    <View style={{ gap: 18 }}>
      <Text style={{ color: palette().ink, fontSize: 15, numberOfLines: 1 }}>{pdf.filename()}</Text>
      <Text style={hint()}>{pdf.progress().total
        ? "已检查 " + pdf.progress().done + " / " + pdf.progress().total + " 页"
        : "正在本地读取 PDF…"}</Text>
      <View style={{ ...row, justifyContent: "flex-end" }}>
        <Button id="pdf-cancel" label="取消解析" press={p.r.close} />
      </View>
    </View>
  );
}

export function PdfSummary(p: { info: PdfReport }) {
  const info = p.info;
  const notes = [
    info.rules.pages ? "选取第 " + info.rules.pages + " 页" : "",
    info.retained ? "保留范围外 " + info.retained + " 张旧卡" : "",
    info.empty.length ? "无文字，已跳过第 " + info.empty.join("、") + " 页" : "",
    info.failed.length ? "无法可靠读取，已跳过第 " + info.failed.join("、") + " 页" : "",
    info.columns.length ? "第 " + info.columns.join("、") + " 页按双栏排列" : "",
  ].filter(Boolean);
  return (
    <View style={{ height: notes.length ? 42 : 22 }}>
      <Scroll testID="pdf-info" style={{ flex: 1 }}>
        <Text style={{ ...hint(), color: info.empty.length || info.failed.length ? palette().warning : palette().accent }}>
          {"共 " + info.pages + " 页 · " + (notes.length ? notes.join("。") + "。" : "") +
            "每卡最多 " + info.rules.length + " 字，" + (info.rules.sentences ? "优先断句" : "固定字数") + "。请核对阅读顺序。"}
        </Text>
      </Scroll>
    </View>
  );
}

export function PdfCards(p: { r: Reader }) {
  const r = p.r;
  return (
    <View style={{ flex: 1 }}>
      {r.reviewDetail() ? (
        <View style={{ flex: 1, gap: 12 }}>
          <View style={{ ...row, gap: 14 }}>
            <Button id="pdf-back" label="返回卡片列表" press={r.closeReviewDetail} />
            <Text style={hint()}>{r.reviewDetail()?.new.trail}</Text>
          </View>
          <Scroll testID="pdf-body" style={{ flex: 1 }}>
            <Text style={{ userSelect: "text", color: palette().ink, fontSize: 15, lineHeight: 25 }}>
              {r.reviewDetail()?.new.body}
            </Text>
          </Scroll>
        </View>
      ) : (
        <List each={r.review()?.items ?? []} style={{ flex: 1 }} estimatedItemSize={62}>
          {(item) => (
            <View testID={"pdf-card-" + item().index} role="button"
              accessibilityLabel={"预览 " + item().trail}
              onPress={() => r.openReviewDetail(item().index)}
              hoverStyle={{ backgroundColor: palette().raised }}
              style={{ ...row, gap: 12, height: 62, paddingHorizontal: 6, cursor: "pointer",
                borderBottomWidth: 1, borderColor: palette().line }}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, color: palette().ink, numberOfLines: 1 }}>{item().title}</Text>
                <Text style={hint()}>{item().trail}</Text>
              </View>
              <Text style={{ ...hint(), color: palette().accent }}>预览 ›</Text>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
