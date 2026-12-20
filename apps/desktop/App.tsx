import { FeedPanel, TransferPanel } from "./FeedPanel";
import { FolderPanel } from "./FolderPanel";
import { cleanup, computed, fontScale, Image, keymap, List, mount, Scroll, Text, View, windowSize } from "nsh";
import { Dialog, Input, TextView } from "nsh/base";
import { Application, Tray, Window } from "nsh/desktop";
import process from "process";
import { NotesPanel } from "./NotesPanel";
import { accent, ink, muted, line, Button, hint } from "./Ui";
import { Icon, logo, type Glyph } from "./Art";
import { createReader, type Mode, type ReviewItem } from "./reader";

const row = { flexDirection: "row", alignItems: "center" } as const;
const box = { alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
const small = { fontSize: 13, color: muted } as const;
const nav: { mode: Mode; icon: Glyph; label: string }[] = [
  { mode: "feed", icon: "stream", label: "全部卡片" },
  { mode: "smart", icon: "review", label: "智能回顾" },
  { mode: "later", icon: "clock", label: "稍后再看" },
  { mode: "favorite", icon: "bookmark", label: "我的收藏" },
  { mode: "history", icon: "history", label: "阅读历史" },
  { mode: "mastered", icon: "check", label: "已掌握" },
  { mode: "dismissed", icon: "hide", label: "已隐藏" },
];

function Action(p: { label: string; icon: Glyph; active: boolean; onPress: () => void; id: string }) {
  return (
    <View
      testID={p.id}
      role="button"
      accessibilityLabel={p.label}
      onPress={p.onPress}
      style={{
        ...row,
        cursor: "pointer",
        gap: 7,
        borderRadius: 7,
        paddingHorizontal: windowSize().width < 780 ? 4 : 12,
        height: 38,
        backgroundColor: p.active ? "#eef3f0" : "#ffffff",
      }}
      hoverStyle={{ backgroundColor: "#eef3f0" }}
    >
      <Icon name={p.icon} color={p.active ? accent : "#64716c"} size={18} />
      <Text style={{ fontSize: 14, color: p.active ? accent : "#36433f", fontWeight: "500" }}>{p.label}</Text>
    </View>
  );
}

function Tag(p: { label: string; color: string; background: string }) {
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: p.background }}>
      <Text style={{ fontSize: 12, fontWeight: "600", color: p.color }}>{p.label}</Text>
    </View>
  );
}

function StateTags(p: {
  card: {
    favorite: boolean;
    mastered: boolean;
    dismissed: boolean;
    lastRead: number | null;
    archived?: boolean;
  };
}) {
  const flags = [
    { on: p.card.favorite, label: p.card.favorite ? "已收藏" : "未收藏" },
    { on: p.card.mastered, label: p.card.mastered ? "已掌握" : "未掌握" },
    { on: p.card.dismissed, label: p.card.dismissed ? "已隐藏" : "未隐藏" },
    { on: p.card.lastRead !== null, label: p.card.lastRead !== null ? "已读" : "未读" },
  ];
  return (
    <View style={{ ...row, flexWrap: "wrap", gap: 5 }}>
      {p.card.archived ? <Tag label="归档旧卡" color="#186755" background="#e6f1eb" /> : null}
      {flags.map((flag) => (
        <Tag
          label={flag.label}
          color={flag.on ? "#186755" : "#64716c"}
          background={flag.on ? "#e6f1eb" : "#eef3f0"}
        />
      ))}
    </View>
  );
}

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

function Reader() {
  const r = createReader();
  if (r.failure) {
    const storage = r.storage;
    return (
      <View testID="storage-error" style={{ flex: 1, backgroundColor: "#fafbf9", alignItems: "center", justifyContent: "center", padding: 32 }}>
        <View style={{ width: 660, height: Math.min(450, windowSize().height - 80), gap: 18 }}>
          <View style={{ ...row, gap: 12 }}>
            <Image src={logo} style={{ width: 32, height: 32 }} />
            <Text style={{ fontSize: 23, fontWeight: "600", color: ink }}>无法打开知识库</Text>
          </View>
          <Scroll style={{ flex: 1 }}>
            <View style={{ gap: 15 }}>
              <Text style={{ ...hint, userSelect: "text", lineHeight: 22 }}>{r.failure}</Text>
              <View style={{ height: 1, backgroundColor: line }} />
              <Text style={{ fontSize: 16, fontWeight: "600", color: ink }}>
                {storage.choice() ? "确认知识库位置" : "选择一个可读写的本地文件夹"}
              </Text>
              <Text style={{ fontSize: 14, lineHeight: 23, color: ink }}>
                {storage.choice()?.existing
                  ? "此位置已有知识库。确认后直接打开它，不合并或覆盖原库。"
                  : "请选择专用文件夹。应用会在其中创建 library 子目录，校验迁移副本后才切换。原库保持不变，无法读取时会停止。"}
              </Text>
              <Text style={hint}>位置会保存到程序旁的 FeedLearn-*.local 文件。升级时请保留它。</Text>
              {storage.choice() ? <Text style={{ ...hint, color: accent, userSelect: "text" }}>{storage.choice()?.path}</Text> : null}
              {storage.error() ? <Text style={{ ...hint, color: "#a83228", userSelect: "text" }}>{storage.error()}</Text> : null}
            </View>
          </Scroll>
          <View style={{ ...row, gap: 10 }}>
            <Button id="choose-storage" label={storage.busy() ? "正在处理…" : storage.choice() ? "重新选择" : "选择数据目录"}
              primary={!storage.choice()} disabled={storage.busy()} press={storage.choose} />
            {storage.choice() ? <Button id="confirm-storage" primary disabled={storage.busy()}
              label={storage.choice()?.existing ? "打开并重启" : "迁移并重启"}
              press={() => { if (storage.confirm()) Application.restart(); }} /> : null}
            <View style={{ flex: 1 }} />
            <Button id="retry-storage" label="重新启动" disabled={storage.busy()} press={() => Application.restart()} />
          </View>
        </View>
      </View>
    );
  }
  cleanup(r.feeds.startSchedule());
  const dismiss = () => {
    if (r.notes.deleting().length) r.notes.deleting.set([]);
    else if (r.folderItem() !== null) r.leaveFile();
    else r.close();
  };
  const compact = computed(
    () => windowSize().width < 780 || windowSize().height < 600 || fontScale() > 1.05,
  );
  const dialogPadding = computed(() => (compact() ? 14 : 36));
  const dialogMax = computed(() =>
    Math.min(760, Math.max(280, windowSize().height - dialogPadding() * 2)),
  );
  const dialogHeight = computed(() =>
    r.overlay() === "notes" ? Math.min(r.notes.deleting().length ? 396 : 634, dialogMax()) : r.overlay() === "transfer" ? Math.min(r.transfer.dav.visible() ? 615 : 490, dialogMax()) : r.overlay() === "feeds" || r.overlay() === "folder" || r.overlay() === "detail" || r.overlay() === "archive" || r.overlay() === "archiveDetail"
      ? dialogMax()
      : r.overlay() === "search"
        ? Math.min(dialogMax(), compact() ? 340 : 470)
        : r.overlay() === "preview"
          ? Math.min(dialogMax(), compact() ? 380 : 620)
          : undefined,
  );
  const heading = computed(() =>
    r.mode() === "file" ? r.source() : (nav.find((n) => n.mode === r.mode())?.label ?? ""),
  );
  const stream = computed(() => ["feed", "notes", "articles", "mixed"].includes(r.mode()));
  const active = (mode: Mode) => mode === "feed" ? stream() : r.mode() === mode;
  const tab = (mode: Mode, label: string, short: string) => (
    <View testID={"feed-" + mode} role="button" accessibilityLabel={label} onPress={() => r.choose(mode)}
      style={{ height: compact() ? 49 : 63, justifyContent: "center", cursor: "pointer",
        borderBottomWidth: 2, borderColor: r.mode() === mode ? accent : "#ffffff" }}>
      <Text style={{ color: r.mode() === mode ? accent : muted, fontWeight: r.mode() === mode ? "600" : "400", fontSize: compact() ? 13 : 15 }}>
        {compact() ? short : label}
      </Text>
    </View>
  );
  const manage = (id: string, label: string, icon: Glyph, open: () => void) => (
    <View role="button" testID={id} accessibilityLabel={label} onPress={open}
      hoverStyle={{ backgroundColor: "#e9eeeb" }}
      style={{ ...row, gap: 10, cursor: "pointer", height: compact() ? 27 : 38, paddingHorizontal: 10, borderRadius: 6 }}>
      <Icon name={icon} size={compact() ? 16 : 18} color={muted} />
      <Text style={{ color: "#394842", fontSize: compact() ? 13 : 14 }}>{label}</Text>
    </View>
  );
  const count = (mode: Mode) =>
    r.cards().filter((c) => {
      if (mode === "feed" || mode === "smart") return !c.dismissed;
      if (mode === "history") return c.lastRead !== null;
      if (mode === "file" || mode === "mixed" || mode === "articles" || mode === "notes") return false;
      return c[mode];
    }).length;
  const search = r.search;
  cleanup(
    keymap.bind(
      {
        down: () => r.move(1),
        space: () => r.move(1),
        up: () => r.move(-1),
        enter: r.openDetail,
        f: () => r.toggle("favorite"),
        m: () => r.toggle("mastered"),
        "mod+k": search,
        "mod+o": () => void r.pick(),
      },
      { when: "notEditing" },
    ),
  );
  let lastWheel = 0;
  const safe = { images: false, html: false, links: false, math: false };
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
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: "#ffffff" }}>
      <View style={{ width: compact() ? 164 : 214, backgroundColor: "#f5f7f5", borderRightWidth: 1,
        borderColor: line, paddingHorizontal: compact() ? 9 : 13 }}>
        <View style={{ ...row, gap: 10, height: compact() ? 49 : 65, paddingLeft: 9 }}>
          <Image src={logo} style={{ width: compact() ? 24 : 28, height: compact() ? 24 : 28 }} />
          <Text style={{ color: ink, fontWeight: "700", fontSize: compact() ? 17 : 19 }}>FeedLearn</Text>
        </View>
        {!compact() ? <Text style={{ ...small, fontSize: 12, marginTop: 13, marginLeft: 11, marginBottom: 8 }}>阅读</Text> : null}
        {nav.map((n) => (
          <View
            testID={"nav-" + n.mode}
            onPress={() => { r.notice.set(""); r.choose(n.mode); }}
            style={{
              ...row,
              gap: compact() ? 9 : 12,
              height: compact() ? 26 : windowSize().height < 730 ? 34 : 38,
              cursor: "pointer",
              paddingHorizontal: compact() ? 8 : 12,
              marginBottom: compact() ? 0 : 2,
              borderRadius: 6,
              backgroundColor: active(n.mode) ? "#e2ede7" : "#f5f7f5",
            }}
            hoverStyle={{ backgroundColor: "#eef3f0" }}
          >
            <Icon name={n.icon} size={compact() ? 16 : 18} color={active(n.mode) ? accent : muted} />
            <Text
              style={{
                fontSize: compact() ? 13 : 14,
                flex: 1,
                fontWeight: active(n.mode) ? "600" : "400",
                color: active(n.mode) ? accent : "#36433f",
              }}
            >
              {n.label}
            </Text>
            <Text style={{ ...small, color: active(n.mode) ? accent : muted }}>
              {String(count(n.mode))}
            </Text>
          </View>
        ))}
        <View
          style={{
            height: 1,
            backgroundColor: line,
            marginHorizontal: compact() ? 8 : 10,
            marginVertical: compact() ? 6 : windowSize().height < 730 ? 9 : 16,
          }}
        />
        <View
          style={{
            ...row,
            justifyContent: "space-between",
            marginLeft: compact() ? 8 : 12,
            marginRight: compact() ? 3 : 6,
            marginBottom: compact() ? 4 : 7,
          }}
        >
          <Text style={small}>我的笔记</Text>
          <View
            testID="archives"
            role="button"
            accessibilityLabel="归档管理"
            onPress={() => r.openArchives()}
            hoverStyle={{ backgroundColor: "#eef3f0" }}
            style={{ ...row, gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, cursor: "pointer" }}
          >
            <Icon name="archive" color={accent} size={compact() ? 13 : 14} />
            <Text style={{ fontSize: compact() ? 12 : 13, color: accent }}>
              {"归档 " + r.archiveCount()}
            </Text>
          </View>
        </View>
        <List testID="source-list" style={{ flex: 1 }} each={r.sources()} estimatedItemSize={compact() ? 34 : 42}>
          {(item) => (
            <View
              style={{
                ...row,
                gap: compact() ? 6 : 9,
                height: compact() ? 34 : 42,
                cursor: "pointer",
                borderRadius: 6,
                paddingHorizontal: compact() ? 8 : 12,
                backgroundColor: r.mode() === "file" && r.source() === item().name ? "#e2ede7" : "#f5f7f5",
              }}
              hoverStyle={{ backgroundColor: "#eef3f0" }}
              onPress={() => r.choose("file", item().name)}
            >
              <Icon name="file" color={muted} size={compact() ? 15 : 17} />
              <Text style={{ flex: 1, numberOfLines: 1, color: "#36433f", fontSize: compact() ? 13 : 14 }}>
                {item().name}
              </Text>
              <Text style={small}>{String(item().count)}</Text>
            </View>
          )}
        </List>
        <View style={{ borderTopWidth: 1, borderColor: line, paddingVertical: compact() ? 4 : 12 }}>
          {manage("notes", "笔记管理", "library", r.notes.open)}
          {manage("feeds", "订阅管理", "rss", r.feeds.open)}
          {manage("backup", "备份与迁移", "backup", r.transfer.open)}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ ...row, height: compact() ? 50 : 64, borderBottomWidth: 1, borderColor: line,
          paddingHorizontal: compact() ? 16 : 30, gap: compact() ? 8 : 14 }}>
          <View style={{ ...row, flex: 1, gap: compact() ? 13 : 22 }}>
              {tab("feed", "全部", "全部")}
              {tab("notes", "本地笔记", "笔记")}
              {tab("articles", "订阅文章", "订阅")}
              {tab("mixed", "混合阅读", "混合")}
          </View>
          <View testID="search" role="button" onPress={search} accessibilityLabel="搜索卡片"
            hoverStyle={{ backgroundColor: "#eef2ef" }}
            style={{ ...row, width: compact() ? 32 : 182, justifyContent: "center", gap: 8,
              cursor: "pointer", backgroundColor: "#f5f7f5", paddingHorizontal: compact() ? 4 : 11,
              height: compact() ? 31 : 34, borderRadius: 7 }}>
            <Icon name="search" color={muted} size={16} />
            {!compact() ? <Text style={{ ...small, flex: 1 }}>搜索卡片</Text> : null}
            {!compact() ? <Text style={{ color: muted, fontSize: 12 }}>Ctrl K</Text> : null}
          </View>
          <View testID="import" role="button" onPress={() => void r.pick()} accessibilityLabel="导入笔记"
            hoverStyle={{ backgroundColor: "#edf3ef" }}
            style={{ ...row, ...box, height: compact() ? 31 : 34, paddingHorizontal: compact() ? 8 : 12,
              gap: 6, borderRadius: 7, borderColor: "#d6dfda", borderWidth: 1 }}>
            <Icon name="import" color={ink} size={15} />
            <Text style={{ color: ink, fontSize: 13, fontWeight: "500" }}>导入笔记</Text>
          </View>
        </View>
        {r.notice() ? (
          <View
            testID="notice"
            style={{
              position: "absolute",
              top: compact() ? 60 : 82,
              right: compact() ? 16 : 34,
              zIndex: 10,
              maxWidth: compact() ? 300 : 520,
              paddingHorizontal: 13,
              paddingVertical: 8,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: "#b6dfc7",
              backgroundColor: "#ecf9f1",
            }}
          >
            <Text style={{ fontSize: compact() ? 12 : 13, color: "#185c3e", lineHeight: 19 }}>
              {r.notice()}
            </Text>
          </View>
        ) : null}
        {r.current() ? (
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: compact() ? 16 : 38,
              paddingVertical: compact() ? 10 : 25,
            }}
            onWheel={(e) => {
              const now = Date.now();
              if (Math.abs(e.delta.y) > 0.3 && now - lastWheel > 340) {
                lastWheel = now;
                r.move(e.delta.y > 0 ? 1 : -1);
              }
            }}
          >
            <View style={{ width: "100%", maxWidth: 754, flex: 1, maxHeight: 684 }}>
              <View
                style={{
                  ...row,
                  marginBottom: compact() ? 8 : 14,
                  gap: compact() ? 8 : 12,
                  height: compact() ? 24 : 29,
                }}
              >
                {!stream() && !compact() ? <Text style={{ fontSize: 13, fontWeight: "500", color: ink, maxWidth: 190, numberOfLines: 1 }}>{heading()}</Text> : null}
                <Text style={{ fontSize: 14, fontWeight: "600", color: accent }}>
                  {String(r.index() + 1).padStart(2, "0")}
                </Text>
                <Text style={small}>{"/  " + String(r.visible().length).padStart(2, "0")}</Text>
                <View
                  style={{ flex: 1, height: 3, borderRadius: 4, backgroundColor: "#dbe2de", marginRight: 6 }}
                >
                  <View
                    style={{
                      height: 3,
                      borderRadius: 4,
                      backgroundColor: "#448c76",
                      width: `${(100 * (r.index() + 1)) / Math.max(1, r.visible().length)}%`,
                    }}
                  />
                </View>
                <View
                  style={{ ...row, cursor: "pointer", gap: compact() ? 4 : 6, paddingVertical: compact() ? 3 : 5 }}
                  onPress={r.shuffle}
                  testID="shuffle"
                >
                  <Icon name="shuffle" color={r.shuffled() ? accent : muted} size={compact() ? 14 : 16} />
                  <Text style={{ ...small, color: r.shuffled() ? accent : muted }}>
                    {r.mode() === "mixed" || r.mode() === "articles" ? "从头阅读" : r.mode() === "smart" ? "换一轮" : r.shuffled() ? "恢复顺序" : "随机浏览"}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  flex: 1,
                  backgroundColor: "#ffffff",
                  borderRadius: compact() ? 10 : 12,
                  borderWidth: 1,
                  borderColor: "#dbe2de",
                  boxShadow: "0 2px 5px #142b2108",
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    ...row,
                    paddingTop: compact() ? 14 : 28,
                    paddingHorizontal: compact() ? 20 : 34,
                    gap: compact() ? 8 : 12,
                    backgroundColor: "#ffffff",
                  }}
                >
                  <View style={{ flex: 1, gap: compact() ? 6 : 12 }}>
                    <View style={{ ...row, gap: compact() ? 5 : 7 }}>
                      <Icon name="book" color={accent} size={compact() ? 15 : 17} />
                      <Text
                        style={{ fontSize: 13, fontWeight: "500", flex: 1, numberOfLines: 1, color: accent }}
                      >
                        {r.current()?.trail || r.current()?.name}
                      </Text>
                      {r.current()?.rss ? <Tag label="RSS" color="#a84110" background="#ffead5" /> : null}
                      {r.mode() === "smart" ? (
                        <Tag label={r.recommendation()} color="#186755" background="#e6f1eb" />
                      ) : null}
                    </View>
                    <Text
                      style={{
                        fontSize: compact() ? 19 : 25,
                        lineHeight: compact() ? 26 : 33,
                        fontWeight: "700",
                        color: "#182622",
                        numberOfLines: 2,
                      }}
                    >
                      {r.current()?.title}
                    </Text>
                  </View>
                </View>
                <View
                  style={{
                    flex: 1,
                    marginHorizontal: compact() ? 20 : 34,
                    marginTop: compact() ? 10 : 22,
                    overflow: "hidden",
                  }}
                >
                  <View style={{ flex: 1, overflow: "hidden" }}>
                    {r.current()?.rss || r.current()?.name.toLowerCase().endsWith(".txt") ? (
                      <Text style={{ fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 30, color: ink }}>
                        {r.current()?.summary}
                      </Text>
                    ) : (
                      <TextView
                        markdown={r.current()?.summary ?? ""}
                        options={safe}
                        styles={{
                          root: { fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 29, color: "#36433f" },
                          paragraph: { marginBottom: compact() ? 8 : 11 },
                          listItem: { marginBottom: 5 },
                          blockquote: {
                            color: "#186755",
                            backgroundColor: "#f5f7f5",
                            borderLeftColor: "#a1c8b8",
                            padding: 10,
                          },
                          codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
                          codeBlockCode: {
                            color: "#eef0fb",
                            fontSize: compact() ? 13 : 14,
                            lineHeight: compact() ? 20 : 22,
                          },
                        }}
                      />
                    )}
                  </View>
                  <View
                    style={{
                      ...row,
                      gap: compact() ? 4 : 6,
                      height: compact() ? 36 : 52,
                      cursor: "pointer",
                      alignSelf: "flex-start",
                    }}
                    onPress={r.openDetail}
                    testID="detail"
                  >
                    <Text style={{ color: accent, fontSize: compact() ? 13 : 14, fontWeight: "600" }}>{r.current()?.rss ? "查看详情与出处" : "阅读全文"}</Text>
                    <Icon name="arrow" color={accent} size={compact() ? 14 : 16} />
                  </View>
                </View>
                <View
                  style={{
                    ...row,
                    height: compact() ? 56 : 70,
                    paddingHorizontal: compact() ? 10 : 21,
                    borderTopWidth: 1,
                    borderColor: line,
                    gap: 3,
                  }}
                >
                  <Action
                    id="favorite"
                    icon="bookmark"
                    active={!!r.current()?.favorite}
                    label={r.current()?.favorite ? "已收藏" : "收藏"}
                    onPress={() => r.toggle("favorite")}
                  />
                  <Action
                    id="later"
                    icon="clock"
                    active={!!r.current()?.later}
                    label={r.current()?.later ? "已加入稍后" : "稍后"}
                    onPress={() => r.toggle("later")}
                  />
                  <Action
                    id="mastered"
                    icon="check"
                    active={!!r.current()?.mastered}
                    label={r.current()?.mastered ? "已掌握" : "掌握"}
                    onPress={() => r.toggle("mastered")}
                  />
                  <View style={{ flex: 1 }} />
                  <Action
                    id="dismissed"
                    icon={r.current()?.dismissed ? "restore" : "hide"}
                    active={!!r.current()?.dismissed}
                    label={r.current()?.dismissed ? "恢复显示" : "不感兴趣"}
                    onPress={() => r.toggle("dismissed")}
                  />
                </View>
              </View>
              <View style={{ ...row, marginTop: compact() ? 8 : 18, gap: compact() ? 6 : 10 }}>
                <Text style={{ ...small, flex: 1, numberOfLines: compact() ? 1 : 2 }}>
                  滚轮或 ↑ ↓ 翻页 · F 收藏 · M 掌握
                </Text>
                <View
                  onPress={() => r.move(-1)}
                  testID="prev"
                  accessibilityLabel="上一张"
                  hoverStyle={{ backgroundColor: "#eef3f0" }}
                  style={{
                    ...box,
                    width: compact() ? 36 : 42,
                    height: compact() ? 36 : 40,
                    borderWidth: 1,
                    borderColor: "#dbe2de",
                    backgroundColor: "#ffffff",
                    borderRadius: 7,
                  }}
                >
                  <Icon name="up" color={ink} />
                </View>
                <View
                  onPress={() => r.move(1)}
                  testID="next"
                  accessibilityLabel="下一张"
                  hoverStyle={{ backgroundColor: "#104f45" }}
                  style={{
                    ...row,
                    ...box,
                    gap: compact() ? 6 : 9,
                    height: compact() ? 36 : 40,
                    width: compact() ? 94 : 110,
                    backgroundColor: accent,
                    borderRadius: 7,
                  }}
                >
                  <Text style={{ color: "#ffffff", fontWeight: "600", fontSize: compact() ? 13 : 14 }}>下一张</Text>
                  <Icon name="down" color="#ffffff" size={compact() ? 15 : 17} />
                </View>
              </View>
            </View>
          </View>
        ) : (
          <View style={{ flex: 1, ...box, gap: 17, cursor: "default" }}>
            <Icon name="book" size={34} color={muted} />
            <Text style={{ color: ink, fontSize: 19, fontWeight: "600" }}>这里还没有卡片</Text>
            <View style={{ ...box, padding: 12 }} onPress={() => r.choose("feed")}>
              <Text style={{ color: accent, fontSize: 15 }}>返回全部卡片</Text>
            </View>
          </View>
        )}
      </View>

      <Dialog
        open={!!r.overlay()}
        onOpenChange={(e) => {
          if (!e.open) dismiss();
        }}
        animation="fade"
        style={{ ...box, cursor: "default", padding: dialogPadding() }}
        backdropStyle={{ backgroundColor: "#14241e59" }}
      >
        <View
          testID="dialog-panel"
          style={{
            width: "90%",
            maxWidth: 690,
            height: dialogHeight(),
            maxHeight: dialogMax(),
            backgroundColor: "#ffffff",
            padding: compact() ? 18 : 28,
            borderRadius: compact() ? 10 : 14,
            gap: compact() ? 12 : 18,
          }}
        >
          <View style={{ ...row, gap: compact() ? 10 : 15 }}>
            <Text style={{ flex: 1, color: ink, fontSize: compact() ? 17 : 20, fontWeight: "600", numberOfLines: 2 }}>
              {r.overlay() === "notes" ? (r.notes.deleting().length ? "删除笔记" : "笔记管理") : r.overlay() === "transfer" ? (r.transfer.info() ? "确认恢复知识库" : r.transfer.dav.visible() ? "WebDAV 备份" : "备份与迁移") : r.overlay() === "feeds" ? (r.feeds.removing() ? "确认退订" : r.feeds.scheduleOpen() ? "自动刷新" : r.feeds.editing() ? "解析设置" : "订阅管理") : r.overlay() === "folder" ? "文件夹管理" : r.overlay() === "detail"
                ? r.current()?.title
                : r.overlay() === "preview"
                  ? r.draft()?.revision
                    ? "更新预览"
                    : "导入预览"
                  : r.overlay() === "search"
                    ? "搜索卡片"
                    : r.overlay() === "archive"
                      ? "归档卡片"
                      : r.overlay() === "archiveDetail"
                        ? (r.archiveSelected()?.title ?? "归档正文")
                        : "FeedLearn"}
            </Text>
            <View
              onPress={dismiss}
              testID="close"
              accessibilityLabel="关闭"
              style={{
                ...box,
                width: compact() ? 28 : 32,
                height: compact() ? 28 : 32,
                borderRadius: 7,
                backgroundColor: "#eef3f0",
              }}
            >
              <Icon name="close" color={muted} />
            </View>
          </View>
          {r.overlay() === "notes" ? <NotesPanel notes={r.notes} /> : null}
          {r.overlay() === "transfer" ? <TransferPanel transfer={r.transfer} /> : null}
          {r.overlay() === "feeds" ? <FeedPanel feeds={r.feeds} /> : null}
          {r.overlay() === "folder" ? <FolderPanel folder={r.folder} /> : null}
          {r.overlay() === "detail" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 15, overflow: "hidden" }}>
              <Text style={{ ...small, numberOfLines: 1 }}>
                {r.current()?.name + "   /   " + (r.current()?.rss ? "订阅内容" : r.current()?.trail || "正文")}
              </Text>
              {r.feeds.article() ? (
                <View style={{ ...row, gap: 12 }}>
                  <Text style={{ ...small, flex: 1, userSelect: "text", numberOfLines: 2 }}>{r.feeds.article() ?? ""}</Text>
                  <View testID="open-article" role="button" onPress={() => void r.feeds.openArticle()}
                    style={{ ...box, paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: "#eef3f0" }}>
                    <Text style={{ color: accent, fontSize: 14 }}>浏览器打开原文 ↗</Text>
                  </View>
                </View>
              ) : null}
              <Scroll testID="detail-scroll" style={{ flex: 1 }}>
                {r.current()?.rss || r.current()?.name.toLowerCase().endsWith(".txt") ? (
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
            </View>
          ) : null}
          {r.overlay() === "message" ? (
            <Text
              style={{
                userSelect: "text",
                fontSize: compact() ? 14 : 15,
                color: ink,
                lineHeight: compact() ? 23 : 26,
              }}
            >
              {r.message()}
            </Text>
          ) : null}
          {r.overlay() === "search" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 12 }}>
              <Input
                autoFocus
                testID="query"
                placeholder="搜索标题、来源、章节路径和完整正文"
                value={r.query()}
                onChange={(e) => r.setQuery(e.value)}
                style={{
                  fontSize: compact() ? 14 : 16,
                  paddingHorizontal: compact() ? 10 : 12,
                  height: compact() ? 38 : 44,
                  borderWidth: 1,
                  borderColor: line,
                  borderRadius: 7,
                  backgroundColor: "#f5f7f5",
                  color: ink,
                }}
              />
              <View style={{ ...row, gap: 12, height: 32 }}>
                <Text style={{ ...small, flex: 1 }}>
                  {r.searching() ? "正在搜索…" : (r.page()?.total ?? 0) + " 张匹配的卡片"}
                </Text>
                {(r.page()?.pages ?? 0) > 1 ? (
                  <View style={{ ...row, gap: 12 }}>
                    <View role="button" testID="search-prev" onPress={() => r.turnPage(-1)}
                      style={{ ...box, backgroundColor: "#ffffff", paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
                      <Text style={{ ...small, color: r.page()?.page ? accent : muted }}>上一页</Text>
                    </View>
                    <Text style={small}>{((r.page()?.page ?? 0) + 1) + " / " + r.page()?.pages}</Text>
                    <View role="button" testID="search-next" onPress={() => r.turnPage(1)}
                      style={{ ...box, backgroundColor: "#ffffff", paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
                      <Text style={{ ...small, color: (r.page()?.page ?? 0) + 1 < (r.page()?.pages ?? 0) ? accent : muted }}>下一页</Text>
                    </View>
                  </View>
                ) : null}
              </View>
              {r.searching() ? <View style={{ flex: 1 }} /> : !r.results().length ? (
                <View style={{ ...box, flex: 1, gap: 8, cursor: "default" }}>
                  <Icon name="search" color={muted} size={26} />
                  <Text style={small}>试试更短的关键词，或到归档中查找</Text>
                </View>
              ) : (
                <List style={{ flex: 1 }} each={r.results()} estimatedItemSize={compact() ? 70 : 83}>
                  {(item) => (
                    <View role="button" testID={"hit-" + item().id}
                      style={{ height: compact() ? 70 : 83, gap: compact() ? 3 : 5, cursor: "pointer",
                        paddingHorizontal: 10, justifyContent: "center", borderRadius: 7 }}
                      hoverStyle={{ backgroundColor: "#eef3f0" }}
                      onPress={() => r.choose("file", item().name, item().id)}
                    >
                      <Text style={{ fontSize: compact() ? 13 : 15, fontWeight: "600", color: ink, numberOfLines: 1 }}>{item().title}</Text>
                      <Text style={{ ...small, numberOfLines: 1 }}>{item().summary.replace(/\s+/g, " ")}</Text>
                      <Text style={{ fontSize: 12, color: accent, numberOfLines: 1 }}>{item().name}</Text>
                    </View>
                  )}
                </List>
              )}
            </View>
          ) : null}
          {r.overlay() === "preview" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 14 }}>
              <Text style={{ fontSize: compact() ? 13 : 15, color: accent, numberOfLines: 1 }}>
                {r.draft()?.name + "  ·  " + r.draft()?.titles.length + " 张卡片"}
              </Text>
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
              ) : (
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
          ) : null}
          {r.overlay() === "archive" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
              <Text style={{ fontSize: compact() ? 12 : 13, lineHeight: 20, color: "#64716c" }}>
                归档保存更新后未匹配的旧卡和旧版本，不是“已隐藏”。归档正文与学习状态均保留，可搜索、查看和恢复。
              </Text>
              <Input
                testID="archive-query"
                placeholder="搜索归档标题、来源和摘要"
                value={r.archiveQuery()}
                onChange={(e) => r.archiveQuery.set(e.value)}
                style={{
                  fontSize: compact() ? 14 : 16,
                  paddingHorizontal: compact() ? 10 : 12,
                  height: compact() ? 38 : 42,
                  borderWidth: 1,
                  borderColor: line,
                  borderRadius: 7,
                  backgroundColor: "#f5f7f5",
                  color: ink,
                }}
              />
              <View style={{ ...row, flexWrap: "wrap", gap: 6 }}>
                <View
                  testID="archive-source-all"
                  role="button"
                  accessibilityLabel="全部来源"
                  onPress={() => r.archiveSource.set("")}
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 5,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: r.archiveSource() === "" ? accent : line,
                    backgroundColor: r.archiveSource() === "" ? "#e6f1eb" : "#ffffff",
                    cursor: "pointer",
                  }}
                >
                  <Text style={{ fontSize: compact() ? 12 : 13, color: r.archiveSource() === "" ? accent : "#36433f" }}>
                    {"全部 " + r.archives().length}
                  </Text>
                </View>
                {r.archiveSources().map((source, i) => (
                  <View
                    testID={"archive-source-" + i}
                    role="button"
                    accessibilityLabel={"筛选来源：" + source.name}
                    onPress={() => r.archiveSource.set(source.name)}
                    style={{
                      maxWidth: compact() ? 190 : 270,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: r.archiveSource() === source.name ? accent : line,
                      backgroundColor: r.archiveSource() === source.name ? "#e6f1eb" : "#ffffff",
                      cursor: "pointer",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: compact() ? 12 : 13,
                        color: r.archiveSource() === source.name ? accent : "#36433f",
                        numberOfLines: 1,
                      }}
                    >
                      {source.name + " " + source.count}
                    </Text>
                  </View>
                ))}
              </View>
              <Text style={small}>{r.archiveResults().length + " 张归档卡片"}</Text>
              {r.archives().length === 0 ? (
                <View testID="archive-empty" style={{ flex: 1, ...box, gap: 12, cursor: "default" }}>
                  <Icon name="archive" size={34} color={muted} />
                  <Text style={{ fontSize: compact() ? 16 : 18, fontWeight: "600", color: ink }}>
                    还没有归档卡片
                  </Text>
                  <Text style={{ ...small, textAlign: "center", lineHeight: 21 }}>
                    更新后未匹配的旧卡会保存在这里，可查看原文或恢复。
                  </Text>
                </View>
              ) : r.archiveResults().length === 0 ? (
                <View testID="archive-no-results" style={{ flex: 1, ...box, gap: 10, cursor: "default" }}>
                  <Text style={{ fontSize: compact() ? 15 : 17, fontWeight: "600", color: ink }}>
                    没有匹配的归档卡片
                  </Text>
                  <Text style={small}>可以换一个关键词或来源。</Text>
                  <View
                    testID="archive-clear"
                    role="button"
                    accessibilityLabel="清除归档筛选"
                    onPress={() => {
                      r.archiveQuery.set("");
                      r.archiveSource.set("");
                    }}
                    style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: "#e6f1eb", cursor: "pointer" }}
                  >
                    <Text style={{ color: accent, fontSize: compact() ? 13 : 14 }}>清除筛选</Text>
                  </View>
                </View>
              ) : (
                <List each={r.archiveResults()} style={{ flex: 1 }} estimatedItemSize={compact() ? 64 : 76}>
                  {(item) => (
                    <View
                      testID={"archive-item-" + item().id}
                      role="button"
                      accessibilityLabel={"查看归档：" + item().title}
                      onPress={() => r.openArchived(item().id)}
                      hoverStyle={{ backgroundColor: "#eef3f0" }}
                      style={{
                        height: compact() ? 64 : 76,
                        gap: 4,
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                        justifyContent: "center",
                        borderRadius: 8,
                        cursor: "pointer",
                      }}
                    >
                      <View style={{ ...row, gap: 8 }}>
                        <Text style={{ flex: 1, fontSize: compact() ? 13 : 14, fontWeight: "600", color: ink, numberOfLines: 1 }}>
                          {item().title}
                        </Text>
                        <Text style={small}>查看 ›</Text>
                      </View>
                      <Text style={{ ...small, fontSize: compact() ? 11 : 12, numberOfLines: 1 }}>
                        {item().name + (item().trail ? "  /  " + item().trail : "")}
                      </Text>
                      <StateTags card={item()} />
                    </View>
                  )}
                </List>
              )}
              <View style={{ ...row, justifyContent: "flex-end" }}>
                <View
                  testID="archive-close"
                  role="button"
                  accessibilityLabel="关闭归档管理"
                  onPress={dismiss}
                  style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 16, borderRadius: 7, backgroundColor: "#eef3f0", cursor: "pointer" }}
                >
                  <Text style={{ fontSize: compact() ? 13 : 14, color: "#36433f" }}>关闭</Text>
                </View>
              </View>
            </View>
          ) : null}
          {r.overlay() === "archiveDetail" && r.archiveSelected() ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
              <Text style={{ ...small, numberOfLines: 1 }}>
                {r.archiveSelected()?.name + (r.archiveSelected()?.trail ? "   /   " + r.archiveSelected()?.trail : "")}
              </Text>
              <StateTags card={{ ...r.archiveSelected()!, archived: true }} />
              <Scroll testID="archive-scroll" style={{ flex: 1 }}>
                {r.archiveSelected()?.name.toLowerCase().endsWith(".txt") ? (
                  <Text
                    style={{
                      userSelect: "text",
                      fontSize: compact() ? 15 : 17,
                      color: ink,
                      lineHeight: compact() ? 25 : 30,
                    }}
                  >
                    {r.archiveBody()}
                  </Text>
                ) : (
                  <TextView
                    selectable
                    markdown={r.archiveBody()}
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
              <View style={{ ...row, gap: 8, justifyContent: "flex-end" }}>
                <View
                  testID="archive-back"
                  role="button"
                  accessibilityLabel="返回归档列表"
                  onPress={r.backToArchives}
                  style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 12, borderRadius: 7, backgroundColor: "#eef3f0", cursor: "pointer" }}
                >
                  <Text style={{ fontSize: compact() ? 13 : 14, color: "#36433f" }}>返回归档列表</Text>
                </View>
                <View
                  testID="restore"
                  role="button"
                  accessibilityLabel="恢复到当前笔记"
                  onPress={r.restoreArchived}
                  hoverStyle={{ backgroundColor: "#104f45" }}
                  style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: compact() ? 11 : 14, borderRadius: 7, backgroundColor: accent, cursor: "pointer" }}
                >
                  <Text style={{ color: "#ffffff", fontSize: compact() ? 13 : 14, fontWeight: "600" }}>
                    恢复到当前笔记
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </Dialog>
    </View>
  );
}

function showReader() {
  const reader = Window.get("main");
  reader?.show();
  reader?.focus();
}

mount(() => {
  const windows = process.platform === "windows";
  if (windows) {
    Application.setQuitMode("lastWindowClosed");
    Tray.set({
      tooltip: "FeedLearn · 点击打开阅读器",
      onClick: showReader,
      menu: [
        { label: "打开 FeedLearn", onSelect: showReader },
        { type: "separator" },
        { label: "退出 FeedLearn", onSelect: () => Application.quit() },
      ],
    });
    cleanup(Application.on("reopen", showReader));
    cleanup(() => Tray.set(null));
  }
  return (
    <Window
      id="main"
      title="FeedLearn"
      defaultSize={{ width: 1120, height: 800 }}
      minSize={{ width: 890, height: 660 }}
      onModeChange={({ minimized }) => {
        if (windows && minimized) Window.get("main")?.hide();
      }}
    >
      {Reader}
    </Window>
  );
});
