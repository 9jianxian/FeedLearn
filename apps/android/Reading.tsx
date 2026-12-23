import { Scroll,Text,View,windowSize } from "nsh";
import { MarkdownBody } from "../desktop/features/reader/MarkdownBody";
import { NoteText } from "../desktop/features/reader/NoteText";
import { PdfText } from "../desktop/features/reader/PdfText";
import { DetailPanel } from "../desktop/features/reader/DetailPanel";
import { ReadingTools } from "../desktop/features/reader/ReadingTools";
import { CardTags } from "../desktop/features/study/Tags";
import { CardNotes } from "../desktop/features/study/CardNotes";
import { scopes,type ReviewScope } from "../desktop/features/study/learning";
import { tr } from "../desktop/features/i18n";
import { palette as c,small } from "../desktop/Ui";
import { Icon,type Glyph } from "../shared/Art";
import { t,type Props } from "./reader";

export const row={flexDirection:"row",alignItems:"center"} as const;
export const center={alignItems:"center",justifyContent:"center"} as const;
export const compact=()=>true;
const regular=()=>false;
const short=()=>windowSize().height<520;
const meter=(ratio:number)=><View style={{height:3,borderRadius:2,backgroundColor:c().line}}>
  <View style={{width:(Math.min(100,Math.max(0,ratio*100))+"%") as `${number}%`,height:3,borderRadius:2,backgroundColor:c().progress}}/>
</View>;

export function Action(a:{id:string;label:string;press:()=>void;icon?:Glyph;primary?:boolean;active?:boolean;disabled?:boolean}){
  return <View role="button" accessibilityLabel={a.label} testID={a.id} onPress={()=>{if(!a.disabled)a.press();}}
    style={{...center,minWidth:44,minHeight:46,opacity:a.disabled?0.4:1}}>
    <View style={{...center,borderRadius:11,paddingHorizontal:a.icon?9:12,height:38,
      backgroundColor:a.primary?c().fill:a.active?c().tint:"transparent"}}>
      {a.icon?<Icon name={a.icon} color={a.active?c().accent:c().ink} size={20}/>:
        <Text style={{fontSize:15,fontWeight:"600",color:a.primary?"#ffffff":c().accent}}>{a.label}</Text>}
    </View>
  </View>;
}

function Summary(props:Props){
  const p=props.p;
  const r=p.r;
  return <View testID="excerpt" onPress={()=>{if(!r.pictures.active(r.current()?.id))r.openDetail();}} style={{flex:1,overflow:"hidden"}}>
    {r.pictures.active(r.current()?.id)?<MarkdownBody r={r} compact={regular} preview/>:
    r.current()?.rss||/\.txt$/i.test(r.current()?.name??"")?
      <Text style={{...r.appearance.type(false),color:c().body}}>{r.current()?.summary}</Text>:
    /\.pdf$/i.test(r.current()?.name??"")?<PdfText r={r} compact={regular} text={()=>r.pdfSummary()?.text??""}/>:
      <NoteText openWeb={r.openWeb} markdown={r.current()?.summary??""}
        styles={{root:{...r.appearance.type(false),color:c().body},paragraph:{marginBottom:10},
        listItem:{marginBottom:6},blockquote:{padding:9,backgroundColor:c().control,borderLeftWidth:3,borderLeftColor:c().accent}}}/>}
  </View>;
}

function Filters(props:Props){
  const p=props.p;
  const r=p.r;
  const filters=[["feed","全部"],["favorite","收藏"],["later","稍后再看"],["notes","本地笔记"],["articles","订阅文章"],
    ["mixed","混合阅读"],["history","阅读历史"],["mastered","已掌握"],["dismissed","已隐藏"]] as const;
  const main=()=>filters.slice(0,3);
  const extra=()=>filters.slice(3).find(([id])=>id===r.mode());
  return <View style={{paddingHorizontal:10,borderBottomWidth:1,borderColor:c().line}}>
    <View style={{...row,minHeight:46}}>
      <Scroll horizontal style={{flex:1}}>
        <View style={row}>{main().map(([id,label])=>
          <Action id={"filter-"+id} label={tr(label)} active={r.mode()===id} press={()=>p.choose(id)}/>)}
        </View>
      </Scroll>
      <Action id="more-filters" label={t("更多筛选","More filters")} icon={p.filters()?"up":"down"}
        active={!!extra()||p.filters()} press={()=>p.filters.set(!p.filters())}/>
      {r.mode()==="file"?<Action id="sequence" icon="book" label={t("本篇目录","Contents")} press={()=>p.chapters(r.source())}/>:
        <Action id="shuffle" icon="shuffle" label={tr("随机浏览")} active={!!r.shuffled()} press={r.shuffle}/>}
    </View>
    {p.filters()?<View style={{...row,flexWrap:"wrap",paddingBottom:8}}>
      {filters.slice(3).map(([id,label])=><Action id={"filter-"+id} label={tr(label)} active={r.mode()===id} press={()=>p.choose(id)}/>)}
    </View>:extra()?<View style={{...row,gap:6,paddingHorizontal:10,paddingBottom:8}}>
      <Text style={{...small(),color:c().accent,fontWeight:"600"}}>{tr(extra()![1])}</Text>
      <Text style={small()}>{String(r.visible().length)}</Text>
    </View>:null}
  </View>;
}

export function Reading(props:Props){
  const p=props.p;
  const r=p.r,study=r.study;
  const review=()=>p.tab()==="review";
  const complete=()=>study.learning.answered().size>=r.visible().length;
  return <View style={{flex:1}}>
    {review()?<View style={{height:50}}><Scroll horizontal><View style={row}>
      {(Object.keys(scopes) as ReviewScope[]).map(key=><Action id={"scope-"+key} active={study.learning.scope()===key}
        label={tr(scopes[key])} press={()=>p.review(key)}/>)}
    </View></Scroll></View>:<Filters p={p}/>}
    {review()?<View style={{...row,paddingHorizontal:16}}>
      <Text style={{...small(),flex:1}}>{t("本轮已完成 ","Reviewed ")+study.learning.answered().size+" / "+r.visible().length}</Text>
      <Action id="stats" icon="chart" label={tr("阅读统计")} press={()=>study.open("stats")}/>
    </View>:null}
    {review()?meter(study.learning.answered().size/Math.max(1,r.visible().length)):null}
    {!r.current()||review()&&complete()?<View style={{flex:1,...center,gap:15}}>
      <Icon name={review()?"review":"book"} color={c().accent} size={32}/>
      <Text style={{color:c().ink,fontSize:18}}>{review()&&r.current()?tr("本轮已完成"):tr("这里还没有卡片")}</Text>
      {review()?<Action id="again" label={tr("综合回顾")} press={()=>p.review("all")}/>:
        <Action id="return" label={tr("返回全部卡片")} press={()=>p.choose("feed")}/>}
    </View>:<View style={{flex:1,backgroundColor:r.appearance.background(),paddingHorizontal:16}}>
      {!short()?<View style={{...row,minHeight:48,gap:8}}>
        <View testID="source" role="button" style={{...row,flex:1,minHeight:46,gap:7}} onPress={()=>p.page.set("source")}>
          <Icon name={r.current()?.rss?"rss":"book"} color={c().accent} size={16}/>
          <Text style={{color:c().accent,fontSize:14,numberOfLines:1,flex:1}}>{r.current()?.name.split(/[\\/]/).pop()}</Text>
        </View>
        <CardTags s={study}/>
      </View>:null}
      <Text style={{fontSize:short()?19:24,fontWeight:"700",lineHeight:short()?25:32,color:c().ink,numberOfLines:short()?1:3,marginBottom:short()?3:12}}>{r.readingTitle()}</Text>
      {review()&&!p.revealed()?<View style={{flex:1,...center,gap:20}}>
        <Text style={small()}>{r.recommendation()}</Text>
        <Action id="reveal" primary label={t("显示内容","Show answer")} press={()=>p.revealed.set(true)}/>
      </View>:<View style={{flex:1}}>
        <Summary p={p}/>
        {!review()?meter((r.index()+1)/Math.max(1,r.visible().length)):null}
        <View style={{...row,justifyContent:"space-between",paddingVertical:short()?0:3}}>
          <Action id="detail" label={t("阅读全文","Read")+" →"} press={r.openDetail}/>
          <Action id="favorite" icon="bookmark" label={tr("收藏")} active={r.current()?.favorite} press={r.actions.f}/>
          <Action id="later" icon="clock" label={tr("稍后再看")} active={r.current()?.later} press={r.actions.l}/>
          <Action id="memo" icon="memo" label={tr("批注")} active={!!study.count()} press={()=>{r.openDetail();study.showDrawer();}}/>
        </View>
      </View>}
      {review()?p.revealed()?<View style={{...row,justifyContent:"space-between",paddingBottom:6}}>
        {(["忘记了","有印象","已掌握"] as const).map((label,n)=><Action id={"rate-"+n} label={tr(label)} primary={n===2} press={()=>p.rate(n)}/>)}
      </View>:null:<View style={{...row,borderTopWidth:1,borderColor:c().line,paddingVertical:4}}>
        <Action id="mastered" icon="check" active={r.current()?.mastered} label={tr("掌握")} press={r.actions.m}/>
        <Action id="hidden" icon="hide" active={r.current()?.dismissed} label={tr("隐藏")} press={r.actions.h}/>
        <Text style={{...small(),flex:1,textAlign:"center",numberOfLines:1}}>{r.index()+1+" / "+r.visible().length}</Text>
        <Action id="prev" icon="back" label={tr("上一张")} press={r.actions.up}/>
        <Action id="next" primary label={t("下一张","Next")} press={r.actions.down}/>
      </View>}
    </View>}
  </View>;
}

export function Full(props:Props){
  const p=props.p;
  const r=p.r;
  return <View testID="full" style={{flex:1,width:"100%",alignSelf:"center",maxWidth:r.controls.width(),backgroundColor:r.appearance.background()}}>
    <View style={{flex:1,paddingHorizontal:15,paddingVertical:10,gap:8}}>
      {!r.controls.focus()?<View style={{...row,gap:8}}>
        <Text style={{flex:1,color:c().ink,fontSize:21,fontWeight:"700",numberOfLines:2}}>{r.readingTitle()}</Text>
        <CardTags s={r.study}/>
      </View>:null}
      <DetailPanel r={r} compact={regular}/>
      <View style={{...row,justifyContent:"center",minHeight:46}}>
        <ReadingTools r={r} tight={compact}/>
      </View>
    </View>
    {r.study.drawer()?<View style={{position:"absolute",top:0,bottom:0,left:0,right:0}}><CardNotes s={r.study} phone/></View>:null}
  </View>;
}
