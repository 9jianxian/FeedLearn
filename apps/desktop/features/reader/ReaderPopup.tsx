import {keyboardFrame,View,windowSize} from "nsh";
import {Dialog,Sheet} from "nsh/base";
import {palette as c} from "../../Ui";

// Mount on demand so dismissed sheets never intercept the next reading gesture.
export function ReaderPopup(p:{phone:boolean;label:string;panelHeight?:number;close:()=>void;children?:ReturnType<typeof View>}){
  const change=(e:{open:boolean})=>{if(!e.open)p.close();};
  if(p.phone)return <View style={{position:"absolute",width:0,height:0}}>
    <Sheet open closeOnSwipe accessibilityLabel={p.label} onOpenChange={change}
      backdropStyle={{backgroundColor:c().dim}} popupStyle={{backgroundColor:c().surface,alignItems:"center",
        borderTopLeftRadius:18,borderTopRightRadius:18,paddingBottom:keyboardFrame().height}}>
      <View style={{width:36,height:4,marginTop:8,borderRadius:2,backgroundColor:c().border}}/>
      {p.children}
    </Sheet>
  </View>;
  return <Dialog open onOpenChange={change} style={{alignItems:"center",justifyContent:"center",padding:16,
    paddingTop:p.panelHeight?Math.max(16,(windowSize().height-p.panelHeight)/2):16}}
    backdropStyle={{backgroundColor:c().dim}}>{p.children}</Dialog>;
}
