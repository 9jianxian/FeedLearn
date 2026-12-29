import { Text,View,windowSize } from "nsh";
import { showMenu } from "../ActionMenu";
import { tr,local as t } from "../i18n";
import { clickable, Button,box,feedback,focusRing,row,palette,HintView } from "../../Ui";
import { Icon } from "../../Art";
import { scopes,type ReviewScope } from "./learning";
import type { createReader } from "../../reader";

type Reader=ReturnType<typeof createReader>;
export function ReviewScopePicker(p:{r:Reader}){
  const l=p.r.study.learning;
  function menu(){
    p.r.checkCovers();
    showMenu((Object.keys(scopes) as ReviewScope[]).filter(key=>key!=="covers"||p.r.hasCovers()).map(key=>({
      group:key==="all"?"all":key==="favorites"||key==="covers"?"saved":"schedule",label:tr(scopes[key]),checked:key===l.scope(),onSelect:()=>p.r.startReview(key),
    })));
  }
  return <HintView role="button" testID="review-scope" onPress={menu} hint={tr("选择回顾范围")}
    style={{...row,...clickable,gap:4,borderRadius:6,paddingVertical:4,paddingHorizontal:4}} hoverStyle={{backgroundColor:palette().hover}}>
    <Text style={{fontSize:13,fontWeight:"600",color:palette().accent}}>{tr(scopes[l.scope()])}</Text>
    <Icon name="down" size={13} color={palette().accent}/>
  </HintView>;
}
export function ReviewButtons(p:{r:Reader}){
  const r=p.r,l=r.study.learning;
  const key=(i:number)=>r.controls.label(i===0?"again":i===1?"unsure":"known");
  const chosen=()=>l.answered().get(r.current()?.id??-1);
  const tight=()=>windowSize().width<800;
  return <View style={{...row,flex:1,gap:tight()?4:8}}>
    {(["忘记了","有印象","已掌握"] as const).map((label,i)=>
      <HintView role="button" testID={"rate-"+i} accessibilityLabel={tr(label)} onPress={()=>r.rate(i)}
        focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.76}} accessibilityState={{selected:chosen()===i}}
        hint={key(i)+" · "+r.reviewInterval(i)}
        style={{...box,userSelect:"none",...feedback,flex:1,...row,gap:8,borderWidth:1,borderColor:chosen()===i?palette().accent:"transparent",
          backgroundColor:chosen()===i?palette().fill:palette().raised,height:tight()?42:48,borderRadius:8}}
        hoverStyle={{backgroundColor:chosen()===i?palette().fillHover:palette().control}}>
        {key(i).length<=2?<View style={{...box,width:20,height:20,borderRadius:4,backgroundColor:chosen()===i?palette().fill:palette().surface,borderWidth:1,borderColor:chosen()===i?"#ffffff":palette().border}}>
          <Text style={{fontSize:12,color:chosen()===i?"#ffffff":palette().muted}}>{key(i)}</Text>
        </View>:null}
        <View style={{alignItems:"center",gap:1}}><Text style={{color:chosen()===i?"#fff":i===0?palette().warning:i===1?palette().blue:palette().accent,fontWeight:"600",fontSize:tight()?13:14}}>{tr(label)}</Text>
        <Text style={{fontSize:12,color:chosen()===i?"#fff":palette().muted,numberOfLines:1}}>{r.reviewInterval(i)}</Text></View>
      </HintView>)}
  </View>;
}
export function EmptyReview(p:{r:Reader}){
  return <View style={{...box,cursor:"default",gap:16}}>
    <Text style={{fontSize:19,fontWeight:"600",color:palette().ink}}>{p.r.study.learning.scope()==="due"?tr("暂时没有到期卡片"):tr("当前范围没有可回顾的卡片")}</Text>
    <Button id="review-resume" primary label={t("继续阅读","Resume reading")} press={p.r.returnToReading}/>
    <View style={row}>
      <ReviewScopePicker r={p.r}/>
      <Button id="review-reload" label={tr("换一轮")} press={p.r.shuffle}/>
    </View>
  </View>;
}
