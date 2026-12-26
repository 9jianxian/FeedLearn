import {Insights} from "../notes/Insights";
import { computed,Scroll,signal,Text,View,windowSize } from "nsh";
import { Button,feedback,focusRing,hint,row,palette,Tip } from "../../Ui";
import { tr, local as t } from "../i18n";
import type { createReader } from "../../reader";

function duration(seconds:number){
  return tr("{0} 分 {1} 秒",Math.floor(seconds/60),seconds%60);
}
function Metric(p:{label:string;value:string;ratio:number}){
  return <View style={{flex:1,minWidth:windowSize().width<520?"44%":0,gap:4}}>
    <Text style={hint()}>{p.label}</Text>
    <Text style={{color:palette().ink,fontVariant:"tabular-nums",fontSize:windowSize().width<840?18:24,fontWeight:"600"}}>{p.value}</Text>
    {p.ratio>=0?<View style={{height:4,borderRadius:2,backgroundColor:palette().border,marginTop:4}}>
      <View style={{height:4,borderRadius:2,width:`${Math.min(100,p.ratio*100)}%`,backgroundColor:palette().accent}}/>
    </View>:null}
  </View>;
}
export function Dashboard(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,l=r.study.learning;
  const a=r.appearance;
  const goals=signal(false),weak=signal(false),calendarOpen=signal(false);
  const focus=signal(""),reading=signal(true);
  const selected=computed(()=>l.month().find(d=>d.day===focus())??l.history()[l.period()-1]);
  const today=()=>l.history()[l.period()-1];
  const describe=(d:ReturnType<typeof today>)=>d.day+" · "+duration(d.seconds)+" · "+tr("复习 {0} 次",d.reviews);
  const dayLabel=()=> <Text style={{...hint(),fontVariant:"tabular-nums",color:palette().ink}}>{describe(selected())}</Text>;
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
  const narrow=()=>windowSize().width<520;
  const compressed=()=>!r.phone && windowSize().height<620;
  const chartHeight=()=>windowSize().height<620?112:narrow()?144:184;
  const heading=()=>({fontWeight:"600" as const,fontSize:compressed()?16:18,color:palette().ink});
  return <View style={{flex:1}}>{weak()?<Insights s={r.study} weak close={()=>weak.set(false)}/>:<Scroll style={{flex:1}} testID="stats-scroll" contentOffset={p.r.study.scroll.stats.start()} onScroll={p.r.study.scroll.stats.scroll}>
    <View style={{gap:compressed()?8:16,padding:4}}>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...heading(),flex:1,minWidth:narrow()?"100%":0}}>{tr("今日阅读")}</Text>
        <Button id="start-due" label={tr("到期复习")+"  "+l.stats().due} primary disabled={!l.stats().due} press={()=>r.startReview("due")}/>
        <Button id="start-weak" label={tr("薄弱卡片")+"  "+l.stats().weak} disabled={!l.stats().weak} press={()=>r.startReview("weak")}/>
      </View>
      <View style={{...row,flexWrap:"wrap",gap:16,padding:compressed()?10:16,borderRadius:12,backgroundColor:palette().side}}>
        <Metric label={tr("阅读卡片")} ratio={goals()?today().cards/a.value().readGoal:-1} value={String(today().cards)}/>
        <Metric label={tr("全文时长")} ratio={goals()?today().seconds/(a.value().timeGoal*60):-1} value={duration(today().seconds)}/>
        <Metric label={tr("复习次数")} ratio={goals()?today().reviews/a.value().reviewGoal:-1} value={String(today().reviews)}/>
        {goals()?<Metric label={tr("全库掌握率")} ratio={progress().percent/100} value={progress().percent+"%"}/>:null}
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...hint(),flex:1}}>{tr("已读 {0} · 已掌握 {1} · 共 {2} 张",progress().opened,progress().mastered,progress().total)}</Text>
        {next()?<Text style={hint()}>{next()}</Text>:null}
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...hint(),flexGrow:1,color:palette().ink}}>{!goals()?"":t("阅读 ","Read ")+today().cards+" / "+a.value().readGoal+t("   复习 ","   Review ")+today().reviews+" / "+a.value().reviewGoal+t("   时长 ","   Time ")+Math.floor(today().seconds/60)+" / "+a.value().timeGoal+t(" 分"," min")}</Text>
        <Button id="daily-goals" label={t("每日目标","Daily goals")} selected={goals()} press={()=>goals.set(!goals())}/>
      </View>
      {goals()?<View style={{gap:8}}>
        {(["readGoal","reviewGoal","timeGoal"] as const).map((field,i)=><View style={{...row,flexWrap:"wrap"}}>
          <Text style={{...hint(),flexGrow:1}}>{i===2?t("全文时长（分钟）","Reading minutes"):i?tr("复习次数"):tr("阅读卡片")}</Text>
          {[-5,-1,1,5].map(n=><Button id={field+n} label={(n>0?"+":"")+n} disabled={a.busy()||a.value()[field]+n<1||a.value()[field]+n>999}
            press={()=>void a.change({[field]:a.value()[field]+n})}/>)}
        </View>)}
        {a.error()?<Text style={hint()}>{a.error()}</Text>:null}
      </View>:null}
      <View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingTop:compressed()?8:16,flexWrap:"wrap"}}>
        <Text style={{...heading(),flex:1,minWidth:narrow()?"100%":0}}>{tr("学习趋势")}</Text>
        <View style={{...row,gap:4}}>
          <Button id="stats-time" label={tr("全文时长")} selected={reading()} press={()=>reading.set(true)}/>
          <Button id="stats-count" label={tr("复习次数")} selected={!reading()} press={()=>reading.set(false)}/>
        </View>
        <View style={{...row,gap:4}}>
          {([7,30] as const).map(n=><Button id={"period-"+n} label={tr("{0} 天",n)} selected={l.period()===n}
            press={()=>{focus.set("");l.period.set(n);}}/>)}
        </View>
      </View>
      <Text style={hint()}>{tr("活跃 {0} 天 · 打开 {1} 次 · {2} · 复习 {3} 次",l.summary().active,l.summary().opens,duration(l.summary().seconds),l.summary().reviews)}</Text>
      {goals()?<Text style={hint()}>{(l.period()===7?t("周报","Week"):t("月报","Month"))+t("   三项目标均达成 ","   All goals met ")+l.history().filter(d=>d.cards>=a.value().readGoal&&d.reviews>=a.value().reviewGoal&&d.seconds>=a.value().timeGoal*60).length+" / "+l.period()+t(" 天   遗忘占比 "," days   Forgot ")+(l.summary().reviews?Math.round(l.summary().ratings[0]*100/l.summary().reviews)+"%":"—")}</Text>:null}
      <View style={{...row,gap:narrow()?2:4,height:chartHeight(),alignItems:"flex-end"}}>
        {(["0%","50%","100%"] as const).map(bottom=>
          <View style={{position:"absolute",bottom,left:0,right:0,height:1,backgroundColor:palette().line}}/> )}
        {l.history().map(d=><View role="button" testID={"day-"+d.day}
          tooltip={<Tip label={describe(d)}/>}
          onPress={()=>focus.set(d.day)} focusVisibleStyle={focusRing()} accessibilityState={{selected:selected().day===d.day}}
          accessibilityLabel={describe(d)}
          style={{...feedback,flex:1,height:chartHeight(),alignItems:"center",justifyContent:"flex-end",cursor:"pointer",borderRadius:4,backgroundColor:selected().day===d.day?palette().tint:"transparent"}}
          hoverStyle={{backgroundColor:palette().hover}}>
          <View style={{width:"64%",maxWidth:40,borderRadius:3,height:Math.max(2,(chartHeight()-8)*(reading()?d.seconds:d.reviews)/peak()),
            backgroundColor:!(reading()?d.seconds:d.reviews)?palette().border:selected().day===d.day?palette().accent:palette().progress}}/>
        </View>)}
      </View>
      <View style={{...row,justifyContent:"space-between",flexWrap:"wrap"}}>
        <Text style={hint()}>{l.history()[0].day.slice(5)}</Text>
        {!narrow()?dayLabel():null}
        <Text style={hint()}>{today().day.slice(5)}</Text>
      </View>
      {narrow()?dayLabel():null}
      <Button id="calendar-toggle" label={calendarOpen()?t("收起月历与评分","Hide calendar"):t("月历与评分明细","Calendar and ratings")} selected={calendarOpen()} press={()=>calendarOpen.set(!calendarOpen())}/>
      {calendarOpen()?<View style={{gap:12}}>
      <View style={{...row,paddingVertical:12,borderTopWidth:1,borderColor:palette().line}}>
        {(["忘记了","有印象","已掌握"] as const).map((key,i)=><View style={{flex:1,gap:8}}>
          <Text style={{...hint(),color:palette().ink}}>{tr(key)+"   "+l.summary().ratings[i]}</Text>
          <View style={{height:4,backgroundColor:palette().line,borderRadius:2}}>
            <View style={{height:4,borderRadius:2,width:`${100*l.summary().ratings[i]/Math.max(l.summary().reviews,1)}%`,
              backgroundColor:[palette().warning,palette().muted,palette().accent][i]}}/>
          </View>
        </View>)}
      </View>
      <View style={{...row,justifyContent:"space-between",flexWrap:"wrap"}}>
        <Text style={heading()}>{t("近 30 天","Last 30 days")}</Text>
        <Text style={hint()}>{t("颜色越深，阅读和复习越多","Darker means more activity")}</Text>
      </View>
      <View style={{gap:4}}>
        {[0,6,12,18,24].map(start=><View style={{...row,gap:4}}>
          {l.month().slice(start,start+6).map(d=><View role="button" testID={"heat-"+d.day}
            accessibilityLabel={describe(d)} accessibilityState={{selected:selected().day===d.day}}
            onPress={()=>focus.set(d.day)} focusVisibleStyle={focusRing()}
            style={{flex:1,height:40,alignItems:"center",justifyContent:"center",cursor:"pointer",borderRadius:5,
              borderWidth:2,borderColor:selected().day===d.day?palette().accent:"transparent",
              backgroundColor:d.cards+d.reviews>=10?palette().fill:d.cards+d.reviews>=4?palette().progress:d.cards+d.reviews?palette().tint:palette().control}}>
            <Text style={{fontSize:13,color:d.cards+d.reviews>=10?"#fff":d.cards+d.reviews>=4?"#102b21":d.cards+d.reviews?palette().ink:palette().muted}}>{d.day.slice(-2)}</Text>
          </View>)}
        </View>)}
      </View>
      </View>:null}
      <View testID="daily-report" style={{gap:6}}>
        <Text style={heading()}>{selected().day+"   "+t("学习日报","Daily report")}</Text>
        <Text style={{...hint(),color:palette().ink}}>{t("初读 ","First reads ")+(selected().fresh??0)+t(" 张 · 复习 "," · Reviewed ")+selected().reviews+t(" 次 · 评为掌握 "," · Rated learned ")+selected().ratings[2]+t(" 次","")}</Text>
        <Text style={hint()}>{tr("全文时长")+"  "+duration(selected().seconds)}</Text>
      </View>
      <Button id="weak-history" label={t("查看反复遗忘的卡片","Repeated misses")} press={()=>weak.set(true)}/>
      <Text style={hint()}>{tr("累计打开 {0} 次 · {1} 分钟",l.stats().totals[0],Math.floor(l.stats().totals[1]/60))}</Text>
      <Text style={hint()}>{tr("按本地日期统计，时长仅计入前台全文阅读。进度不含隐藏和归档卡片。")}</Text>
    </View>
  </Scroll>}</View>;
}
