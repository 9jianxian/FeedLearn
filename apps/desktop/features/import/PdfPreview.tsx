import { pdfTrail, tr } from "../i18n";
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
        ? tr("已检查 ") + pdf.progress().done + " / " + pdf.progress().total + tr(" 页")
        : tr("正在本地读取 PDF…")}</Text>
      <View style={{ ...row, justifyContent: "flex-end" }}>
        <Button id="pdf-cancel" label={tr("取消解析")} press={p.r.close} />
      </View>
    </View>
  );
}

export function PdfSummary(p: { info: PdfReport }) {
  const info = p.info;
  const notes = [
    info.lopdf ? tr("lopdf 原生") : "",
    info.rules.pages ? tr("选取第 {0} 页", info.rules.pages) : "",
    info.retained ? tr("保留范围外 ") + info.retained + tr(" 张旧卡") : "",
    info.contents?.length ? tr("已跳过目录页 {0}",info.contents.join(tr("、"))) : "",
    info.empty.length ? tr("无文字，已跳过第 {0} 页", info.empty.join(tr("、"))) : "",
    info.failed.length ? tr("无法可靠读取，已跳过第 {0} 页", info.failed.join(tr("、"))) : "",
    info.columns.length ? tr("第 {0} 页按双栏排列", info.columns.join(tr("、"))) : "",
  ].filter(Boolean);
  return (
    <View style={{ height: notes.length ? 42 : 22 }}>
      <Scroll testID="pdf-info" style={{ flex: 1 }}>
        <Text style={{ ...hint(), color: info.empty.length || info.failed.length ? palette().warning : palette().accent }}>
          {tr("共 {0} 页 · ", info.pages) + (notes.length ? notes.join(tr("。")) + tr("。") : "") +
            (info.grouped ? tr("按目录分卡，跨页章节保持完整。") :
              tr("每卡最多 ") + info.rules.length + tr(" 字，") + (info.rules.sentences ? tr("优先断句") : tr("固定字数")) + tr("。请核对阅读顺序。"))}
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
            <Button id="pdf-back" label={tr("返回卡片列表")} press={r.closeReviewDetail} />
            <Text style={hint()}>{pdfTrail(r.reviewDetail()?.new.trail)}</Text>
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
              accessibilityLabel={tr("预览 ") + pdfTrail(item().trail)}
              onPress={() => r.openReviewDetail(item().index)}
              hoverStyle={{ backgroundColor: palette().raised }}
              style={{ ...row, gap: 12, height: 62, paddingHorizontal: 6, cursor: "pointer",
                borderBottomWidth: 1, borderColor: palette().line }}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, color: palette().ink, numberOfLines: 1 }}>{item().title}</Text>
                <Text style={hint()}>{pdfTrail(item().trail)}</Text>
              </View>
              <Text style={{ ...hint(), color: palette().accent }}>{tr("预览 ›")}</Text>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
