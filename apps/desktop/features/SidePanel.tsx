import {keyboardFrame,safeArea,Scroll,Text,View,windowSize} from "nsh";
import {Dialog} from "nsh/base";
import {IconButton,palette as c,row} from "../Ui";
import {ReaderPopup} from "./reader/ReaderPopup";
import {tr} from "./i18n";

// Detail and editor panels keep the list mounted behind them.
export function SidePanel(p:{phone:boolean;title:string;close:()=>void;height:number;id:string;children?:ReturnType<typeof View>}){
  const height=()=>Math.min(p.height+safeArea().bottom,Math.max(148,windowSize().height-safeArea().top-keyboardFrame().height-36));
  const body=()=> <View testID={p.id} style={{backgroundColor:c().surface,width:p.phone?"100%":Math.min(410,windowSize().width-24),
    height:p.phone?height():windowSize().height,paddingHorizontal:p.phone?16:24,paddingTop:p.phone?4:17,paddingBottom:p.phone?12+safeArea().bottom:20,gap:10}}>
    <View style={{...row,minHeight:44}}>
      <Text style={{flex:1,fontSize:p.phone?17:19,lineHeight:24,fontWeight:"600",color:c().ink,numberOfLines:2}}>{p.title}</Text>
      <IconButton id={p.id+"-close"} icon="close" label={tr("关闭")} press={p.close}/>
    </View>
    <Scroll testID={p.id+"-scroll"} style={{flex:1}}>{p.children}</Scroll>
  </View>;
  if(p.phone)return <ReaderPopup phone label={p.title} close={p.close}>{body()}</ReaderPopup>;
  return <Dialog open onOpenChange={e=>{if(!e.open)p.close();}} backdropStyle={{backgroundColor:c().dim}}
    style={{flexDirection:"row",alignItems:"stretch",justifyContent:"flex-end"}}>{body()}</Dialog>;
}
