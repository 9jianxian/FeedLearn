import { PdfCards, PdfSummary } from "./PdfPreview";
import { computed, Text, View, List, Scroll } from "nsh";
import { Input } from "nsh/base";
import { Button, Tag, StateTags, inlineRow as row, small, box, accent, ink, muted, line } from "../../Ui";
import type { createReader, ReviewItem } from "../../reader";

const changeLabels: Record<string, string> = {
  added: "新增",
  modified: "内容修改",
  unchanged: "保持不变",
  restored: "恢复归档",
  conflict: "需要确认",
};
const changeColors: Record<string, { color: string; background: string }> = {
  added: { color: "#17734d", background: "#e8f7ef" },
  modified: { color: "#99551f", background: "#fff1e3" },
  unchanged: { color: "#64716c", background: "#eef3f0" },
  restored: { color: "#186755", background: "#e6f1eb" },
  conflict: { color: "#a12820", background: "#feeae8" },
};

export function ImportPreview(p: { r: ReturnType<typeof createReader>; compact: () => boolean; dismiss: () => void }) {
  const { r, compact, dismiss } = p;
  const changeLabel = (item: ReviewItem) => {
    const base = changeLabels[item.change];
    if (item.group !== null && item.resolved) {
      return base + (item.inheritId !== null ? " · 已继承旧卡" : " · 作为新卡");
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
      <View style={{ ...row, gap: 10 }}>
        <Text style={{ flex: 1, fontSize: compact() ? 13 : 15, color: accent, numberOfLines: 1 }}>
          {r.draft()?.name + "  ·  " + r.draft()?.titles.length + " 张卡片"}
        </Text>
        {r.draft()?.pdf && !r.reviewDetail() ? (
          <Button id="pdf-options" label="章节与切分" press={r.editPdf} />
        ) : null}
      </View>
      {r.draft()?.pdf && !r.reviewDetail() ? <PdfSummary info={r.draft()!.pdf!} /> : null}
      {r.draft()?.revision && r.review() ? (
        r.pendingOpen() ? (
          <View testID="pending-list" style={{ flex: 1, gap: 10 }}>
            <View style={{ ...row, justifyContent: "space-between" }}>
              <View testID="pending-back" role="button"
                onPress={() => r.inspected() ? r.inspected.set(null) : r.pendingOpen.set(false)}
                style={{ cursor: "pointer", paddingVertical: 6 }}>
                <Text style={{ fontSize: 14, color: accent }}>
                  {r.inspected() ? "← 返回待归档列表" : "← 返回差异列表"}
                </Text>
              </View>
              <Text style={small}>{"待归档 " + r.review()!.pendingArchives.length + " 张"}</Text>
            </View>
            {r.inspected() ? (
              <Scroll testID="pending-body" style={{ flex: 1 }}>
                <View style={{ gap: 9 }}>
                  <Text style={{ fontWeight: "700", color: ink }}>{r.inspected()!.title}</Text>
                  {r.inspected()!.trail ? <Text style={small}>{r.inspected()!.trail}</Text> : null}
                  <StateTags card={r.inspected()!} />
                  <Text style={{ userSelect: "text", fontSize: 14, lineHeight: 22, color: ink }}>
                    {r.inspected()!.body}
                  </Text>
                </View>
              </Scroll>
            ) : r.review()!.pendingArchives.length ? (
              <List each={r.review()!.pendingArchives} estimatedItemSize={68} style={{ flex: 1 }}>
                {(card) => (
                  <View testID={"pending-" + card().id} role="button" onPress={() => r.inspect(card())}
                    hoverStyle={{ backgroundColor: "#eef3f0" }}
                    style={{ ...row, gap: 10, height: 68, cursor: "pointer", paddingHorizontal: 6 }}>
                    <Tag label={card().tentative ? "暂定归档" : "将归档"} color="#8a3f58" background="#fdecf1" />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: ink, fontSize: 14, numberOfLines: 1 }}>{card().title}</Text>
                      <Text style={{ ...small, numberOfLines: 1 }}>{card().trail || "正文"}</Text>
                    </View>
                    <Text style={small}>查看 ›</Text>
                  </View>
                )}
              </List>
            ) : <Text style={small}>没有即将归档的章节</Text>}
          </View>
        ) : r.expandedReview() !== null && r.reviewDetail() ? (
          <View testID="review-detail" style={{ flex: 1, gap: compact() ? 6 : 10, overflow: "hidden" }}>
            <View style={{ ...row, justifyContent: "space-between" }}>
              <View
                testID="review-back"
                role="button"
                accessibilityLabel="返回差异列表"
                onPress={r.closeReviewDetail}
                hoverStyle={{ backgroundColor: "#eef3f0" }}
                style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, cursor: "pointer" }}
              >
                <Text style={{ color: accent, fontSize: compact() ? 13 : 14, fontWeight: "600" }}>
                  ← 返回差异列表
                </Text>
              </View>
              <Text style={small}>
                {String((r.expandedReview() ?? 0) + 1).padStart(2, "0") + " / " + String(r.review()?.items.length ?? 0).padStart(2, "0")}
              </Text>
            </View>
            <Scroll testID="review-scroll" style={{ flex: 1 }}>
              <View style={{ gap: compact() ? 8 : 12, paddingRight: 8 }}>
                <View style={{ ...row, gap: 8 }}>
                  {reviewItem() ? (
                    <Tag
                      label={changeLabel(reviewItem()!)}
                      color={changeColors[reviewItem()!.change].color}
                      background={changeColors[reviewItem()!.change].background}
                    />
                  ) : null}
                  {reviewItem()?.moved ? (
                    <Tag label="顺序已调整" color="#186755" background="#e6f1eb" />
                  ) : null}
                </View>
                <Text style={{ fontSize: compact() ? 12 : 13, color: muted }}>
                  {r.reviewDetail()?.new.trail || "正文"}
                </Text>
                <Text style={{ fontSize: compact() ? 16 : 19, lineHeight: compact() ? 23 : 28, fontWeight: "700", color: ink }}>
                  {r.reviewDetail()?.new.title}
                </Text>
                <Text
                  style={{
                    userSelect: "text",
                    fontSize: compact() ? 13 : 14,
                    lineHeight: compact() ? 21 : 24,
                    color: "#36433f",
                  }}
                >
                  {r.reviewDetail()?.new.body}
                </Text>
                {r.reviewDetail()?.old && reviewItem()?.group === null ? (
                  <View
                    testID="review-old"
                    style={{
                      gap: 6,
                      paddingTop: compact() ? 8 : 12,
                      borderTopWidth: 1,
                      borderColor: line,
                    }}
                  >
                    <Text style={{ fontSize: compact() ? 13 : 14, fontWeight: "700", color: "#99622a" }}>
                      原章节 · {r.reviewDetail()?.old?.title}
                    </Text>
                    {r.reviewDetail()?.old?.trail ? (
                      <Text style={small}>{r.reviewDetail()?.old?.trail}</Text>
                    ) : null}
                    <StateTags card={r.reviewDetail()!.old!} />
                    <Text
                      style={{
                        userSelect: "text",
                        fontSize: compact() ? 13 : 14,
                        lineHeight: compact() ? 21 : 24,
                        color: "#64716c",
                      }}
                    >
                      {r.reviewDetail()?.old?.body}
                    </Text>
                  </View>
                ) : null}
                {reviewItem()?.group === null && !r.reviewDetail()?.old ? (
                  <Text style={small}>这是一个新增章节，没有可继承的旧卡。</Text>
                ) : null}
                {reviewItem() && reviewGroup() ? (
                  <View
                    testID="conflict-panel"
                    style={{
                      gap: compact() ? 8 : 11,
                      paddingTop: compact() ? 8 : 12,
                      borderTopWidth: 1,
                      borderColor: line,
                    }}
                  >
                    <Text style={{ fontSize: compact() ? 14 : 15, fontWeight: "700", color: "#a12820" }}>
                      需要人工确认匹配
                    </Text>
                    <Text style={{ fontSize: compact() ? 12 : 13, lineHeight: 20, color: "#86453b" }}>
                      {reviewGroup()?.reason}
                    </Text>
                    <View
                      testID="choose-new"
                      role="button"
                      accessibilityLabel="作为新卡片导入"
                      onPress={() => r.decide(reviewItem()!.index, null)}
                      style={{
                        ...box,
                        alignSelf: "flex-start",
                        height: compact() ? 34 : 36,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: reviewItem()?.resolved && reviewItem()?.inheritId === null ? accent : line,
                        backgroundColor:
                          reviewItem()?.resolved && reviewItem()?.inheritId === null ? "#e6f1eb" : "#ffffff",
                      }}
                    >
                      <Text style={{ fontSize: compact() ? 13 : 14, color: accent, fontWeight: "600" }}>
                        {reviewItem()?.resolved && reviewItem()?.inheritId === null
                          ? "已选择作为新卡片"
                          : "作为新卡片导入"}
                      </Text>
                    </View>
                    <Text style={{ ...small, fontWeight: "600" }}>或选择继承一张旧卡的学习状态：</Text>
                    {(reviewGroup()?.candidates.length ?? 0) > pageSize ? (
                      <View style={{ gap: 8 }}>
                        <Input testID="candidate-query" placeholder="按标题、路径或卡片编号筛选"
                          value={r.candidateQuery()} onChange={(e) => {
                            r.candidateQuery.set(e.value);
                            setPage(0);
                          }}
                          style={{ height: 36, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: line, color: ink }}
                        />
                        <View style={{ ...row, justifyContent: "space-between" }}>
                          <View role="button" testID="candidate-prev" onPress={() => setPage(r.candidatePage() - 1)}
                            style={{ ...box, height: 32, width: 64 }}>
                            <Text style={{ color: r.candidatePage() ? accent : muted }}>上一页</Text>
                          </View>
                          <Text style={small}>
                            {filtered().length ? filtered().length + " 张 · " + (r.candidatePage() + 1) + " / " + pageCount() : "没有匹配的旧卡"}
                          </Text>
                          <View role="button" testID="candidate-next" onPress={() => setPage(r.candidatePage() + 1)}
                            style={{ ...box, height: 32, width: 64 }}>
                            <Text style={{ color: r.candidatePage() + 1 < pageCount() ? accent : muted }}>下一页</Text>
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
                            borderColor: selected ? "#448c76" : line,
                            backgroundColor: selected ? "#f5f7f5" : "#f5f7f5",
                          }}
                        >
                          <View style={{ ...row, justifyContent: "space-between", gap: 8 }}>
                            <Text style={{ flex: 1, fontSize: compact() ? 13 : 14, fontWeight: "700", color: ink, numberOfLines: 2 }}>
                              {"#" + card.id + "  " + card.title}
                            </Text>
                            {selected ? <Tag label="当前选择" color="#186755" background="#e6f1eb" /> : null}
                          </View>
                          {card.trail ? <Text style={small}>{card.trail}</Text> : null}
                          <StateTags card={card} />
                          <View testID={"inspect-" + card.id} role="button" onPress={() => r.inspect(card)}
                            style={{ alignSelf: "flex-start", paddingVertical: 6, cursor: "pointer" }}>
                            <Text style={{ fontSize: 13, color: accent }}>
                              {r.inspected()?.id === card.id ? "收起原文" : "查看原文"}
                            </Text>
                          </View>
                          {r.inspected()?.id === card.id ? (
                            <Text style={{ userSelect: "text", fontSize: 14, lineHeight: 22, color: "#36433f" }}>
                              {r.inspected()?.body}
                            </Text>
                          ) : null}
                          <View
                            testID={"inherit-" + card.id}
                            role="button"
                            accessibilityLabel="继承此旧卡"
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
                              borderColor: used ? "#dbe2de" : "#a1c8b8",
                              backgroundColor: used ? "#eef3f0" : selected ? "#e6f1eb" : "#ffffff",
                            }}
                          >
                            <Text
                              style={{
                                fontSize: compact() ? 12 : 13,
                                fontWeight: "600",
                                color: used ? muted : accent,
                              }}
                            >
                              {used
                                ? `已由第 ${owner! + 1} 项继承`
                                : selected
                                  ? "保留此继承选择"
                                  : "继承此旧卡的状态"}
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
              <Tag label={"新增 " + r.review()!.counts.added} color={changeColors.added.color} background={changeColors.added.background} />
              <Tag label={"内容修改 " + r.review()!.counts.modified} color={changeColors.modified.color} background={changeColors.modified.background} />
              <Tag label={"保持不变 " + r.review()!.counts.unchanged} color={changeColors.unchanged.color} background={changeColors.unchanged.background} />
              <View testID="pending-open" role="button" accessibilityLabel="查看即将归档的章节"
                onPress={() => r.pendingOpen.set(true)} style={{ ...row, gap: 3, cursor: "pointer" }}>
                <Tag label={"即将归档 " + r.review()!.counts.toArchive} color="#8a3f58" background="#fdecf1" />
                <Text style={{ ...small, color: "#8a3f58" }}>查看 ›</Text>
              </View>
              {r.review()!.counts.restored ? (
                <Tag label={"恢复归档 " + r.review()!.counts.restored} color={changeColors.restored.color} background={changeColors.restored.background} />
              ) : null}
              {r.review()!.counts.conflicts ? (
                <Tag label={"待确认 " + r.review()!.counts.conflicts} color={changeColors.conflict.color} background={changeColors.conflict.background} />
              ) : null}
            </View>
            <Text style={{ fontSize: compact() ? 12 : 13, color: muted }}>
              {r.folderItem() !== null ? "保存选择后返回文件夹，确认同步时才写入" : "原文件不变。确认后将更新匹配的卡片，点开章节可对比原文"}{r.review()!.counts.conflicts ? "，先处理需要确认的匹配。" : "。"}
            </Text>
            <List each={r.review()?.items ?? []} style={{ flex: 1 }} estimatedItemSize={compact() ? 48 : 58}>
              {(item) => (
                <View
                  testID={"review-item-" + item().index}
                  role="button"
                  accessibilityLabel={"查看差异：" + item().title}
                  onPress={() => r.openReviewDetail(item().index)}
                  hoverStyle={{ backgroundColor: "#eef3f0" }}
                  style={{
                    ...row,
                    height: compact() ? 48 : 58,
                    gap: compact() ? 6 : 9,
                    paddingHorizontal: 6,
                    borderRadius: 8,
                    cursor: "pointer",
                  }}
                >
                  <Text style={{ ...small, width: compact() ? 20 : 24 }}>
                    {String(item().index + 1).padStart(2, "0")}
                  </Text>
                  <Tag
                    label={changeLabel(item())}
                    color={changeColors[item().change].color}
                    background={changeColors[item().change].background}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: compact() ? 13 : 14, color: ink, numberOfLines: 1 }}>
                      {item().title}
                    </Text>
                    {item().moved || item().trail ? (
                      <Text style={{ ...small, fontSize: compact() ? 11 : 12, numberOfLines: 1 }}>
                        {item().moved ? "顺序已调整" : item().trail}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={small}>查看 ›</Text>
                </View>
              )}
            </List>
          </View>
        )
      ) : r.draft()?.pdf ? <PdfCards r={r} /> : (
        <List each={r.draft()?.titles ?? []} style={{ flex: 1 }} estimatedItemSize={compact() ? 28 : 36}>
          {(item, i) => (
            <View style={{ height: compact() ? 28 : 36, justifyContent: "center" }}>
              <Text style={{ color: ink, fontSize: compact() ? 13 : 15, numberOfLines: 1 }}>
                {i() + 1 + ".  " + item()}
              </Text>
            </View>
          )}
        </List>
      )}
      <View style={{ ...row, gap: 10, justifyContent: "flex-end" }}>
        <View onPress={dismiss} style={{ ...box, width: compact() ? 66 : 76, height: compact() ? 36 : 40 }}>
          <Text style={{ color: muted, fontSize: compact() ? 13 : 15 }}>取消</Text>
        </View>
        <View
          onPress={() => {
            if (!(r.review()?.counts.conflicts ?? 0)) r.save();
          }}
          testID="save"
          role="button"
          accessibilityLabel={(r.review()?.counts.conflicts ?? 0) > 0 ? "请先处理冲突" : r.folderItem() !== null ? "保存选择" : r.draft()?.revision ? "确认更新" : "确认导入"}
          style={{
            ...box,
            width: compact() ? 94 : 105,
            height: compact() ? 36 : 40,
            backgroundColor: (r.review()?.counts.conflicts ?? 0) > 0 ? "#dbe2de" : accent,
            borderRadius: 10,
          }}
        >
          <Text style={{ color: "#ffffff", fontSize: compact() ? 13 : 15, fontWeight: "600" }}>
            {(r.review()?.counts.conflicts ?? 0) > 0
              ? "请先处理冲突"
              : r.folderItem() !== null ? "保存选择" : r.draft()?.revision
                ? "确认更新"
                : "确认导入"}
          </Text>
        </View>
      </View>
    </View>
  );
}
