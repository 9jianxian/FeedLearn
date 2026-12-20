import { Text, View, windowSize } from "nsh";
import { TextView } from "nsh/base";
import { Icon, type Glyph } from "../../Art";
import { Tag, inlineRow as row, small, safe, box, accent, ink, muted, line } from "../../Ui";
import type { createReader } from "../../reader";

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

export function ReadingCard(p: { r: ReturnType<typeof createReader>; compact: () => boolean; heading: () => string; stream: () => boolean }) {
  const { r, compact, heading, stream } = p;
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: compact() ? 16 : 38,
        paddingVertical: compact() ? 10 : 25,
      }}
      onWheel={(e) => r.wheel(e.delta.y)}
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
          {r.mode() === "mixed" ? (
            <View testID="edit-quota" role="button" onPress={r.editQuota} style={{ cursor: "pointer", paddingVertical: 4 }}>
              <Text style={{ ...small, color: accent }}>来源配额</Text>
            </View>
          ) : null}
          {!r.current()?.rss && !r.current()?.dismissed ? (
            <View testID="sequence" role="button" onPress={r.sequence} style={{ cursor: "pointer", paddingVertical: 4 }}>
              <Text style={{ ...small, color: accent }}>{r.sequential() ? "退出顺读" : "顺序阅读"}</Text>
            </View>
          ) : null}
          <View
            style={{ ...row, cursor: "pointer", gap: compact() ? 4 : 6, paddingVertical: compact() ? 3 : 5 }}
            onPress={r.shuffle}
            testID="shuffle"
          >
            <Icon name="shuffle" color={r.shuffled() ? accent : muted} size={compact() ? 14 : 16} />
            <Text style={{ ...small, color: r.shuffled() ? accent : muted }}>
              {r.sequential() || r.mode() === "mixed" || r.mode() === "articles" ? "从头阅读" : r.mode() === "smart" ? "换一轮" : r.shuffled() ? "恢复顺序" : "随机浏览"}
            </Text>
          </View>
        </View>
        <View
          testID="reading-card"
          style={{
            flex: 1,
            backgroundColor: r.appearance.background(),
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
              backgroundColor: r.appearance.background(),
            }}
          >
            <View style={{ flex: 1, gap: compact() ? 6 : 12 }}>
              <View style={{ ...row, gap: compact() ? 5 : 7 }}>
                <Icon name="book" color={accent} size={compact() ? 15 : 17} />
                <Text
                  style={{ fontSize: 13, fontWeight: "500", flex: 1, numberOfLines: 1, color: accent }}
                >
                  {/\.pdf$/i.test(r.current()?.name ?? "") ? r.current()?.trail + "   /   " + r.current()?.name : r.current()?.trail || r.current()?.name}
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
            <View testID="summary" style={{ flex: 1, overflow: "hidden" }}>
              {r.current()?.rss || /\.(txt|pdf)$/i.test(r.current()?.name ?? "") ? (
                <Text style={{ ...r.appearance.type(compact()), color: ink }}>
                  {r.current()?.summary}
                </Text>
              ) : (
                <TextView
                  markdown={r.current()?.summary ?? ""}
                  options={safe}
                  styles={{
                    root: { ...r.appearance.type(compact()), color: "#36433f" },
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
                      ...r.appearance.type(compact(), true),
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
              backgroundColor: "#ffffff",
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
  );
}
