import {Text,View,colorScheme} from "nsh";
import {Icon} from "../../Art";
import {inlineRow} from "../../Ui";
import {paperScheme} from "../settings/theme";

const tones={
  Note:["#0969da","#58a6ff","#388bfd"],
  Tip:["#1a7f37","#56d364","#2ea043"],
  Important:["#8250df","#bc8cff","#8957e5"],
  Warning:["#906000","#e3b341","#bd8600"],
  Caution:["#cf222e","#ff7b72","#f85149"]
};
export type AlertKind=keyof typeof tones;
export const darkPaper=()=>colorScheme()==="dark"||paperScheme()>=3;

export function Callout(p:{kind:AlertKind;id?:string;children?:ReturnType<typeof View>}){
  const color=()=>tones[p.kind][darkPaper()?1:0];
  return <View testID={p.id} style={{borderLeftWidth:3,borderLeftColor:tones[p.kind][darkPaper()?2:0],
    paddingLeft:14,paddingRight:2,paddingVertical:6,marginVertical:4,gap:9}}>
    <View testID={"alert-icon-"+p.kind} style={{...inlineRow,gap:7}}>
      <Icon name={p.kind} color={color()} size={16}/>
      <Text style={{fontSize:15,fontWeight:"600",lineHeight:22,color:color()}}>{p.kind}</Text>
    </View>
    {p.children}
  </View>;
}
