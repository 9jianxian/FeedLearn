import { PanResponder,reduceMotion,signal,Scroll,Text,View,windowSize } from "nsh";
import { Popover } from "nsh/base";
import { MarkdownBody } from "../desktop/features/reader/MarkdownBody";
import { NoteText } from "../desktop/features/reader/NoteText";
import { PdfText } from "../desktop/features/reader/PdfText";
import { DetailPanel } from "../desktop/features/reader/DetailPanel";
import { CardTags } from "../desktop/features/study/Tags";
import { CardNotes } from "../desktop/features/study/CardNotes";
import { scopes,type ReviewScope } from "../desktop/features/study/learning";
import { tr } from "../desktop/features/i18n";
import { palette as c,focusRing,ReadingProgress,small } from "../desktop/Ui";
import { Icon,type Glyph } from "../shared/Art";
import { t,type Phone,type Props } from "./reader";

import {Action,center,inset,Line,Marker,row,Tray} from "./MobileUi";
import {FontChoices} from "./Typography";

const regular=()=>false;
const short=()=>windowSize().height<520;
const filters=[
  ["feed","全部","stream"],["favorite","收藏","bookmark"],["later","稍后再看","clock"],
  ["notes","本地笔记","book"],["articles","订阅文章","rss"],["mixed","混合阅读","shuffle"],
  ["history","阅读历史","history"],["mastered","已掌握","check"],["dismissed","已隐藏","hide"],
] as const;
const scopeIcons:Record<ReviewScope,Glyph>={all:"review",due:"clock",weak:"history",fresh:"book",favorites:"bookmark"};

export function RangePicker(props:Props){
  const p=props.p;
  const r=p.r,learning=r.study.learning;
  const review=()=>p.tab()==="review";
  const label=()=>review()?tr(scopes[learning.scope()]):r.mode()==="file"?t("顺序阅读","In order"):
    r.mode()==="feed"?t("全部卡片","All cards"):tr(filters.find(([key])=>r.mode()===key)?.[1]??"全部");
  return <View style={{...row,flex:1}}>
    <View testID={review()?"review-range":"more-filters"} role="button" accessibilityLabel={label()}
      onPress={()=>p.sheet.set(review()?"scopes":"filters")} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.6}}
      style={{...row,minHeight:48,gap:4,flexShrink:1}}>
      <Text style={{color:c().ink,fontSize:17,fontWeight:"600",numberOfLines:1,flexShrink:1}}>{label()}</Text>
      <Icon name="down" color={c().muted} size={16}/>
    </View>
    <View style={{flex:1}}/>
    {!review()?r.mode()==="file"?<Action id="sequence" icon="book" label={t("本篇目录","Contents")} press={()=>p.chapters(r.source())}/>:
      <Action id="shuffle" icon="shuffle" label={tr("随机浏览")} active={!!r.shuffled()} press={r.shuffle}/>:null}
    <Tray p={p} kind="filters" title={t("阅读范围","Read from")}>
      {filters.map(([id,name,icon])=><Line id={"filter-"+id} icon={icon} label={tr(name)}
        active={id===r.mode()} choice press={()=>p.choose(id)}/>)}
    </Tray>
    <Tray p={p} kind="scopes" title={t("回顾范围","Review scope")}>
      {(Object.keys(scopes) as ReviewScope[]).map(id=><Line id={"scope-"+id} icon={scopeIcons[id]}
        label={tr(scopes[id])} active={id===learning.scope()} choice press={()=>p.review(id)}/>)}
    </Tray>
  </View>;
}

// Reserve the system back edges. Horizontal tables, images and code own their gestures.
function cardGesture(p:Phone,offset:(x:number)=>void){
  const r=p.r;

  const allowed=()=>p.tab()==="read"&&!p.sheet()&&!p.tasks.opened()&&!r.study.tagging()&&!r.overlay();
  const ownsSwipe=()=>r.pictures.active(r.current()?.id)||/(?:^|\n)\s*(?:~~~|```|\||[^\n]+\t)/.test(r.current()?.summary??"");
  let cancelled=false;
  const handlers=PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>g.numberActiveTouches===1 && g.x0>24 && g.x0<windowSize().width-24 &&
      Math.abs(g.dx)>16 && Math.abs(g.dx)>2*Math.abs(g.dy) && allowed(),
    onPanResponderGrant:()=>{cancelled=false;},
    onPanResponderMove:(_,g)=>{
      if(g.numberActiveTouches>1)cancelled=true;
      if(!reduceMotion())offset(cancelled?0:Math.max(-16,Math.min(16,g.dx/6)));
    },
    onPanResponderTerminate:()=>{cancelled=true;offset(0);},
    onPanResponderRelease:(_,g)=>{
      offset(0);
      if(cancelled||!allowed()||Math.abs(g.dx)<56||Math.abs(g.dx)<2*Math.abs(g.dy))return;
      r.move(g.dx<0?1:-1);
    },
  }).panHandlers;
  return {handlers,ownsSwipe};
}

function Summary(props:Props){
  const p=props.p;
  const r=p.r;
  // A new scroll surface starts each card at the top, independent of full-text progress.
  return <View style={{flex:1,overflow:"hidden"}}>
    {[r.current()?.id].map(()=><Scroll testID="excerpt" style={{flex:1}}>
      <View testID="excerpt-content">
        {r.pictures.active(r.current()?.id)?<MarkdownBody r={r} compact={regular} preview/>:
        r.current()?.rss||/\.txt$/i.test(r.current()?.name??"")?
          <Text style={{...r.appearance.type(false),color:c().body}}>{r.current()?.summary}</Text>:
        /\.pdf$/i.test(r.current()?.name??"")?<PdfText r={r} compact={regular} text={()=>r.pdfSummary()?.text??""}/>:
          <NoteText openWeb={r.openWeb} markdown={r.current()?.summary??""}
            styles={{root:{...r.appearance.type(false),color:c().body},paragraph:{marginBottom:8},
            listItem:{marginBottom:0},blockquote:{padding:12,backgroundColor:c().control,borderLeftWidth:3,borderLeftColor:c().accent}}}/>}
      </View>
      <View style={{height:p.tab()==="read"?76:8}}/>
    </Scroll>)}
  </View>;
}

function MenuItems(props:Props){
  const p=props.p;
  const r=p.r,s=r.study;
  const pick=(fn:()=>void)=>()=>{p.closeSheet();fn();};
  return <View>
    <Line id="favorite" icon="bookmark" choice active={r.current()?.favorite}
      label={r.current()?.favorite?tr("取消收藏"):tr("收藏")} press={pick(r.actions.f)}/>
    <Line id="later" icon="clock" choice active={r.current()?.later}
      label={r.current()?.later?tr("移出稍后再看"):tr("稍后再看")} press={pick(r.actions.l)}/>
    <Line id="memo" icon="memo" label={tr("批注")} hint={s.count()?String(s.count()):undefined}
      press={pick(()=>{r.openDetail();s.showDrawer();})}/>
    {p.tab()==="read"?<View>
      <Line id="mastered" choice icon="check" label={r.current()?.mastered?tr("取消掌握"):tr("掌握")} press={pick(r.actions.m)}/>
      <Line id="hidden" choice icon={r.current()?.dismissed?"restore":"hide"} label={r.current()?.dismissed?tr("恢复显示"):tr("隐藏")} press={pick(r.actions.h)}/>
    </View>:null}
    <Line id="card-font" icon="settings" label={t("阅读排版","Typography")} press={()=>p.sheet.set("font")}/>
  </View>;
}

function Dots(){
  return <View style={{...row,...center,width:48,height:48,gap:4}}>
    {[0,1,2].map(()=><View style={{width:4,height:4,borderRadius:2,backgroundColor:c().body}}/>)}
  </View>;
}

function FloatingTools(props:Props){
  const p=props.p,r=p.r;
  // Only a deliberate press starting on the separate button can enter full text.
  let x=0,y=0,moved=false;
  function track(px:number,py:number){
    if(Math.hypot(px-x,py-y)>8)moved=true;
  }
  return <View testID="floating-tools" style={{...row,position:"absolute",right:16,bottom:12,
    borderRadius:24,borderWidth:1,borderColor:c().line,backgroundColor:c().surface,boxShadow:"0 2px 8px #00000018"}}>
    <View testID="detail" role="button" accessibilityLabel={tr("阅读全文")} focusVisibleStyle={focusRing()}
      onTouchStartCapture={e=>{x=e.pageX;y=e.pageY;moved=e.touches.length!==1;}}
      onTouchMoveCapture={e=>track(e.pageX,e.pageY)} onTouchEndCapture={e=>track(e.pageX,e.pageY)}
      onTouchCancelCapture={()=>{moved=true;}}
      onPress={e=>{if(!moved||!e.clickCount)r.openDetail();}}
      pressedStyle={{opacity:0.6}} style={{...center,height:48,paddingLeft:16,paddingRight:12}}>
      <Text style={{color:c().accent,fontSize:16,fontWeight:"600"}}>{t("全文","Read")}</Text>
    </View>
    <View style={{height:20,width:1,backgroundColor:c().border}}/>
    <Popover open={p.sheet()==="actions"} placement="top" align="end" margin={12} offset={8}
      onOpenChange={e=>{if(e.open)p.sheet.set("actions");else if(p.sheet()==="actions")p.closeSheet();}}
      popupStyle={{backgroundColor:c().surface,borderWidth:1,borderColor:c().line,borderRadius:16,padding:8,boxShadow:"0 4px 16px #00000020"}}
      trigger={<View testID="card-more" role="button" accessibilityLabel={t("更多操作","More actions")}
        focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.5}}><Dots/></View>}>
      <View style={{width:224}}>
        <View testID="pager" style={{...row,justifyContent:"space-between",paddingHorizontal:8,borderBottomWidth:1,borderColor:c().line}}>
          <Action id="prev" icon="back" label={tr("上一张")} press={r.actions.up}/>
          <Text style={{...small(),fontVariant:"tabular-nums"}}>{r.index()+1+" / "+r.visible().length}</Text>
          <Action id="next" icon="arrow" label={tr("下一张")} press={r.actions.down}/>
        </View>
        <Scroll style={{maxHeight:Math.max(68,windowSize().height-280)}}><MenuItems p={p}/></Scroll>
      </View>
    </Popover>
  </View>;
}

function CardBody(props:Props){
  const p=props.p;
  const r=p.r;
  const offset=signal(0);
  const gesture=cardGesture(p,offset.set);
  const review=()=>p.tab()==="review";
  const recalling=()=>review()&&!p.revealed();
  const displayName=()=>r.current()?.rss?r.current()?.name.replace(/^RSS\/\d+\s*·\s*/,""):
    r.current()?.name.split(/[\\/]/).pop();
  const width=()=>windowSize().width-inset()*2;
  const cjk=()=>/^[\u3000-\u9fff，。、？！]+$/.test(r.readingTitle());
  const font=()=>{
    if(short())return 20;
    const base=windowSize().width<360?24:28;
    const fit=Math.floor((width()-2)/r.readingTitle().length);
    return cjk()&&fit>=base-3?Math.min(base,fit):base;
  };
  // Break at a natural pause when both phrases fit on their own line.
  const heading=()=>{
    const title=r.readingTitle(),limit=Math.floor(width()/font());
    const at=title.search(/[，。、？！]/)+1;
    return cjk()&&!short()&&title.length>limit&&at>=4&&at<=limit&&title.length-at<=limit
      ?title.slice(0,at)+"\n"+title.slice(at):title;
  };
  const titleWidth=()=>{
    const n=heading().length;
    return cjk()&&!heading().includes("\n")&&n*font()>width()&&n*font()<width()*1.45
      ?Math.ceil(n*0.55)*font()+4:undefined;
  };
  return <View style={{flex:1,paddingHorizontal:inset(),paddingTop:short()?0:12,backgroundColor:r.appearance.background()}}>
    <View style={{...row,gap:8}}>
      <View testID="source" role="button" accessibilityLabel={r.current()?.name} pressedStyle={{opacity:0.6}}
        style={{...row,flex:1,gap:8,minHeight:44}} onPress={()=>p.page.set("source")}>
        <Marker/>
        <Text style={{fontSize:14,color:c().muted,numberOfLines:1,flexShrink:1}}>{displayName()}</Text>
        <Icon name="right" size={14} color={c().muted}/>
      </View>
      <CardTags s={r.study}/>
      {!review()?<Text style={{...small(),fontVariant:"tabular-nums"}}>{r.index()+1+" / "+r.visible().length}</Text>:null}
      {review()&&!recalling()?<View testID="card-more" role="button" accessibilityLabel={t("更多操作","More actions")}
        onPress={()=>p.sheet.set("actions")} pressedStyle={{opacity:0.5}}><Dots/></View>:null}
    </View>
    <View {...gesture.ownsSwipe()?{}:gesture.handlers} testID="card-swipe"
      style={{flex:1,justifyContent:recalling()?"center":"flex-start",overflow:"hidden",
        transform:[{translateX:offset()}],transitionProperty:"transform",transitionDuration:offset()?0:140,transitionTimingFunction:"ease-out"}}>
      {recalling()?<Text style={{...small(),marginBottom:12}}>{r.recommendation()}</Text>:null}
      <View {...gesture.ownsSwipe()?gesture.handlers:{}} testID="swipe-heading">
        <Text testID="card-title" style={{fontSize:font(),lineHeight:short()?28:36,fontWeight:"600",maxWidth:titleWidth(),
          marginTop:short()?0:8,marginBottom:short()?4:20,numberOfLines:short()?1:3,color:c().ink}}>{heading()}</Text>
      </View>
      {recalling()?<Text style={{color:c().muted,fontSize:16,lineHeight:28}}>{t("先试着用自己的话讲一遍。","Try explaining it in your own words.")}</Text>:
        <Summary p={p}/>}
    </View>
    {review()&&!recalling()?<View style={{...row,gap:12}}>
      <View testID="detail" role="button" accessibilityLabel={tr("阅读全文")} onPress={r.openDetail}
        focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.6}} style={{...row,gap:8,minHeight:44}}>
        <Text style={{fontSize:15,fontWeight:"600",color:c().accent}}>{tr("阅读全文")}</Text>
        <Icon name="arrow" color={c().accent} size={16}/>
      </View>
    </View>:null}
    {review()?<Tray p={p} kind="actions" title={r.readingTitle()}><MenuItems p={p}/></Tray>:<FloatingTools p={p}/>}
    <FontChoices p={p}/>
  </View>;
}

export function Reading(props:Props){
  const p=props.p;
  const r=p.r,l=r.study.learning;
  const review=()=>p.tab()==="review";
  const done=()=>l.answered().size;
  const total=()=>r.visible().length;
  const complete=()=>review()&&done()>=total();
  return <View style={{flex:1,backgroundColor:r.appearance.background()}}>
    {review()?<View style={{gap:12,paddingHorizontal:inset(),paddingTop:8}}>
      <Text style={{...small(),fontVariant:"tabular-nums"}}>{t("本轮已完成 ","Reviewed ")+done()+" / "+total()}</Text>
      <ReadingProgress position={done()} total={total()}/>
    </View>:null}
    {!r.current()||complete()?<View style={{flex:1,...center,gap:16,padding:24}}>
      <Icon name={review()?"review":"book"} color={c().accent} size={32}/>
      <Text style={{color:c().ink,fontSize:22,fontWeight:"600"}}>{review()&&r.current()?tr("本轮已完成"):tr("这里还没有卡片")}</Text>
      {review()?<Action id="again" label={tr("综合回顾")} primary press={()=>p.review("all")}/>:
        r.mode()==="feed"?<Action id="empty-import" primary label={tr("导入文件")} press={()=>void r.pick()}/>:
        <Action id="return" label={tr("返回全部卡片")} press={()=>p.choose("feed")}/>}
    </View>:<View style={{flex:1}}>
      <CardBody p={p}/>
      {review()?<View style={{...row,gap:8,paddingHorizontal:16,paddingVertical:12}}>
        {p.revealed()?(["忘记了","有印象","已掌握"] as const).map((label,n)=>
          <Action id={"rate-"+n} label={tr(label)} expand press={()=>p.rate(n)}/>):
          <Action id="reveal" primary expand label={t("显示内容","Show answer")} press={()=>p.revealed.set(true)}/>}
      </View>:<ReadingProgress position={r.index()+1} total={total()}/>}
    </View>}
  </View>;
}

export function Full(props:Props){
  const p=props.p;
  const r=p.r,s=r.study;
  const chapters=()=>r.chapterIndex()>=0&&r.chapterList().length>1;
  return <View testID="full" style={{flex:1,width:"100%",alignSelf:"center",maxWidth:r.controls.width(),backgroundColor:r.appearance.background()}}>
    <View style={{flex:1,paddingHorizontal:inset(),paddingVertical:12,gap:12}}>
      {!r.controls.focus()?<View style={{...row,gap:8}}>
        <Text style={{flex:1,color:c().ink,fontSize:22,lineHeight:32,fontWeight:"600",numberOfLines:2}}>{r.readingTitle()}</Text>
        <CardTags s={s}/>
      </View>:null}
      <DetailPanel r={r} compact={regular}/>
    </View>
    <View style={{...row,justifyContent:"space-between",borderTopWidth:1,borderColor:c().line,paddingHorizontal:12,paddingVertical:4}}>
      <Action id="add-memo" icon="memo" label={tr("批注")+" "+s.marks().length} active={!!s.marks().length} press={s.showDrawer}/>
      {s.selection()?<View style={row}>
        <Action id="highlight" primary label={s.match()?tr("取消高亮"):tr("高亮")} press={()=>s.match()?s.unhighlight(s.match()!):s.annotate(true)}/>
        <Action id="clear-selection" icon="close" label={tr("取消选区")} press={()=>s.selection.set(null)}/>
      </View>:chapters()?<View style={{...row,gap:8}}>
        <Action id="prev-chapter" icon="back" label={tr("上一章")} disabled={r.chapterIndex()===0} press={()=>r.chapter(-1)}/>
        <Text style={{...small(),fontVariant:"tabular-nums"}}>{r.chapterIndex()+1+" / "+r.chapterList().length}</Text>
        <Action id="next-chapter" icon="arrow" label={tr("下一章")} disabled={r.chapterIndex()===r.chapterList().length-1} press={()=>r.chapter(1)}/>
      </View>:null}
      <Action id="focus" icon="focus" active={r.controls.focus()} label={r.controls.focus()?tr("退出专注"):tr("专注")} press={()=>r.controls.focus.set(!r.controls.focus())}/>
    </View>
    <FontChoices p={p}/>
    {s.drawer()?<View style={{position:"absolute",top:0,bottom:0,left:0,right:0}}><CardNotes s={s} phone/></View>:null}
  </View>;
}
