import { Text, View } from "nsh";

export const accent = "#166457", ink = "#232c2b", muted = "#65716e", line = "#e2e7e4";
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
export const hint = { color: muted, fontSize: 13, lineHeight: 19 } as const;

export function Button(p: {
  id: string; label: string; press: () => void; primary?: boolean; danger?: boolean; disabled?: boolean;
}) {
  return (
    <View testID={p.id} role="button" accessibilityLabel={p.label}
      onPress={() => { if (!p.disabled) p.press(); }}
      hoverStyle={{ backgroundColor: p.disabled ? "#f3f5f4" : p.danger ? "#9c3027" : p.primary ? "#104f45" : "#e6eeea" }}
      style={{ height: 34, paddingHorizontal: 11, borderRadius: 6, alignItems: "center", justifyContent: "center",
        cursor: p.disabled ? "default" : "pointer",
        backgroundColor: p.disabled ? "#f3f5f4" : p.danger ? "#b83c31" : p.primary ? accent : "#f0f3f1" }}>
      <Text style={{ fontSize: 13, fontWeight: "500", color: p.disabled ? "#909a97" : p.primary || p.danger ? "#fff" : ink }}>
        {p.label}
      </Text>
    </View>
  );
}

export const inlineRow = { flexDirection: "row", alignItems: "center" } as const;
export const box = { alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
export const small = { fontSize: 13, color: muted } as const;
export const safe = { images: false, html: false, links: false, math: false };

export function Tag(p: { label: string; color: string; background: string }) {
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: p.background }}>
      <Text style={{ fontSize: 12, fontWeight: "600", color: p.color }}>{p.label}</Text>
    </View>
  );
}

export function StateTags(p: {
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
    <View style={{ ...inlineRow, flexWrap: "wrap", gap: 5 }}>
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
