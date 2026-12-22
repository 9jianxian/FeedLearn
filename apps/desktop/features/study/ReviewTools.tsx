import { Text,View,windowSize } from "nsh";
import { Menu } from "nsh/desktop";
import { tr } from "../i18n";
import { Button,box,hint,row,palette,Tip } from "../../Ui";
import { Icon } from "../../Art";
import { scopes,type ReviewScope } from "./learning";
import type { createReader } from "../../reader";

type Reader=ReturnType<typeof createReader>;
export function ReviewScopePicker(p:{r:Reader}){
  const l=p.r.study.learning;
  function menu(){
    void Menu.popup((Object.keys(scopes) as ReviewScope[]).map(key=>({
      label:tr(scopes[key]),onSelect:()=>p.r.startReview(key),
    })));
  }
  return <View role="button" testID="review-scope" onPress={menu} tooltip={<Tip label={tr("选择回顾范围")}/>}
    style={{...row,cursor:"pointer",gap:4,borderRadius:5,paddingVertical:3,paddingHorizontal:5}} hoverStyle={{backgroundColor:palette().hover}}>
    <Text style={{fontSize:13,fontWeight:"600",color:palette().accent}}>{tr(scopes[l.scope()])}</Text>
    <Icon name="down" size={13} color={palette().accent}/>
  </View>;
}
export function ReviewButtons(p:{r:Reader}){
  const r=p.r,l=r.study.learning;
  const key=(i:number)=>r.controls.label(i===0?"again":i===1?"unsure":"known");
  const chosen=()=>l.answered().get(r.current()?.id??-1);
  const tight=()=>windowSize().width<800;
  return <View style={{...row,flex:1,gap:tight()?4:7}}>
    {(["忘记了","有印象","已掌握"] as const).map((label,i)=>
      <View role="button" testID={"rate-"+i} accessibilityLabel={tr(label)} onPress={()=>r.rate(i)}
        tooltip={<Tip label={key(i)+" · "+(i===0?tr("10 分钟后复习"):i===1?tr("明天复习"):tr("3 至 30 天后复习"))}/>}
        style={{...box,flex:1,...row,gap:8,borderWidth:1,borderColor:chosen()===i?palette().fill:palette().border,backgroundColor:chosen()===i?palette().fill:palette().surface,height:tight()?35:48,borderRadius:6}}
        hoverStyle={{backgroundColor:chosen()===i?palette().fillHover:palette().hover}}>
        {key(i).length<=2?<View style={{...box,width:21,height:21,borderRadius:4,borderWidth:1,borderColor:chosen()===i?"#ffffff":palette().border}}>
          <Text style={{fontSize:12,color:chosen()===i?"#ffffff":palette().muted}}>{key(i)}</Text>
        </View>:null}
        <Text style={{color:chosen()===i?"#fff":palette().ink,fontSize:tight()?12:13}}>{tr(label)}</Text>
      </View>)}
  </View>;
}
export function EmptyReview(p:{r:Reader}){
  return <View style={{...box,cursor:"default",gap:16}}>
    <Text style={{fontSize:19,fontWeight:"600",color:palette().ink}}>{p.r.study.learning.scope()==="due"?tr("暂时没有到期卡片"):tr("当前范围没有可回顾的卡片")}</Text>
    <View style={row}>
      <ReviewScopePicker r={p.r}/>
      <Button id="review-reload" label={tr("换一轮")} press={p.r.shuffle}/>
      <Button id="review-stats" label={tr("阅读统计")} press={()=>p.r.study.open("stats")}/>
    </View>
  </View>;
}
