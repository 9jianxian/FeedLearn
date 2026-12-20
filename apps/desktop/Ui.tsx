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
