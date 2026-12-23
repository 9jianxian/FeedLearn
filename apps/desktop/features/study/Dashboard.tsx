import { computed,Scroll,signal,Text,View,windowSize } from "nsh";
import { Button,hint,row,palette,Tip } from "../../Ui";
import { tr } from "../i18n";
import type { createReader } from "../../reader";

function duration(seconds:number){
  return tr("{0} 分 {1} 秒",Math.floor(seconds/60),seconds%60);
}
function Metric(p:{label:string;value:string}){
  return <View style={{flex:1,gap:4}}>
    <Text style={hint()}>{p.label}</Text>
    <Text style={{color:palette().accent,fontSize:windowSize().width<840?17:26,fontWeight:"700",numberOfLines:1}}>{p.value}</Text>
  </View>;
}
export function Dashboard(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,l=r.study.learning;
  const focus=signal(""),reading=signal(true);
  const selected=computed(()=>l.history().find(d=>d.day===focus())??l.history()[l.period()-1]);
  const today=()=>l.history()[l.period()-1];
  const peak=computed(()=>Math.max(1,...l.history().map(d=>reading()?d.seconds:d.reviews)));
  const progress=computed(()=>{
    let total=0,opened=0,mastered=0;
    for(const c of r.cards())if(!c.dismissed){total++;if(c.lastRead!==null)opened++;if(c.mastered)mastered++;}
    return {total,opened,mastered,percent:total?Math.round(100*mastered/total):0};
  });
  const next=computed(()=>{
    const at=l.stats().next;if(!at)return "";
    const d=new Date(at*1000);
    return tr("下次到期 {0}",(d.getMonth()+1)+"/"+d.getDate()+" "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"));
  });
  const heading=()=>({fontWeight:"600" as const,fontSize:17,color:palette().ink});
  return <Scroll style={{flex:1}} testID="stats-scroll" contentOffset={p.r.study.scroll.stats.start()} onScroll={p.r.study.scroll.stats.scroll}>
    <View style={{gap:14,padding:3}}>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...heading(),flex:1,minWidth:r.phone?116:0}}>{tr("今日阅读")}</Text>
        <Button id="start-due" label={tr("到期复习")+"  "+l.stats().due} primary disabled={!l.stats().due} press={()=>r.startReview("due")}/>
        <Button id="start-weak" label={tr("薄弱卡片")+"  "+l.stats().weak} disabled={!l.stats().weak} press={()=>r.startReview("weak")}/>
      </View>
      <View style={{...row,paddingVertical:14,borderTopWidth:1,borderColor:palette().line}}>
        <Metric label={tr("阅读卡片")} value={String(today().cards)}/>
        <Metric label={tr("全文时长")} value={duration(today().seconds)}/>
        <Metric label={tr("复习次数")} value={String(today().reviews)}/>
        <Metric label={tr("全库掌握率")} value={progress().percent+"%"}/>
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...hint(),flex:1}}>{tr("已读 {0} · 已掌握 {1} · 共 {2} 张",progress().opened,progress().mastered,progress().total)}</Text>
        {next()?<Text style={hint()}>{next()}</Text>:null}
      </View>
      <View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingTop:14,flexWrap:"wrap"}}>
        <Text style={{...heading(),flex:1,minWidth:r.phone?116:0}}>{tr("学习趋势")}</Text>
        <Button id="stats-time" label={tr("全文时长")} primary={reading()} press={()=>reading.set(true)}/>
        <Button id="stats-count" label={tr("复习次数")} primary={!reading()} press={()=>reading.set(false)}/>
        <View style={{width:6}}/>
        {([7,30] as const).map(n=><Button id={"period-"+n} label={tr("{0} 天",n)} primary={l.period()===n}
          press={()=>{focus.set("");l.period.set(n);}}/>)}
      </View>
      <Text style={hint()}>{tr("活跃 {0} 天 · 打开 {1} 次 · {2} · 复习 {3} 次",l.summary().active,l.summary().opens,duration(l.summary().seconds),l.summary().reviews)}</Text>
      <View style={{...row,gap:r.phone?1:3,height:windowSize().height<620?96:182,alignItems:"flex-end"}}>
        {l.history().map(d=><View role="button" testID={"day-"+d.day}
          tooltip={<Tip label={d.day+" · "+duration(d.seconds)+" · "+tr("复习 {0} 次",d.reviews)}/>}
          onPress={()=>focus.set(d.day)}
          style={{flex:1,height:windowSize().height<620?96:182,alignItems:"center",justifyContent:"flex-end",cursor:"pointer",borderRadius:5,backgroundColor:selected().day===d.day?palette().side:palette().surface}}
          hoverStyle={{backgroundColor:palette().hover}}>
          <View style={{width:"80%",maxWidth:60,borderRadius:4,height:Math.max(3,(windowSize().height<620?90:172)*(reading()?d.seconds:d.reviews)/peak()),
            backgroundColor:!(reading()?d.seconds:d.reviews)?palette().line:selected().day===d.day?palette().fill:palette().progress}}/>
        </View>)}
      </View>
      <View style={{...row,justifyContent:"space-between"}}>
        <Text style={hint()}>{l.history()[0].day.slice(5)}</Text>
        <Text style={{...hint(),color:palette().accent}}>{selected().day+"   ·   "+duration(selected().seconds)+"   ·   "+tr("复习 {0} 次",selected().reviews)}</Text>
        <Text style={hint()}>{today().day.slice(5)}</Text>
      </View>
      <View style={{...row,paddingVertical:12,borderTopWidth:1,borderColor:palette().line}}>
        {(["忘记了","有印象","已掌握"] as const).map((key,i)=><View style={{flex:1,gap:8}}>
          <Text style={{...hint(),color:palette().ink}}>{tr(key)+"   "+l.summary().ratings[i]}</Text>
          <View style={{height:5,backgroundColor:palette().line,borderRadius:3}}>
            <View style={{height:5,borderRadius:3,width:`${100*l.summary().ratings[i]/Math.max(l.summary().reviews,1)}%`,
              backgroundColor:[palette().warning,palette().muted,palette().accent][i]}}/>
          </View>
        </View>)}
      </View>
      <Text style={hint()}>{tr("累计打开 {0} 次 · {1} 分钟",l.stats().totals[0],Math.floor(l.stats().totals[1]/60))}</Text>
      <Text style={hint()}>{tr("按本地日期统计，时长仅计入前台全文阅读。进度不含隐藏和归档卡片。")}</Text>
    </View>
  </Scroll>;
}
