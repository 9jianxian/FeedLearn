import { tr } from "./features/i18n";
import { Icon, type Glyph } from "./Art";
import { Text, View, platform, windowSize } from "nsh";

import { palette } from "./features/settings/theme";
export { palette };
export const handset=()=>platform.os==="android" && windowSize().width<650;

export const feedback = {
  transitionProperty: "background-color, opacity", transitionDuration: 120, transitionTimingFunction: "ease-out",
} as const;
export const focusRing = () => ({ outlineWidth: 2, outlineOffset: 1, outlineColor: palette().accent });

export function ReadingProgress(p: { position: number; total: number }) {
  const percent = () => Math.min(100, Math.max(0, 100 * p.position / Math.max(1, p.total)));
  return <View testID="reading-track" style={{height:2,backgroundColor:palette().line}}>
    <View testID="reading-progress" style={{height:2,width:`${percent()}%`,backgroundColor:palette().accent}}/>
  </View>;
}

export const popupSurface = () => ({
  backgroundColor:palette().surface,borderColor:palette().border,borderWidth:1,borderRadius:12,
  boxShadow:"0 8px 24px #00000030",cursor:"default",
} as const);

export function MenuDivider(p:{inset?:number}){
  return <View style={{height:1,marginHorizontal:p.inset??12,backgroundColor:palette().border}}/>;
}

export function Tip(p:{label:string}) {
  return <View style={{backgroundColor:"#20292f",borderWidth:1,borderColor:"#53616b",borderRadius:6,
    paddingHorizontal:10,paddingVertical:6,maxWidth:420}}>
    <Text style={{fontSize:13,lineHeight:19,color:"#ffffff"}}>{p.label}</Text>
  </View>;
}

export function IconButton(p:{id:string;label:string;icon:Glyph;press:()=>void;disabled?:boolean;active?:boolean;reveal?:boolean}) {
  return <View role="button" testID={p.id} accessibilityLabel={p.label} onPress={p.press} disabled={p.disabled}
    accessibilityState={{selected:p.active,disabled:p.disabled}}
    tooltip={<Tip label={p.label}/>} focusVisibleStyle={{...focusRing(),opacity:1}} pressedStyle={{opacity:0.72}}
    style={{...box,...feedback,width:handset()?44:36,height:handset()?44:36,borderRadius:6,opacity:p.disabled?0.38:p.reveal===false?0:1,cursor:p.disabled?"default":"pointer",backgroundColor:p.active?palette().tint:"transparent"}}
    hoverStyle={{backgroundColor:p.disabled?"transparent":palette().hover}}>
    <Icon name={p.icon} size={18} color={p.active?palette().accent:palette().body}/>
  </View>;
}
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
export const hint = () => ({ color: palette().muted, fontSize: 13, lineHeight: 20 } as const);

export function SelectBox(p: { id: string; title: string; checked: boolean; press: () => void }) {
  return (
    <View testID={p.id} role="button" accessibilityLabel={(p.checked ? tr("取消选择 ") : tr("选择 ")) + p.title}
      onPress={p.press} style={{ ...box, width: handset()?40:32, height: handset()?44:36, borderRadius: 6, cursor: "pointer" }}
      hoverStyle={{ backgroundColor: palette().hover }}>
      <View style={{ ...box, width: 16, height: 16, borderWidth: 1, borderRadius: 4,
        borderColor: p.checked ? palette().accent : palette().faint,
        backgroundColor: p.checked ? palette().fill : palette().surface }}>
        {p.checked ? <Icon name="tick" color="#fff" size={14} /> : null}
      </View>
    </View>
  );
}

export function Button(p: {
  id: string; label: string; press: () => void; primary?: boolean; selected?: boolean; danger?: boolean; disabled?: boolean; quiet?: boolean;
}) {
  return (
    <View testID={p.id} role="button" accessibilityLabel={p.label} focusable={!p.disabled}
      accessibilityState={{selected:p.selected}} focusVisibleStyle={focusRing()}
      pressedStyle={{opacity:p.disabled?1:0.76}} onPress={() => { if (!p.disabled) p.press(); }}
      hoverStyle={{ backgroundColor: p.disabled ? palette().raised : p.danger ? "#9c3027" : p.primary ? palette().fillHover : palette().hover }}
      style={{ ...feedback, height: handset()?44:36, paddingHorizontal: handset()?8:p.quiet?8:12, borderRadius: handset()?8:6, borderWidth:1,
        borderColor:p.selected&&!p.primary&&!p.disabled?palette().strongBorder:"transparent", alignItems: "center", justifyContent: "center",
        cursor: p.disabled ? "default" : "pointer",
        backgroundColor: p.disabled ? palette().raised : p.danger ? "#b83c31" : p.primary ? palette().fill : p.selected ? palette().tint : p.quiet ? "transparent" : palette().control }}>
      <Text style={{ fontSize: 13, fontWeight: p.primary||p.selected?"600":"500", color: p.disabled ? palette().muted : p.primary || p.danger ? "#fff" : p.selected ? palette().accent : p.quiet ? palette().muted : palette().body }}>
        {p.label}
      </Text>
    </View>
  );
}

export const inlineRow = { flexDirection: "row", alignItems: "center" } as const;
export const box = { alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
export const small = () => ({ fontSize: 13, color: palette().muted } as const);
export function HeadingLevel(p:{markdownLevel:()=>number; selectLevel:(level:number)=>void}) {
  return <View style={{...row,gap:4,flexWrap:"wrap"}}>
    <Text style={small()}>{tr("分卡起始标题")}</Text>
    {[0,1,2,3,4,5,6].map(level=><Button id={"heading-"+level} label={level?"H"+level:tr("自动识别")}
      selected={p.markdownLevel()===level} press={()=>p.selectLevel(level)}/>)}
  </View>;
}

export function Tag(p: { label: string; color: string; background: string }) {
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5, backgroundColor: p.background }}>
      <Text style={{ fontSize: 12, fontWeight: "500", color: p.color }}>{p.label}</Text>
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
    <View style={{ ...inlineRow, flexWrap: "wrap", gap: 4 }}>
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
