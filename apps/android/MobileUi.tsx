import {keyboardFrame,safeArea,Scroll,Text,View,windowSize} from "nsh";
import {Sheet} from "nsh/base";
import {palette as c,feedback,focusRing,small} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {t,type Phone} from "./reader";

export const row={flexDirection:"row",alignItems:"center"} as const;
export const center={alignItems:"center",justifyContent:"center"} as const;
export const compact=()=>true;
export const lowWindow=()=>windowSize().height-safeArea().top-safeArea().bottom<500&&windowSize().width>windowSize().height;
export const inset=()=>windowSize().width<360?16:windowSize().width<540?20:32;

export function Action(a:{id:string;label:string;press:()=>void;icon?:Glyph;primary?:boolean;expand?:boolean;active?:boolean;disabled?:boolean;rating?:number;when?:string}){
  return <View role="button" accessibilityLabel={a.label} testID={a.id} onPress={a.press}
    disabled={a.disabled} accessibilityState={{selected:a.active,disabled:a.disabled}}
    focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.76,backgroundColor:c().hover}}
    style={{...center,...feedback,flex:a.expand?1:undefined,minWidth:44,minHeight:48,borderRadius:9,opacity:a.disabled?0.65:1,cursor:a.disabled?"default":"pointer"}}>
    <View style={{...row,...center,width:a.expand?"100%":undefined,borderRadius:8,
      paddingHorizontal:a.icon?10:a.expand?4:12,minHeight:a.expand?48:40,
      backgroundColor:a.primary?c().fill:a.active?c().tint:a.rating!==undefined?c().raised:a.expand?c().control:"transparent"}}>
      {a.icon?<Icon name={a.icon} color={a.primary?"#fff":a.active?c().accent:c().ink} size={20}/>:
        <View style={{alignItems:"center",gap:1}}><Text style={{fontSize:15,lineHeight:20,fontVariant:"tabular-nums",fontWeight:a.primary||a.active||a.expand?"600":"500",textAlign:"center",
          color:a.primary?"#fff":a.rating===0?c().warning:a.rating===1?c().blue:a.rating===2||a.active?c().accent:c().body}}>{a.label}</Text>{a.when?<Text style={{fontSize:12,lineHeight:16,color:c().muted}}>{a.when}</Text>:null}</View>}
    </View>
  </View>;
}

export function Segments(a:{children?:ReturnType<typeof View>}){
  return <View style={{...row,gap:4,padding:4,backgroundColor:c().raised,borderRadius:10}}>{a.children}</View>;
}

export function Segment(a:{id:string;label:string;active:boolean;press:()=>void}){
  return <View role="button" testID={a.id} accessibilityLabel={a.label} accessibilityState={{selected:a.active}}
    onPress={a.press} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.6}}
    style={{...feedback,...center,flex:1,minHeight:44,borderRadius:8,backgroundColor:a.active?c().surface:"transparent"}}>
    <Text style={{color:a.active?c().accent:c().body,fontSize:15,fontWeight:a.active?"600":"400",textAlign:"center"}}>{a.label}</Text>
  </View>;
}

export function Section(a:{title:string}){
  return <Text style={{fontSize:14,lineHeight:22,fontWeight:"600",color:c().muted,marginTop:20,marginBottom:8}}>{a.title}</Text>;
}

export function Group(a:{children?:ReturnType<typeof View>}){
  return <View style={{backgroundColor:c().surface,borderRadius:12,paddingVertical:4}}>{a.children}</View>;
}
export function Line(a:{id:string;icon:Glyph;label:string;press:()=>void;hint?:string;active?:boolean;choice?:boolean;disabled?:boolean}){
  return <View testID={a.id} role="button" accessibilityLabel={a.label} onPress={a.press}
    disabled={a.disabled} accessibilityState={{selected:a.active,disabled:a.disabled}} focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().hover}}
    style={{...row,...feedback,opacity:a.disabled?0.68:1,minHeight:a.choice?48:56,gap:12,paddingHorizontal:12,borderRadius:8,backgroundColor:a.active?c().tint:"transparent"}}>
    <View style={{...center,width:24,height:32}}>
      <Icon name={a.icon} color={a.active?c().accent:c().muted} size={20}/>
    </View>
    <Text style={{flex:1,color:a.active?c().accent:c().ink,fontSize:16,lineHeight:24,fontWeight:a.active?"600":"400",numberOfLines:2}}>{a.label}</Text>
    {a.hint&&a.hint!=="0"&&a.hint!=="0%"?<Text style={{...small(),fontVariant:"tabular-nums",maxWidth:"35%",numberOfLines:1}}>{a.hint}</Text>:null}
    {a.choice?a.active?<Icon name="tick" color={c().accent} size={18}/>:null:<Icon name="right" color={c().faint} size={15}/>}
  </View>;
}

export function Tray(a:{p:Phone;kind:ReturnType<Phone["sheet"]>;title:string;children?:ReturnType<typeof View>}){
  // Remove a dismissed sheet from hit testing before the next tap or Back event.
  return <View style={{position:"absolute",width:0,height:0}}>{a.p.sheet()===a.kind?<Sheet open onOpenChange={e=>{if(!e.open&&a.p.sheet()===a.kind)a.p.closeSheet();}}
    closeOnSwipe accessibilityLabel={a.title} backdropStyle={{backgroundColor:c().dim}}
    popupStyle={{backgroundColor:c().surface,borderTopLeftRadius:20,borderTopRightRadius:20,
      paddingHorizontal:Math.max(16,(windowSize().width-600)/2,safeArea().left+8,safeArea().right+8),paddingTop:8,paddingBottom:Math.max(safeArea().bottom,keyboardFrame().height)+12}}>
    <View style={{width:36,height:4,backgroundColor:c().border,borderRadius:2,alignSelf:"center"}}/>
    <View style={{...row,paddingLeft:12,minHeight:56}}>
      <Text style={{fontSize:20,fontWeight:"600",color:c().ink,flex:1,numberOfLines:1}}>{a.title}</Text>
      <Action id="close-sheet" label={t("关闭","Close")} icon="close" press={a.p.closeSheet}/>
    </View>
    <Scroll style={{maxHeight:Math.max(100,windowSize().height-safeArea().top-Math.max(safeArea().bottom,keyboardFrame().height)-124)}}>
      {a.children}
    </Scroll>
  </Sheet>:null}</View>;
}

export function Marker(){
  return <View style={{width:3,height:16,borderRadius:2,backgroundColor:c().accent}}/>;
}
