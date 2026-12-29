import {Text,View} from "nsh";
import {Popover} from "nsh/base";
import {Icon,type Glyph} from "../Art";
import {feedback,focusRing,popupSurface,inlineRow as row,palette as c,Tip} from "../Ui";

type Control={id:string;label:string;press:()=>void;selected?:boolean};

export function BarTab(p:Control&{stretch?:boolean;touch?:boolean}){
  return <View testID={p.id} role="button" accessibilityLabel={p.label} accessibilityState={{selected:!!p.selected}}
    onPress={p.press} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().raised}}
    style={{height:p.stretch?46:p.touch?44:38,minWidth:p.touch?40:undefined,flex:p.stretch?1:undefined,alignItems:"center",justifyContent:"center",cursor:"pointer",paddingHorizontal:3,
      borderBottomWidth:2,borderColor:p.selected?c().accent:"transparent"}}>
    <Text style={{fontSize:p.touch?13:14,fontWeight:p.selected?"600":"400",color:p.selected?c().accent:c().body}}>{p.label}</Text>
  </View>;
}

export function BarAction(p:Control&{icon:Glyph;touch?:boolean;compact?:boolean;maxWidth?:number}){
  return <View testID={p.id} role="button" accessibilityLabel={p.label} tooltip={<Tip label={p.label}/>}
    accessibilityState={{selected:p.selected}} focusVisibleStyle={focusRing()} onPress={p.press}
    hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}}
    style={{...row,...feedback,justifyContent:"center",minWidth:34,maxWidth:p.maxWidth,height:p.touch?42:34,gap:6,paddingHorizontal:8,
      borderRadius:8,cursor:"pointer",backgroundColor:p.selected?c().tint:"transparent"}}>
    <Icon name={p.icon} size={16} color={p.selected?c().accent:c().muted}/>
    {!p.compact?<Text style={{fontSize:13,fontWeight:p.selected?"600":"400",color:p.selected?c().accent:c().body,
      numberOfLines:1,flexShrink:1}}>{p.label}</Text>:null}
  </View>;
}

export function BarMenu(p:{id:string;icon:Glyph;label:string;selected?:boolean;compact?:boolean;open:boolean;
  change:(open:boolean)=>void;content:()=>ReturnType<typeof View>;above?:boolean}){
  const active=()=>p.open||p.selected;
  return <Popover placement={p.above?"top":"bottom"} align="end" offset={7} margin={12} popupStyle={popupSurface()}
    open={p.open} onOpenChange={e=>p.change(e.open)}
    trigger={<View role="button" testID={p.id} accessibilityLabel={p.label} accessibilityState={{expanded:p.open,selected:p.selected}}
      focusVisibleStyle={focusRing()} tooltip={p.compact?<Tip label={p.label}/>:undefined}
      hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}}
      style={{...row,...feedback,justifyContent:"center",minWidth:34,height:34,gap:6,paddingHorizontal:8,
        borderRadius:8,cursor:"pointer",backgroundColor:active()?c().tint:"transparent"}}>
      <Icon name={p.icon} size={16} color={active()?c().accent:c().muted}/>
      {!p.compact?<Text style={{fontSize:13,color:active()?c().accent:c().body}}>{p.label}</Text>:null}
    </View>}>
    {p.open?p.content():null}
  </Popover>;
}
