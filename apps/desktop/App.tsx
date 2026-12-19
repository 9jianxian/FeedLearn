import { cleanup, computed, fontScale, Image, keymap, List, mount, Scroll, Text, View, windowSize } from "nsh";
import { Dialog, Input, TextView } from "nsh/base";
import { Window } from "nsh/desktop";
import { Icon, books, logo, type Glyph } from "./Art";
import { createReader, type Mode } from "./reader";

const violet = "#5b50d6",
  muted = "#778099",
  ink = "#20263c",
  line = "#e8eaf2";
const row = { flexDirection: "row", alignItems: "center" } as const;
const box = { alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
const small = { fontSize: 13, color: muted } as const;
const nav: { mode: Mode; icon: Glyph; label: string }[] = [
  { mode: "feed", icon: "stream", label: "全部卡片" },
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
        borderRadius: 9,
        paddingHorizontal: 12,
        height: 38,
        backgroundColor: p.active ? "#eeecff" : "#ffffff",
      }}
      hoverStyle={{ backgroundColor: "#f1f1fc" }}
    >
      <Icon name={p.icon} color={p.active ? violet : "#626c85"} size={18} />
      <Text style={{ fontSize: 14, color: p.active ? violet : "#505b73", fontWeight: "500" }}>{p.label}</Text>
    </View>
  );
}

function Reader() {
  const r = createReader();
  const compact = computed(
    () => windowSize().width < 780 || windowSize().height < 600 || fontScale() > 1.05,
  );
  const dialogPadding = computed(() => (compact() ? 14 : 36));
  const dialogMax = computed(() =>
    Math.min(760, Math.max(280, windowSize().height - dialogPadding() * 2)),
  );
  const dialogHeight = computed(() =>
    r.overlay() === "detail"
      ? dialogMax()
      : r.overlay() === "search"
        ? Math.min(dialogMax(), compact() ? 340 : 470)
        : r.overlay() === "preview"
          ? Math.min(dialogMax(), compact() ? 340 : 460)
          : undefined,
  );
  const heading = computed(() =>
    r.mode() === "file" ? r.source() : (nav.find((n) => n.mode === r.mode())?.label ?? ""),
  );
  const count = (mode: Mode) =>
    r.cards().filter((c) => {
      if (mode === "feed") return !c.dismissed;
      if (mode === "history") return c.lastRead !== null;
      if (mode === "file") return false;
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
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: "#f6f7fb" }}>
      <View
        style={{
          width: compact() ? 188 : 222,
          backgroundColor: "#ffffff",
          borderRightWidth: 1,
          borderColor: line,
          paddingHorizontal: compact() ? 12 : 18,
        }}
      >
        <View
          style={{
            ...row,
            gap: compact() ? 8 : 10,
            marginTop: compact() ? 12 : 26,
            marginLeft: compact() ? 6 : 9,
            marginBottom: compact() ? 12 : 31,
          }}
        >
          <Image src={logo} style={{ width: compact() ? 28 : 34, height: compact() ? 28 : 34 }} />
          <Text style={{ color: ink, fontWeight: "700", fontSize: compact() ? 19 : 21 }}>FeedLearn</Text>
        </View>
        <View
          onPress={() => void r.pick()}
          testID="import"
          role="button"
          accessibilityLabel="导入笔记"
          hoverStyle={{ backgroundColor: "#5145c7" }}
          style={{
            ...row,
            ...box,
            backgroundColor: violet,
            height: compact() ? 38 : 43,
            borderRadius: 10,
            gap: compact() ? 7 : 9,
            marginBottom: compact() ? 12 : 27,
          }}
        >
          <Icon name="import" color="#ffffff" size={compact() ? 16 : 18} />
          <Text style={{ color: "#ffffff", fontSize: compact() ? 14 : 15, fontWeight: "600" }}>导入笔记</Text>
        </View>
        <Text style={{ ...small, marginLeft: compact() ? 8 : 12, marginBottom: compact() ? 6 : 10 }}>学习空间</Text>
        {nav.map((n) => (
          <View
            testID={"nav-" + n.mode}
            onPress={() => r.choose(n.mode)}
            style={{
              ...row,
              gap: compact() ? 9 : 12,
              height: compact() ? 34 : 43,
              cursor: "pointer",
              paddingHorizontal: compact() ? 8 : 12,
              marginBottom: compact() ? 2 : 3,
              borderRadius: 9,
              backgroundColor: r.mode() === n.mode ? "#efedff" : "#ffffff",
            }}
            hoverStyle={{ backgroundColor: "#f4f4fd" }}
          >
            <Icon name={n.icon} color={r.mode() === n.mode ? violet : muted} />
            <Text
              style={{
                fontSize: compact() ? 14 : 15,
                flex: 1,
                fontWeight: r.mode() === n.mode ? "600" : "400",
                color: r.mode() === n.mode ? violet : "#49526a",
              }}
            >
              {n.label}
            </Text>
            <Text style={{ ...small, color: r.mode() === n.mode ? violet : muted }}>
              {String(count(n.mode))}
            </Text>
          </View>
        ))}
        <View
          style={{
            height: 1,
            backgroundColor: line,
            marginHorizontal: compact() ? 8 : 10,
            marginVertical: compact() ? 9 : 19,
          }}
        />
        <Text style={{ ...small, marginLeft: compact() ? 8 : 12, marginBottom: compact() ? 6 : 10 }}>我的笔记</Text>
        <List style={{ flex: 1 }} each={r.sources()} estimatedItemSize={compact() ? 34 : 42}>
          {(item) => (
            <View
              style={{
                ...row,
                gap: compact() ? 6 : 9,
                height: compact() ? 34 : 42,
                cursor: "pointer",
                borderRadius: 9,
                paddingHorizontal: compact() ? 8 : 12,
                backgroundColor: r.mode() === "file" && r.source() === item().name ? "#efedff" : "#ffffff",
              }}
              hoverStyle={{ backgroundColor: "#f4f4fd" }}
              onPress={() => r.choose("file", item().name)}
            >
              <Icon name="file" color={muted} size={compact() ? 15 : 17} />
              <Text style={{ flex: 1, numberOfLines: 1, color: "#49526a", fontSize: compact() ? 13 : 14 }}>
                {item().name}
              </Text>
              <Text style={small}>{String(item().count)}</Text>
            </View>
          )}
        </List>
        <View
          onPress={r.backup}
          testID="backup"
          hoverStyle={{ backgroundColor: "#f6f7fb" }}
          style={{
            ...row,
            cursor: "pointer",
            height: compact() ? 40 : 52,
            marginBottom: compact() ? 4 : 14,
            gap: compact() ? 8 : 11,
            paddingLeft: compact() ? 8 : 12,
            borderTopWidth: 1,
            borderColor: line,
          }}
        >
          <Icon name="backup" color={muted} size={compact() ? 16 : 18} />
          <Text style={{ fontSize: compact() ? 13 : 14, color: "#525f78" }}>备份知识库</Text>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <View
          style={{
            ...row,
            height: compact() ? 52 : 74,
            backgroundColor: "#ffffff",
            borderBottomWidth: 1,
            borderColor: line,
            paddingHorizontal: compact() ? 18 : 34,
            gap: compact() ? 10 : 20,
          }}
        >
          <Text style={{ fontSize: compact() ? 16 : 19, fontWeight: "600", color: ink, flex: 1, numberOfLines: 1 }}>
            {heading()}
          </Text>
          <View
            testID="search"
            onPress={search}
            hoverStyle={{ backgroundColor: "#eeeff9" }}
            style={{
              ...row,
              width: compact() ? 154 : 228,
              gap: compact() ? 6 : 9,
              cursor: "pointer",
              backgroundColor: "#f5f6fa",
              paddingHorizontal: compact() ? 10 : 13,
              height: compact() ? 32 : 36,
              borderRadius: 10,
            }}
          >
            <Icon name="search" color={muted} size={compact() ? 15 : 17} />
            <Text style={{ ...small, flex: 1 }}>搜索卡片</Text>
            <Text style={{ color: muted, fontSize: 12 }}>Ctrl K</Text>
          </View>
        </View>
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
                <Text style={{ fontSize: 14, fontWeight: "600", color: violet }}>
                  {String(r.index() + 1).padStart(2, "0")}
                </Text>
                <Text style={small}>{"/  " + String(r.visible().length).padStart(2, "0")}</Text>
                <View
                  style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: "#e6e7f1", marginRight: 6 }}
                >
                  <View
                    style={{
                      height: 4,
                      borderRadius: 4,
                      backgroundColor: "#897df2",
                      width: `${(100 * (r.index() + 1)) / Math.max(1, r.visible().length)}%`,
                    }}
                  />
                </View>
                <View
                  style={{ ...row, cursor: "pointer", gap: compact() ? 4 : 6, paddingVertical: compact() ? 3 : 5 }}
                  onPress={r.shuffle}
                  testID="shuffle"
                >
                  <Icon name="shuffle" color={r.shuffled() ? violet : muted} size={compact() ? 14 : 16} />
                  <Text style={{ ...small, color: r.shuffled() ? violet : muted }}>
                    {r.shuffled() ? "恢复顺序" : "随机浏览"}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  flex: 1,
                  backgroundColor: "#ffffff",
                  borderRadius: compact() ? 16 : 22,
                  borderWidth: 1,
                  borderColor: "#e3e5f0",
                  boxShadow: "0 8px 28px #3532630b",
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    ...row,
                    height: compact() ? 86 : 142,
                    paddingHorizontal: compact() ? 20 : 33,
                    gap: compact() ? 8 : 12,
                    backgroundColor: "#f0efff",
                  }}
                >
                  <View style={{ flex: 1, gap: compact() ? 6 : 12 }}>
                    <View style={{ ...row, gap: compact() ? 5 : 7 }}>
                      <Icon name="book" color={violet} size={compact() ? 15 : 17} />
                      <Text
                        style={{ fontSize: 13, fontWeight: "500", flex: 1, numberOfLines: 1, color: violet }}
                      >
                        {r.current()?.trail || r.current()?.name}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: compact() ? 19 : 24,
                        lineHeight: compact() ? 26 : 33,
                        fontWeight: "700",
                        color: "#27294f",
                        numberOfLines: 2,
                      }}
                    >
                      {r.current()?.title}
                    </Text>
                  </View>
                  {compact() ? null : <Image src={books} style={{ width: 163, height: 112 }} />}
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
                    {r.current()?.name.toLowerCase().endsWith(".txt") ? (
                      <Text style={{ fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 30, color: ink }}>
                        {r.current()?.summary}
                      </Text>
                    ) : (
                      <TextView
                        markdown={r.current()?.summary ?? ""}
                        options={safe}
                        styles={{
                          root: { fontSize: compact() ? 15 : 17, lineHeight: compact() ? 24 : 29, color: "#363e55" },
                          paragraph: { marginBottom: compact() ? 8 : 11 },
                          listItem: { marginBottom: 5 },
                          blockquote: {
                            color: "#5d56aa",
                            backgroundColor: "#f6f5ff",
                            borderLeftColor: "#aba4f6",
                            padding: 10,
                          },
                          codeBlock: { backgroundColor: "#252a3d", borderRadius: 8 },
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
                    <Text style={{ color: violet, fontSize: compact() ? 13 : 14, fontWeight: "600" }}>阅读全文</Text>
                    <Icon name="arrow" color={violet} size={compact() ? 14 : 16} />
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
                  hoverStyle={{ backgroundColor: "#eeecff" }}
                  style={{
                    ...box,
                    width: compact() ? 36 : 42,
                    height: compact() ? 36 : 40,
                    borderWidth: 1,
                    borderColor: "#dfdfeb",
                    backgroundColor: "#ffffff",
                    borderRadius: 11,
                  }}
                >
                  <Icon name="up" color={ink} />
                </View>
                <View
                  onPress={() => r.move(1)}
                  testID="next"
                  accessibilityLabel="下一张"
                  hoverStyle={{ backgroundColor: "#5145c7" }}
                  style={{
                    ...row,
                    ...box,
                    gap: compact() ? 6 : 9,
                    height: compact() ? 36 : 40,
                    width: compact() ? 94 : 110,
                    backgroundColor: violet,
                    borderRadius: 11,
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
            <Image src={books} style={{ width: 216, height: 126 }} />
            <Text style={{ color: ink, fontSize: 19, fontWeight: "600" }}>这里还没有卡片</Text>
            <View style={{ ...box, padding: 12 }} onPress={() => r.choose("feed")}>
              <Text style={{ color: violet, fontSize: 15 }}>返回全部卡片</Text>
            </View>
          </View>
        )}
      </View>

      <Dialog
        open={!!r.overlay()}
        onOpenChange={(e) => {
          if (!e.open) r.close();
        }}
        animation="fade"
        style={{ ...box, cursor: "default", padding: dialogPadding() }}
        backdropStyle={{ backgroundColor: "#1d214866" }}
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
            borderRadius: compact() ? 16 : 20,
            gap: compact() ? 12 : 18,
          }}
        >
          <View style={{ ...row, gap: compact() ? 10 : 15 }}>
            <Text style={{ flex: 1, color: ink, fontSize: compact() ? 17 : 20, fontWeight: "600", numberOfLines: 2 }}>
              {r.overlay() === "detail"
                ? r.current()?.title
                : r.overlay() === "preview"
                  ? "导入预览"
                  : r.overlay() === "search"
                    ? "搜索卡片"
                    : "FeedLearn"}
            </Text>
            <View
              onPress={r.close}
              testID="close"
              accessibilityLabel="关闭"
              style={{
                ...box,
                width: compact() ? 28 : 32,
                height: compact() ? 28 : 32,
                borderRadius: 9,
                backgroundColor: "#f3f4f9",
              }}
            >
              <Icon name="close" color={muted} />
            </View>
          </View>
          {r.overlay() === "detail" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 15, overflow: "hidden" }}>
              <Text style={{ ...small, numberOfLines: 1 }}>
                {r.current()?.name + "   /   " + (r.current()?.trail || "正文")}
              </Text>
              <Scroll testID="detail-scroll" style={{ flex: 1 }}>
                {r.current()?.name.toLowerCase().endsWith(".txt") ? (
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
                      codeBlock: { backgroundColor: "#252a3d", borderRadius: 8 },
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
                placeholder="搜索标题、来源与摘要"
                value={r.query()}
                onChange={(e) => r.query.set(e.value)}
                style={{
                  fontSize: compact() ? 14 : 16,
                  paddingHorizontal: compact() ? 10 : 12,
                  height: compact() ? 38 : 44,
                  borderWidth: 1,
                  borderColor: line,
                  borderRadius: 9,
                  backgroundColor: "#f7f8fb",
                  color: ink,
                }}
              />
              <Text style={small}>{r.results().length + " 张匹配的卡片"}</Text>
              <List style={{ flex: 1 }} each={r.results()} estimatedItemSize={compact() ? 46 : 58}>
                {(item) => (
                  <View
                    style={{
                      height: compact() ? 46 : 58,
                      gap: compact() ? 2 : 4,
                      cursor: "pointer",
                      paddingHorizontal: 8,
                      justifyContent: "center",
                      borderRadius: 7,
                    }}
                    hoverStyle={{ backgroundColor: "#f2f1fd" }}
                    onPress={() => r.choose("file", item().name, item().id)}
                  >
                    <Text style={{ fontSize: compact() ? 13 : 15, color: ink, numberOfLines: 1 }}>{item().title}</Text>
                    <Text style={{ ...small, numberOfLines: 1 }}>{item().name}</Text>
                  </View>
                )}
              </List>
            </View>
          ) : null}
          {r.overlay() === "preview" ? (
            <View style={{ flex: 1, gap: compact() ? 8 : 14 }}>
              <Text style={{ fontSize: compact() ? 13 : 15, color: violet, numberOfLines: 1 }}>
                {r.draft()?.name + "  ·  " + r.draft()?.titles.length + " 张卡片"}
              </Text>
              {r.draft()?.revision ? (
                <Text style={{ fontSize: compact() ? 13 : 14, color: "#a46332" }}>
                  将更新同名笔记。无法匹配的旧卡片会归档，原文件保持不变。
                </Text>
              ) : null}
              <List each={r.draft()?.titles ?? []} style={{ flex: 1 }} estimatedItemSize={compact() ? 28 : 36}>
                {(item, i) => (
                  <View style={{ height: compact() ? 28 : 36, justifyContent: "center" }}>
                    <Text style={{ color: ink, fontSize: compact() ? 13 : 15, numberOfLines: 1 }}>
                      {i() + 1 + ".  " + item()}
                    </Text>
                  </View>
                )}
              </List>
              <View style={{ ...row, gap: 10, justifyContent: "flex-end" }}>
                <View onPress={r.close} style={{ ...box, width: compact() ? 66 : 76, height: compact() ? 36 : 40 }}>
                  <Text style={{ color: muted, fontSize: compact() ? 13 : 15 }}>取消</Text>
                </View>
                <View
                  onPress={r.save}
                  testID="save"
                  style={{
                    ...box,
                    width: compact() ? 94 : 105,
                    height: compact() ? 36 : 40,
                    backgroundColor: violet,
                    borderRadius: 10,
                  }}
                >
                  <Text style={{ color: "#ffffff", fontSize: compact() ? 13 : 15, fontWeight: "600" }}>
                    {r.draft()?.revision ? "确认更新" : "确认导入"}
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

mount(() => (
  <Window
    id="main"
    title="FeedLearn"
    defaultSize={{ width: 1120, height: 800 }}
    minSize={{ width: 890, height: 660 }}
  >
    {Reader}
  </Window>
));
