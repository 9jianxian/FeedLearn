import { tr } from "./features/i18n";
import { Text, View } from "nsh";

import { palette } from "./features/settings/theme";
export { palette };
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
export const hint = () => ({ color: palette().muted, fontSize: 13, lineHeight: 19 } as const);

export function Button(p: {
  id: string; label: string; press: () => void; primary?: boolean; danger?: boolean; disabled?: boolean;
}) {
  return (
    <View testID={p.id} role="button" accessibilityLabel={p.label}
      onPress={() => { if (!p.disabled) p.press(); }}
      hoverStyle={{ backgroundColor: p.disabled ? palette().raised : p.danger ? "#9c3027" : p.primary ? palette().fillHover : palette().hover }}
      style={{ height: 34, paddingHorizontal: 11, borderRadius: 6, alignItems: "center", justifyContent: "center",
        cursor: p.disabled ? "default" : "pointer",
        backgroundColor: p.disabled ? palette().raised : p.danger ? "#b83c31" : p.primary ? palette().fill : palette().control }}>
      <Text style={{ fontSize: 13, fontWeight: "500", color: p.disabled ? palette().faint : p.primary || p.danger ? "#fff" : palette().ink }}>
        {p.label}
      </Text>
    </View>
  );
}

export const inlineRow = { flexDirection: "row", alignItems: "center" } as const;
export const box = { alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
export const small = () => ({ fontSize: 13, color: palette().muted } as const);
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
    { on: p.card.favorite, label: p.card.favorite ? tr("已收藏") : tr("未收藏") },
    { on: p.card.mastered, label: p.card.mastered ? tr("已掌握") : tr("未掌握") },
    { on: p.card.dismissed, label: p.card.dismissed ? tr("已隐藏") : tr("未隐藏") },
    { on: p.card.lastRead !== null, label: p.card.lastRead !== null ? tr("已读") : tr("未读") },
  ];
  return (
    <View style={{ ...inlineRow, flexWrap: "wrap", gap: 5 }}>
      {p.card.archived ? <Tag label={tr("归档旧卡")} color={palette().success} background={palette().successBg} /> : null}
      {flags.map((flag) => (
        <Tag
          label={flag.label}
          color={flag.on ? palette().success : palette().muted}
          background={flag.on ? palette().successBg : palette().control}
        />
      ))}
    </View>
  );
}
