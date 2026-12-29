import {signal,View,Text,safeArea,windowSize} from "nsh";
import {Sheet} from "nsh/base";
import {Icon} from "../../Art";
import {clickable,Button,focusRing,palette as c,inlineRow as row,small} from "../../Ui";
import {local as t} from "../i18n";

// Android uses a compact numeric sheet. Nothing takes IME focus over the page.
export function PagePicker(p:{physical:boolean;total:number;at:()=>number;jump:(i:number)=>void}){
  const show=signal(false),digits=signal("");
  const valid=()=>+digits()>0&&+digits()<=p.total;
  const label=()=>p.physical?t("页码","Page"):t("章节","Section");
  const key=(digit:string)=><View role="button" testID={"jump-key-"+digit} accessibilityLabel={digit}
    style={{...clickable,height:Math.min(50,Math.max(34,(windowSize().height-150)/4)),flex:1,borderRadius:8,alignItems:"center",justifyContent:"center",backgroundColor:c().control}}
    pressedStyle={{backgroundColor:c().tint}} onPress={()=>{
      if(digit==="⌫")digits.set(digits().slice(0,-1));
      else if(digit==="C")digits.set("");
      else if(digits().length<String(p.total).length)digits.set(digits()+digit);
    }}><Text style={{fontSize:20,color:c().ink}}>{digit}</Text></View>;
  return <View>
    <View role="button" testID="book-number" focusVisibleStyle={focusRing()} accessibilityLabel={label()+" "+(p.at()+1)+" / "+p.total}
      onPress={()=>{digits.set("");show.set(true);}} pressedStyle={{backgroundColor:c().control}}
      style={{...clickable,...row,height:46,gap:5,paddingHorizontal:9,borderRadius:8}}>
      <Text style={{fontSize:14,fontVariant:"tabular-nums",color:c().body}}>{p.at()+1+" / "+p.total+(p.physical?t(" 页"," pp."):"")}</Text>
      <Icon name="down" color={c().muted} size={14}/>
    </View>
    {show()?<Sheet open closeOnSwipe accessibilityLabel={label()} onOpenChange={e=>show.set(e.open)} popupStyle={{alignItems:"center",backgroundColor:c().surface,borderTopLeftRadius:16,borderTopRightRadius:16}} backdropStyle={{backgroundColor:c().dim}}>
      <View style={{width:"100%",maxWidth:460,padding:14,gap:6,backgroundColor:c().surface,borderRadius:16,paddingBottom:Math.max(12,safeArea().bottom)}}>
        <View style={{...row,height:50,gap:10}}>
          <Button id="jump-cancel" label={t("取消","Cancel")} press={()=>show.set(false)}/>
          <Text style={{...small(),flex:1,textAlign:"center",fontSize:18,color:digits()&&!valid()?c().danger:c().ink}}>{(digits()||label())+" / "+p.total}</Text>
          <Button id="book-jump" label={t("跳转","Go")} primary disabled={!valid()} press={()=>{show.set(false);p.jump(+digits()-1);}}/>
        </View>
        {["123","456","789","C0⌫"].map(line=><View style={{...row,gap:6}}>{[...line].map(key)}</View>)}
      </View>
    </Sheet>:null}
  </View>;
}
