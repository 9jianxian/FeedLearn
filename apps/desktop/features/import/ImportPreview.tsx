import {changedLines,unmatchedQuotes} from "./changes";
import { NoteText } from "../reader/NoteText";
import { tr,local as t, nativeMessage } from "../i18n";
import { PdfCards, PdfSummary } from "./PdfPreview";
import { HeadingLevel } from "../../Ui";
import { ImageReview } from "./ImageProgress";
import { signal, windowSize, computed, Text, View, List, Scroll } from "nsh";
import { Input } from "nsh/base";
import { Button, SelectBox, Tag, StateTags, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader, ReviewItem } from "../../reader";

const changeLabels = (): Record<string, string> => ({
  added: tr("新增"),
  modified: tr("内容修改"),
  unchanged: tr("保持不变"),
  restored: tr("恢复归档"),
  conflict: tr("需要确认"),
});
const changeColors = (): Record<string, { color: string; background: string }> => ({
  added: { color: palette().success, background: palette().successBg },
  modified: { color: palette().warning, background: palette().warningBg },
  unchanged: { color: palette().muted, background: palette().control },
  restored: { color: palette().success, background: palette().successBg },
  conflict: { color: palette().danger, background: palette().dangerBg },
});

export function chapterHint(item?:ReviewItem){
  if(!item)return "";
  if(/^(目录|索引|contents|table of contents|toc)$/i.test(item.title.trim()))return t("目录","Contents");
  if(/^(返回顶部|导航|版权声明|navigation|back to top|copyright)$/i.test(item.title.trim()))return t("可能无关","Navigation");
  return (item.length??100)<24?t("短章","Short"):"";
}
export function Comparison(p:{r:ReturnType<typeof createReader>}){
  const r=p.r;
  return <View style={{gap:4}}>
    {r.equivalent().length?<Text testID="same-content" style={{...small(),color:palette().warning,numberOfLines:2}}>
      {t("已有相同正文 · ","Same text in ")+r.equivalent().join("、")+t("。继续将按当前文件名保存。"," · Saved separately under this name.")}</Text>:null}
    {r.impact()?<Text testID="update-impact" style={{...small(),color:palette().warning,numberOfLines:2}}>{r.impact()}</Text>:null}
    {r.draft()?.revision&&r.review()?.counts.unchanged&&!r.conflictsOnly()?<View style={{...row,gap:8}}>
      <Text style={{...small(),flex:1}}>{t("显示 ","Showing ")+r.previewItems().length+" / "+r.review()?.items.length}</Text>
      <Button id="changes-only" label={r.changesOnly()?t("全部章节","All sections"):t("只看变化","Changes only")} selected={r.changesOnly()} press={()=>r.changesOnly.set(!r.changesOnly())}/>
    </View>:null}
  </View>;
}
export function ImportPreview(p: { r: ReturnType<typeof createReader>; compact: () => boolean; dismiss: () => void }) {
  const { r, compact, dismiss } = p;
  const advanced=signal(false);
  const canSplit=()=>!r.phone&&r.folderItem()===null&&!r.reviewDetail()&&!r.pendingOpen()
    &&/\.(md|markdown)$/i.test(r.draft()?.name??"");
  const list = computed(() => r.conflictsOnly() ? r.unresolved() : r.previewItems());
  const changeLabel = (item: ReviewItem) => {
    const base = changeLabels()[item.change];
    if (item.group !== null && item.resolved) {
      return base + (item.inheritId !== null ? tr(" · 已继承旧卡") : tr(" · 作为新卡"));
    }
    return base;
  };
  const owners = computed(() => {
    const map = new Map<number, number>();
    for (const [index, id] of r.decisions()) if (id !== null) map.set(id, index);
    return map;
  });
  const reviewItem = () => {
    const index = r.expandedReview();
    return index === null ? undefined : r.review()?.items[index];
  };
  const changes=computed(()=>{
    const item=r.reviewDetail();
    if(!item?.old||reviewItem()?.group!==null||item.old.body===item.new.body)return null;
    const diff=changedLines(item.old.body,item.new.body);
    let missing:number|null=null;
    try{missing=unmatchedQuotes(item.new.body,r.study.readMarks(item.old.id));}catch{/* Preserve access to both texts. */}
    return {...diff,missing};
  });
  const compare=()=>!r.phone&&!compact()&&windowSize().width>=1080&&!!r.reviewDetail()?.old&&reviewItem()?.group===null;
  const risk=(item:ReviewItem)=>item.change==="unchanged"&&!item.moved?"":r.updateRisk(item.inheritId??item.oldId);
  const reviewGroup = () => {
    const item = reviewItem();
    if (!item || item.group === null) return undefined;
    return r.review()?.groups[item.group];
  };
  const pageSize = 5;
  const filtered = computed(() => {
    const candidates = reviewGroup()?.candidates ?? [];
    const q = r.candidateQuery().trim().toLowerCase();
    return q ? candidates.filter((c) =>
      (c.title + " " + c.trail + " " + c.id).toLowerCase().includes(q)) : candidates;
  });
  const pageCount = computed(() => Math.max(1, Math.ceil(filtered().length / pageSize)));
  const pageRows = computed(() => {
    const start = r.candidatePage() * pageSize;
    return filtered().slice(start, start + pageSize);
  });
  function setPage(page: number) {
    r.inspected.set(null);
    r.candidatePage.set(Math.min(pageCount() - 1, Math.max(0, page)));
  }
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 14 }}>
      {r.imports.busy() || r.imports.incomplete()? <ImageReview images={r.imports} cancel={dismiss} save={r.save}/> :
      <View style={{flex:1,gap:compact()?8:14}}>
      <View style={{ ...row, gap: 12,backgroundColor:palette().control,borderRadius:8,padding:compact()?8:12 }}>
        <Text style={{ flex: 1, fontWeight:"600",fontSize: compact() ? 14 : 17, color: palette().ink, numberOfLines: 1 }}>
          {r.draft()?.name + "  ·  " + ((r.draft()?.titles.length??0)-r.omitted().size) + tr(" 张卡片")}
        </Text>
        {canSplit()?<Button id="split-options" label={advanced()?t("收起选项","Hide options"):t("切分与图片","Sections & images")} selected={advanced()} press={()=>advanced.set(!advanced())}/>:null}
        {r.draft()?.pdf && !r.reviewDetail() ? (
          <Button id="pdf-options" label={tr("章节与切分")} press={r.editPdf} />
        ) : null}
      </View>
      {!r.reviewDetail()&&!r.pendingOpen()&&(r.draft()?.revision||r.equivalent().length)?<Comparison r={r}/>:null}
      {r.draft()?.pdf && !r.reviewDetail() ? <PdfSummary info={r.draft()!.pdf!} /> : null}
      {(r.phone||advanced())&&r.folderItem() === null && !r.reviewDetail() && !r.pendingOpen() && /\.(md|markdown)$/i.test(r.draft()?.name ?? "") ?
        <HeadingLevel markdownLevel={r.folder.markdownLevel} selectLevel={r.folder.selectLevel}/> : null}
      {canSplit()&&!advanced()&&r.imports.info().count?<Text style={small()}>{r.imports.copy()?t("将保存插图副本","Saving image copies"):t("插图按需读取，移走原件可能影响显示","Images depend on access to the original")}</Text>:null}
      {(!canSplit()||advanced()||!!r.imports.error())&&(r.imports.info().count || r.imports.info().pdf) && r.folderItem() === null && !r.reviewDetail() && !r.pendingOpen() ? (
        <View style={{gap:6}}>
          <View style={{...row, gap:8, flexWrap:"wrap"}}>
            {r.imports.info().count?<Text style={small()}>{tr("插图 {0}",r.imports.info().count)}</Text>:null}
            <Button id="image-link" label={r.imports.temporary()?t("仅导入文字","Text only"):tr("关联原件")} primary={!r.imports.copy()} disabled={r.imports.busy()} press={() => r.imports.change(false)} />
            <Button id="image-copy" label={r.draft()?.pdf?tr("保存 PDF 副本")+" · "+((r.imports.info().size??0)/1048576).toFixed(1)+" MiB":tr("保存插图副本")} primary={r.imports.copy()} disabled={r.imports.busy()} press={() => r.imports.change(true)} />
            {r.imports.copy() && r.imports.info().hosts?.length ? <Button id="image-remote" label={r.imports.network() ? tr("允许联网下载") : tr("仅本地和缓存")} primary={r.imports.network()} disabled={r.imports.busy()} press={() => r.imports.change(true,!r.imports.network())} /> : null}
          </View>
          {r.imports.temporary()?<Text style={small()}>{t("此文件只有临时读取权限。保存完整副本后，重启仍可查看原页。","Temporary access only. Save a full copy to view original pages after restart.")}</Text>:
          <Text style={{...small(),numberOfLines:2}}>{r.imports.copy() ? (r.draft()?.pdf ? tr("保存完整 PDF，插图和原页从副本读取。仅选部分页也会保存整个文件。") : tr("保存时选择笔记所在目录。网络来源需单独授权。")) : tr("按需读取，移走原件后可能无法显示图片。")}{(r.imports.info().hosts ?? []).join(", ")}</Text>}
          {r.imports.error() ? <Text style={{...small(),color:palette().warning}}>{r.imports.error()}</Text> : null}
        </View>
      ) : null}
      {r.reviewError() ? <Text style={{ ...small(), color: palette().danger }}>{r.reviewError()}</Text> : null}
      {r.draft()?.revision && r.review() ? (
        r.pendingOpen() ? (
          <View testID="pending-list" style={{ flex: 1, gap: 10 }}>
            <View style={{ ...row, flexWrap:"wrap",justifyContent: "space-between" }}>
              <View testID="pending-back" role="button"
                onPress={() => r.inspected() ? r.inspected.set(null) : r.pendingOpen.set(false)}
                style={{ cursor: "pointer", paddingVertical: 6 }}>
                <Text style={{ fontSize: 14, color: palette().accent }}>
                  {r.inspected() ? tr("← 返回待归档列表") : tr("← 返回差异列表")}
                </Text>
              </View>
              <Text style={small()}>{tr("待归档 ") + r.archiveTotal() + tr(" 张")}</Text>
              {!r.inspected() && r.review()!.pendingArchives.length ? (
                <Button id="pending-all" label={r.archiveTotal() ? tr("取消全选") : tr("全选归档")} press={() => r.togglePending()} />
              ) : null}
            </View>
            {!r.inspected() && r.review()!.pendingArchives.length ? (
              <Text style={small()}>{tr("勾选的旧卡将归档，未选的保留在笔记末尾。确认更新后生效。")}</Text>
            ) : null}
            {r.inspected() ? (
              <Scroll testID="pending-body" style={{ flex: 1 }}>
                <View style={{ gap: 9 }}>
                  <Text style={{ fontWeight: "700", color: palette().ink }}>{r.inspected()!.title}</Text>
                  {r.inspected()!.trail ? <Text style={small()}>{r.inspected()!.trail}</Text> : null}
                  <StateTags card={r.inspected()!} />
                  <Text style={{ userSelect: "text", fontSize: 14, lineHeight: 22, color: palette().ink }}>
                    {r.inspected()!.body}
                  </Text>
                </View>
              </Scroll>
            ) : r.review()!.pendingArchives.length ? (
              <List each={r.review()!.pendingArchives} estimatedItemSize={68} style={{ flex: 1 }}>
                {(card) => (
                  <View style={{ ...row, height: 68 }}>
                  <SelectBox id={"pending-check-" + card().id} title={card().title}
                    checked={!r.retained().has(card().id)} press={() => r.togglePending(card().id)} />
                  <View testID={"pending-" + card().id} role="button" onPress={() => r.inspect(card())}
                    hoverStyle={{ backgroundColor: palette().control }}
                    style={{ ...row, flex: 1, gap: 10, height: 68, cursor: "pointer", paddingHorizontal: 6 }}>
                    <Tag label={r.retained().has(card().id) ? tr("保留旧卡") : card().tentative ? tr("暂定归档") : tr("将归档")} color={palette().archive} background={palette().archiveBg} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: palette().ink, fontSize: 14, numberOfLines: 1 }}>{card().title}</Text>
                      <Text style={{ ...small(), color:r.updateRisk(card().id)?palette().warning:palette().muted,numberOfLines: 1 }}>{r.updateRisk(card().id)||card().trail||tr("正文")}</Text>
                    </View>
                    <Text style={small()}>{tr("查看 ›")}</Text>
                  </View>
                  </View>
                )}
              </List>
            ) : <Text style={small()}>{tr("没有即将归档的章节")}</Text>}
          </View>
        ) : r.expandedReview() !== null && r.reviewDetail() ? (
          <View testID="review-detail" style={{ flex: 1, gap: compact() ? 6 : 10, overflow: "hidden" }}>
            <View style={{ ...row, flexWrap:"wrap",justifyContent: "space-between" }}>
              <View
                testID="review-back"
                role="button"
                accessibilityLabel={tr("返回差异列表")}
                onPress={r.closeReviewDetail}
                hoverStyle={{ backgroundColor: palette().control }}
                style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, cursor: "pointer" }}
              >
                <Text style={{ color: palette().accent, fontSize: compact() ? 13 : 14, fontWeight: "600" }}>
                  {tr("← 返回差异列表")}</Text>
              </View>
              <Text style={small()}>
                {String((r.expandedReview() ?? 0) + 1).padStart(2, "0") + " / " + String(r.review()?.items.length ?? 0).padStart(2, "0")}
              </Text>
            </View>
            <Scroll testID="review-scroll" style={{ flex: 1 }}>
              <View style={{ gap: compact() ? 8 : 12, paddingRight: 8 }}>
                <View style={{ ...row, gap: 8 }}>
                  {reviewItem() ? (
                    <Tag
                      label={changeLabel(reviewItem()!)}
                      color={changeColors()[reviewItem()!.change].color}
                      background={changeColors()[reviewItem()!.change].background}
                    />
                  ) : null}
                  {reviewItem()?.moved ? (
                    <Tag label={tr("顺序已调整")} color={palette().success} background={palette().successBg} />
                  ) : null}
                </View>
                {changes()?<View testID="change-lines" style={{gap:4,paddingVertical:8}}>
                  <Text style={{...small(),fontWeight:"600"}}>{(changes()!.coarse?t("变更范围","Changed range"):t("正文变化","Changed lines"))+"   −"+changes()!.removed+"   +"+changes()!.added}</Text>
                  {changes()!.missing!==0?<Text testID="check-quotes" style={{color:palette().warning,fontSize:14}}>
                    {changes()!.missing===null?t("未能核对摘录，请对照下方原章节","Unable to check highlights. Compare below."):
                      t("有 "+changes()!.missing+" 处摘录或遮挡未在新正文找到，请核对","Check "+changes()!.missing+" unmatched quotes or masks")}
                  </Text>:null}
                  {changes()!.preview.map(v=><View style={{...row,backgroundColor:v.added?palette().successBg:palette().dangerBg,padding:6,gap:8}}>
                    <Text style={{...small(),color:v.added?palette().success:palette().danger,fontVariant:"tabular-nums"}}>{(v.added?"+ ":"− ")+v.line}</Text>
                    <Text style={{flex:1,fontSize:14,color:palette().ink,numberOfLines:2}}>{v.text||t("空行","Blank line")}</Text>
                  </View>)}
                  {changes()!.added+changes()!.removed>changes()!.preview.length?<Text style={small()}>{t("仅列出部分变化，下方可对照全文","Partial preview. Compare the full text below.")}</Text>:null}
                </View>:null}
                <View style={{flexDirection:compare()?"row":"column",alignItems:"stretch",gap:compare()?22:12}}>
                <View testID="review-new" style={{flex:compare()?1:undefined,gap:6}}>
                <Text style={{ fontSize: compact() ? 12 : 13, color: palette().muted }}>
                  {compare()?t("更新后 · ","New · "):""}{r.reviewDetail()?.new.trail || tr("正文")}
                </Text>
                <Text style={{ fontSize: compact() ? 16 : 19, lineHeight: compact() ? 23 : 28, fontWeight: "700", color: palette().ink }}>
                  {r.reviewDetail()?.new.title}
                </Text>
                <Text
                  style={{
                    userSelect: "text",
                    fontSize: compact() ? 13 : 14,
                    lineHeight: compact() ? 21 : 24,
                    color: palette().body,
                  }}
                >
                  {r.reviewDetail()?.new.body}
                </Text>
                </View>
                {r.reviewDetail()?.old && reviewItem()?.group === null ? (
                  <View
                    testID="review-old"
                    style={{
                      gap: 6,
                      flex:compare()?1:undefined,
                      paddingLeft:compare()?20:0,
                      borderLeftWidth:compare()?1:0,
                      paddingTop:compare()?0:compact()?8:12,
                      borderTopWidth:compare()?0:1,
                      borderColor: palette().line,
                    }}
                  >
                    <Text style={{ fontSize: compact() ? 13 : 14, fontWeight: "700", color: palette().warning }}>
                      {tr("原章节 ·")}{r.reviewDetail()?.old?.title}
                    </Text>
                    {r.reviewDetail()?.old?.trail ? (
                      <Text style={small()}>{r.reviewDetail()?.old?.trail}</Text>
                    ) : null}
                    <StateTags card={r.reviewDetail()!.old!} />
                    <Text
                      style={{
                        userSelect: "text",
                        fontSize: compact() ? 13 : 14,
                        lineHeight: compact() ? 21 : 24,
                        color: palette().muted,
                      }}
                    >
                      {r.reviewDetail()?.old?.body}
                    </Text>
                  </View>
                ) : null}
                </View>
                {reviewItem()?.group === null && !r.reviewDetail()?.old ? (
                  <Text style={small()}>{tr("这是一个新增章节，没有可继承的旧卡。")}</Text>
                ) : null}
                {reviewItem() && reviewGroup() ? (
                  <View
                    testID="conflict-panel"
                    style={{
                      gap: compact() ? 8 : 11,
                      paddingTop: compact() ? 8 : 12,
                      borderTopWidth: 1,
                      borderColor: palette().line,
                    }}
                  >
                    <Text style={{ fontSize: compact() ? 14 : 15, fontWeight: "700", color: palette().danger }}>
                      {tr("需要人工确认匹配")}</Text>
                    <Text style={{ fontSize: compact() ? 12 : 13, lineHeight: 20, color: palette().danger }}>
                      {nativeMessage(reviewGroup()?.reason ?? "")}
                    </Text>
                    <View
                      testID="choose-new"
                      role="button"
                      accessibilityLabel={tr("作为新卡片导入")}
                      onPress={() => r.decide(reviewItem()!.index, null)}
                      style={{
                        ...box,
                        alignSelf: "flex-start",
                        height: compact() ? 34 : 36,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: reviewItem()?.resolved && reviewItem()?.inheritId === null ? palette().accent : palette().line,
                        backgroundColor:
                          reviewItem()?.resolved && reviewItem()?.inheritId === null ? palette().successBg : palette().surface,
                      }}
                    >
                      <Text style={{ fontSize: compact() ? 13 : 14, color: palette().accent, fontWeight: "600" }}>
                        {reviewItem()?.resolved && reviewItem()?.inheritId === null
                          ? tr("已选择作为新卡片")
                          : tr("作为新卡片导入")}
                      </Text>
                    </View>
                    <Text style={{ ...small(), fontWeight: "600" }}>{tr("或选择继承一张旧卡的学习状态：")}</Text>
                    {(reviewGroup()?.candidates.length ?? 0) > pageSize ? (
                      <View style={{ gap: 8 }}>
                        <Input testID="candidate-query" placeholder={tr("按标题、路径或卡片编号筛选")}
                          value={r.candidateQuery()} onChange={(e) => {
                            r.candidateQuery.set(e.value);
                            setPage(0);
                          }}
                          style={{ height: 36, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: palette().line, color: palette().ink }}
                        />
                        <View style={{ ...row, flexWrap:"wrap",justifyContent: "space-between" }}>
                          <View role="button" testID="candidate-prev" onPress={() => setPage(r.candidatePage() - 1)}
                            style={{ ...box, height: 32, width: 64 }}>
                            <Text style={{ color: r.candidatePage() ? palette().accent : palette().muted }}>{tr("上一页")}</Text>
                          </View>
                          <Text style={small()}>
                            {filtered().length ? filtered().length + tr(" 张 · ") + (r.candidatePage() + 1) + " / " + pageCount() : tr("没有匹配的旧卡")}
                          </Text>
                          <View role="button" testID="candidate-next" onPress={() => setPage(r.candidatePage() + 1)}
                            style={{ ...box, height: 32, width: 64 }}>
                            <Text style={{ color: r.candidatePage() + 1 < pageCount() ? palette().accent : palette().muted }}>{tr("下一页")}</Text>
                          </View>
                        </View>
                      </View>
                    ) : null}
                    {pageRows().map((card) => {
                      const owner = owners().get(card.id);
                      const used = owner !== undefined && owner !== reviewItem()!.index;
                      const selected = reviewItem()?.inheritId === card.id;
                      return (
                        <View
                          style={{
                            gap: 6,
                            padding: compact() ? 9 : 11,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: selected ? palette().progress : palette().line,
                            backgroundColor: selected ? palette().side : palette().side,
                          }}
                        >
                          <View style={{ ...row, flexWrap:"wrap",justifyContent: "space-between", gap: 8 }}>
                            <Text style={{ flex: 1, fontSize: compact() ? 13 : 14, fontWeight: "700", color: palette().ink, numberOfLines: 2 }}>
                              {"#" + card.id + "  " + card.title}
                            </Text>
                            {selected ? <Tag label={tr("当前选择")} color={palette().success} background={palette().successBg} /> : null}
                          </View>
                          {card.trail ? <Text style={small()}>{card.trail}</Text> : null}
                          <StateTags card={card} />
                          <View testID={"inspect-" + card.id} role="button" onPress={() => r.inspect(card)}
                            style={{ alignSelf: "flex-start", paddingVertical: 6, cursor: "pointer" }}>
                            <Text style={{ fontSize: 13, color: palette().accent }}>
                              {r.inspected()?.id === card.id ? tr("收起原文") : tr("查看原文")}
                            </Text>
                          </View>
                          {r.inspected()?.id === card.id ? (
                            <Text style={{ userSelect: "text", fontSize: 14, lineHeight: 22, color: palette().body }}>
                              {r.inspected()?.body}
                            </Text>
                          ) : null}
                          <View
                            testID={"inherit-" + card.id}
                            role="button"
                            accessibilityLabel={tr("继承此旧卡")}
                            onPress={() => {
                              if (!used) r.decide(reviewItem()!.index, card.id);
                            }}
                            style={{
                              ...box,
                              alignSelf: "flex-start",
                              height: compact() ? 32 : 34,
                              paddingHorizontal: 11,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: used ? palette().border : palette().strongBorder,
                              backgroundColor: used ? palette().control : selected ? palette().successBg : palette().surface,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: compact() ? 12 : 13,
                                fontWeight: "600",
                                color: used ? palette().muted : palette().accent,
                              }}
                            >
                              {used
                                ? tr("已由第 {0} 项继承", owner! + 1)
                                : selected
                                  ? tr("保留此继承选择")
                                  : tr("继承此旧卡的状态")}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            </Scroll>
          </View>
        ) : (
          <View style={{ flex: 1, gap: compact() ? 6 : 10, overflow: "hidden" }}>
            <View style={{ ...row, flexWrap: "wrap", gap: compact() ? 5 : 7 }}>
              <Tag label={tr("新增 ") + r.review()!.counts.added} color={changeColors().added.color} background={changeColors().added.background} />
              <Tag label={tr("内容修改 ") + r.review()!.counts.modified} color={changeColors().modified.color} background={changeColors().modified.background} />
              <Text style={{...small(),fontVariant:"tabular-nums"}}>{tr("保持不变 ") + r.review()!.counts.unchanged}</Text>
              <View testID="pending-open" role="button" accessibilityLabel={tr("查看即将归档的章节")}
                onPress={() => r.pendingOpen.set(true)} style={{ ...row, gap: 3, cursor: "pointer" }}>
                <Tag label={tr("即将归档 ") + r.archiveTotal()} color={palette().archive} background={palette().archiveBg} />
                <Text style={{ ...small(), color: palette().archive }}>{tr("查看 ›")}</Text>
              </View>
              {r.review()!.counts.restored ? (
                <Tag label={tr("恢复归档 ") + r.review()!.counts.restored} color={changeColors().restored.color} background={changeColors().restored.background} />
              ) : null}
              {r.review()!.counts.conflicts ? (
                <Tag label={tr("待确认 ") + r.review()!.counts.conflicts} color={changeColors().conflict.color} background={changeColors().conflict.background} />
              ) : null}
            </View>
            {r.review()!.counts.conflicts ? (
              <View style={{ ...row, flexWrap: "wrap", gap: 6 }}>
                <Button id="conflicts-only" label={r.conflictsOnly() ? tr("显示全部") : tr("只看待确认")}
                  press={() => r.conflictsOnly.set(!r.conflictsOnly())} />
                <Button id="conflicts-all" label={r.conflicts.all() ? tr("取消全选") : tr("全选待确认")} press={r.conflicts.toggleAll} />
                <Button id="conflicts-new" label={tr("作为新卡 ({0})", r.conflicts.checked().size)}
                  disabled={!r.conflicts.checked().size} primary press={r.batchNew} />
              </View>
            ) : null}
            {r.conflicts.checked().size ? (
              <Text style={{ ...small(), color: palette().warning }}>{tr("新卡不继承学习记录。未匹配旧卡默认归档，可在归档预览中调整。")}</Text>
            ) : !r.review()!.counts.conflicts ? (
              <Text style={small()}>{r.folderItem() !== null ? tr("保存选择后返回文件夹，确认同步时才写入") : r.changesOnly()&&!list().length?t("没有章节内容变化","No section changes"):t("点章节对比原文","Select a section to compare")}</Text>
            ) : null}
            <List each={list()} style={{ flex: 1 }} estimatedItemSize={compact() ? 48 : 58}>
              {(item) => (
                <View style={{ ...row, height: compact() ? 48 : 58, gap: 3 }}>
                {!item().resolved ? <SelectBox id={"conflict-check-" + item().index} title={item().title}
                  checked={r.conflicts.checked().has(item().index)} press={() => r.conflicts.toggle(item().index)} /> : null}
                <View
                  testID={"review-item-" + item().index}
                  role="button"
                  accessibilityLabel={tr("查看差异：") + item().title}
                  onPress={() => r.openReviewDetail(item().index)}
                  hoverStyle={{ backgroundColor: palette().control }}
                  style={{
                    ...row, flex: 1,
                    height: compact() ? 48 : 58,
                    gap: compact() ? 6 : 9,
                    paddingHorizontal: 6,
                    borderRadius: 8,
                    cursor: "pointer",
                  }}
                >
                  <Text style={{ ...small(), width: compact() ? 20 : 24 }}>
                    {String(item().index + 1).padStart(2, "0")}
                  </Text>
                  <Tag
                    label={changeLabel(item())}
                    color={changeColors()[item().change].color}
                    background={changeColors()[item().change].background}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: compact() ? 13 : 14, color: palette().ink, numberOfLines: 1 }}>
                      {item().title}
                    </Text>
                    {risk(item()) || item().moved || item().trail ? (
                      <Text style={{ ...small(), color:risk(item())?palette().warning:palette().muted,fontSize:compact()?11:12,numberOfLines:1 }}>
                        {[risk(item()),item().moved?tr("顺序已调整"):item().trail].filter(Boolean).join(" · ")}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={small()}>{tr("查看 ›")}</Text>
                </View>
                </View>
              )}
            </List>
          </View>
        )
      ) : r.draft()?.pdf ? <PdfCards r={r} /> : r.reviewDetail() ? (
        <View style={{flex:1,gap:10}}>
          <View style={row}>
            <Button id="draft-back" label={tr("返回章节")} press={r.closeReviewDetail}/>
            <Text style={{flex:1,fontWeight:"600",color:palette().ink,numberOfLines:1}}>{r.reviewDetail()?.new.title}</Text>
          </View>
          <Scroll testID="draft-preview" style={{flex:1}}>
            {/\.txt$/i.test(r.draft()?.name??"")?
              <Text style={{...r.appearance.type(compact()),color:palette().ink}}>{r.reviewDetail()?.new.body}</Text>:
              <NoteText openWeb={r.openWeb} selectable markdown={r.reviewDetail()?.new.body??""}
                styles={{root:{...r.appearance.type(compact()),color:palette().ink},
                  codeBlock:{backgroundColor:palette().control,borderRadius:8},
                  codeBlockCode:{...r.appearance.type(compact(),true),color:palette().ink}}}/>}
          </Scroll>
        </View>
      ) : (
        <List each={r.draft()?.titles ?? []} style={{ flex: 1 }} estimatedItemSize={r.phone?52:42}>
          {(item, i) => (
            <View style={{...row,gap:6,height:r.phone?52:42}}>
            {r.folderItem()===null?<Button id={"omit-"+i()} label={r.omitted().has(i())?t("恢复","Undo"):t("跳过","Skip")} selected={r.omitted().has(i())} press={()=>r.omit(i())}/>:null}
            <View testID={"draft-item-"+i()} role="button" onPress={()=>r.openReviewDetail(i())}
              accessibilityLabel={tr("预览")+" "+item()} hoverStyle={{backgroundColor:palette().control}}
              style={{...row, flex:1,height:r.phone?50:40,opacity:r.omitted().has(i())?0.55:1,cursor:"pointer",borderRadius:6,paddingHorizontal:6}}>
              <Text style={{ flex:1, color: palette().ink, fontSize: compact() ? 13 : 15, numberOfLines: 1 }}>
                {i() + 1 + ".  " + item()}
              </Text>
              <Text style={small()}>{chapterHint(r.review()?.items[i()])||tr("预览 ›")}</Text>
            </View>
            </View>
          )}
        </List>
      )}
      <View style={{ ...row,flexWrap:"wrap", gap: 8, justifyContent: "flex-end",borderTopWidth:1,borderColor:palette().line,paddingTop:compact()?6:10 }}>
        {r.undoChoices() ? <Button id="undo-batch" label={tr("撤销批量选择")} press={r.undoBatch} /> : null}
        <View style={{ flex: 1 }} />
        <Button id="review-cancel" label={tr("取消")} press={dismiss} />
        <Button id="save" primary disabled={!!r.review()?.counts.conflicts||r.omitted().size===r.draft()?.titles.length}
          label={r.review()?.counts.conflicts ? tr("请先处理冲突") : r.folderItem() !== null ? tr("保存选择") : r.draft()?.revision ? tr("确认更新") : tr("确认导入")}
          press={r.save} />
      </View>
      </View>}
    </View>
  );
}
