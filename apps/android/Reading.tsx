import {Pending} from "../desktop/features/reader/NotePanel";
import {PassageBar} from "../desktop/features/study/PassageBar";
import {PlainText} from "../desktop/features/reader/AnnotatedText";
import {Answers} from "../desktop/features/study/Answers";
import { contextLabel,displayExcerpt } from "../desktop/features/reader/rounds";
import { cleanup,signal,linkedSignal,effect,reduceMotion,Scroll,Text,View,safeArea,windowSize } from "nsh";
import { Popover,TextView } from "nsh/base";
import { MarkdownBody } from "../desktop/features/reader/MarkdownBody";
import { NoteText,noteDocument } from "../desktop/features/reader/NoteText";
import { PdfText } from "../desktop/features/reader/PdfText";
import {Modes} from "../desktop/features/reader/Modes";
import { DetailPanel } from "../desktop/features/reader/DetailPanel";
import {notePage} from "../desktop/features/reader/BookLayout";
import { CardTags } from "../desktop/features/study/Tags";
import { CardNotes,RelinkBar } from "../desktop/features/study/CardNotes";
import { scopes,type ReviewScope } from "../desktop/features/study/learning";
import { tr } from "../desktop/features/i18n";
import { palette as c,focusRing,ReadingProgress,small } from "../desktop/Ui";
import { Icon,type Glyph } from "../shared/Art";
import { t,type Props } from "./reader";

import {Action,center,inset,Line,Marker,row,Tray} from "./MobileUi";
import {draggable,readingGesture} from "./Gestures";
import {Chapters} from "../desktop/features/reader/Chapters";
import {FontChoices} from "./Typography";

const regular=()=>false;
const short=()=>windowSize().height-safeArea().top-safeArea().bottom<520;
const filters=[
  ["feed","全部","stream"],["favorite","收藏","bookmark"],["later","稍后再看","clock"],
  ["notes","本地笔记","book"],["articles","订阅文章","rss"],["mixed","混合阅读","shuffle"],
  ["history","阅读历史","history"],["mastered","已掌握","check"],["dismissed","已隐藏","hide"],
] as const;
const scopeIcons:Record<ReviewScope,Glyph>={all:"review",due:"clock",weak:"history",fresh:"book",favorites:"bookmark",covers:"memo"};

export function RangePicker(props:Props){
  const p=props.p;
  const r=p.r,learning=r.study.learning;
  const review=()=>p.tab()==="review";
  const label=()=>review()?tr(scopes[learning.scope()]):r.mode()==="file"?(r.shuffled()?t("本篇卡片","This document"):t("顺序阅读","In order")):
    r.scoped()?t("所选资料","Selection"):r.mode()==="feed"?t("全部卡片","All cards"):tr(filters.find(([key])=>r.mode()===key)?.[1]??"全部");
  return <View style={{...row,flex:1}}>
    <View testID={review()?"review-range":"more-filters"} role="button" accessibilityLabel={label()}
      onPress={()=>{if(review())r.checkCovers();p.sheet.set(review()?"scopes":"filters");}} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.6}}
      style={{...row,minHeight:48,gap:4,flexShrink:1}}>
      <Text style={{color:c().ink,fontSize:17,fontWeight:"600",numberOfLines:1,flexShrink:1}}>{label()}</Text>
      <Icon name="down" color={c().muted} size={16}/>
    </View>
    <View style={{flex:1}}/>
    <Tray p={p} kind="filters" title={t("阅读来源","Read from")}>
      {r.mode()==="file"?<Line id="document-contents" icon="book" label={t("本篇目录","Contents")}
        press={()=>{p.closeSheet();p.chapters(r.source());}}/>:null}
      {r.scoped()?<Line id="exit-selection" icon="restore" label={t("退出选读，回到原范围","Leave selection")} press={()=>{p.closeSheet();r.exitSelection();}}/>:null}
      <Line id="choose-scope" icon="library" label={t("从书架选择资料","Choose from shelf")} press={()=>{p.records.set(false);p.managing.set(false);p.navigate("library");r.openShelf();r.shelf.cancel();r.shelf.selecting.set(true);}}/>
      {r.delays().size?<Line id="restore-delay" icon="restore" label={t("恢复推迟的卡片","Restore snoozed cards")} press={()=>{p.closeSheet();r.snooze(0);}}/>:null}
      {r.shuffled()?<Line id="quality" icon="shuffle" label={r.normal()?t("减少目录和相似内容","Reduce repetitive cards"):t("恢复普通随机","Normal shuffle")} press={()=>{p.closeSheet();r.toggleQuality();}}/>:null}
      {r.skipped().size||r.muted().size?<Line id="restore-sources" icon="restore" label={t("恢复全部来源","Restore all sources")} press={()=>{p.closeSheet();r.tune("reset");}}/>:null}
      {filters.filter(([id])=>id!=="mastered"&&id!=="dismissed"&&(r.feeds.available()||id!=="articles"&&id!=="mixed")).map(([id,name,icon])=><Line id={"filter-"+id} icon={icon} label={tr(name)}
        active={id===r.mode()} choice press={()=>p.choose(id)}/>)}
    </Tray>
    <Tray p={p} kind="scopes" title={t("回顾范围","Review scope")}>
      {(Object.keys(scopes) as ReviewScope[]).filter(id=>id!=="covers"||r.hasCovers()).map(id=><Line id={"scope-"+id} icon={scopeIcons[id]}
        label={tr(scopes[id])} active={id===learning.scope()} choice press={()=>p.review(id)}/>)}
    </Tray>
  </View>;
}

function Summary(props:Props){
  const p=props.p;
  const r=p.r;
  const shown=()=>displayExcerpt(r.current()?.summary??"",r.readingTitle());
  const sourceOffset=()=>{
    const raw=r.current()?.summary??"",text=shown();
    return raw===text?0:Math.max(0,TextView.plainText(noteDocument(raw)).lastIndexOf(TextView.plainText(noteDocument(text))));
  };
  cleanup(()=>r.study.dismissPassage());
  // Return from full text to the same excerpt. Another card starts at its top.
  return <View style={{flex:1,overflow:"hidden"}}>
    {[r.current()?.id].map(id=><Scroll testID="excerpt" style={{flex:1}} contentOffset={{y:r.excerpt.id===id?r.excerpt.y:0}}
      scrollEventThrottle={60} onScroll={e=>{if(id&&id===r.current()?.id){if(Math.abs(r.excerpt.y-e.offset.y)>1)r.study.dismissPassage();r.excerpt.id=id;r.excerpt.y=Math.max(0,e.offset.y);}}}>
      <View testID="excerpt-content" style={{paddingTop:(r.current()?.summary.length??0)<140&&!short()?12:0}}>
        <Lead r={r}/>
        {r.contextual()?<Context r={r}/>:r.pictures.active(r.current()?.id)?<MarkdownBody r={r} compact={regular} preview/>:
        r.current()?.rss||/\.txt$/i.test(r.current()?.name??"")?
          <PlainText study={r.study} block={r.current()?.rss?"rss-0":"plain"} text={r.previewBody()} style={{...r.appearance.type(false),...r.appearance.paragraph(0),color:c().body}}/>:
        /\.pdf$/i.test(r.current()?.name??"")?<PdfText r={r} compact={regular} text={r.previewPdf}/>:
          <NoteText horizontal={r.horizontal} openWeb={r.openWeb} selectable study={r.study} sourceOffset={sourceOffset()} block="md-0" markdown={shown()}
            styles={{root:{...r.appearance.type(false),color:c().body},paragraph:r.appearance.paragraph(8),
            listItem:{marginBottom:0},blockquote:{padding:12,backgroundColor:c().control,borderLeftWidth:3,borderLeftColor:c().accent}}}/>}
        <Continuation r={r}/>
      </View>
      <View style={{height:p.tab()==="read"?(p.dock.anchor().fraction>0.92?68:20):8}}/>
    </Scroll>)}
    <PassageBar s={r.study} prepareNote={r.openDetail}/>
  </View>;
}

import {Context,Lead,Continuation} from "../desktop/features/reader/ReadingPaths";
function MenuItems(props:Props){
  const delay=signal(false),order=props.p.moreActions;
  const p=props.p;
  const r=p.r,s=r.study;
  const pick=(fn:()=>void)=>()=>{p.closeSheet();fn();};
  return <View>
    {!order()?<View>
    {p.tab()==="read"&&r.mode()!=="history"?<View testID="shuffle" role="switch" accessibilityLabel={t("随机阅读","Shuffle")}
      accessibilityState={{checked:!!r.shuffled()}} onPress={r.shuffle} pressedStyle={{backgroundColor:c().hover}}
      focusVisibleStyle={focusRing()} style={{...row,gap:12,paddingHorizontal:12,minHeight:48}}>
      <Icon name="shuffle" size={20} color={r.shuffled()?c().accent:c().muted}/>
      <Text style={{fontSize:16,color:c().ink,flex:1}}>{t("随机阅读","Shuffle")}</Text>
      <View testID={r.shuffled()?"shuffle-on":"shuffle-off"} style={{width:40,height:24,padding:4,borderRadius:12,
        backgroundColor:r.shuffled()?c().fill:c().border,alignItems:r.shuffled()?"flex-end":"flex-start"}}>
        <View style={{width:16,height:16,borderRadius:8,backgroundColor:r.shuffled()?"#ffffff":c().muted}}/>
      </View>
    </View>:null}
    {r.appearance.value().shortcut?<Line id="menu-detail" icon="book" label={r.chapterList().length>1?t("查看本节","Read section"):tr("阅读全文")} press={pick(r.openDetail)}/>:null}
    <Line id="favorite" icon="bookmark" choice active={r.current()?.favorite}
      label={r.current()?.favorite?tr("取消收藏"):tr("收藏")} press={pick(r.actions.f)}/>
    <Line id="later" icon="clock" choice active={r.current()?.later}
      label={r.mode()==="later"&&r.current()?.later?t("读完并移出","Done · remove"):r.current()?.later?tr("移出稍后再看"):tr("稍后再看")} press={pick(r.actions.l)}/>
    <Line id="memo" icon="memo" label={tr("批注")} hint={s.count()?String(s.count()):undefined}
      press={pick(()=>{r.openDetail();s.showDrawer();})}/>
    {p.tab()==="read"?<View>
      <Line id="order-tools" icon="settings" label={t("更多阅读操作","More reading tools")} press={()=>order.set(true)}/>
    </View>:<View>
      <Line id="copy-card" choice icon="book" label={t("复制卡片正文","Copy card text")} press={pick(()=>void r.copyCard())}/>
      <Line id="cite-card" choice icon="book" label={t("复制并附带出处","Copy with source")} press={pick(()=>r.study.context.chooseCopy(r.study.readingId()))}/>
      <Line id="card-font" icon="settings" label={t("阅读排版","Typography")} press={()=>p.sheet.set("font")}/>
    </View>}
    </View>:<View>
    {!r.current()?.rss&&r.chapterList().length>1?<Line id="read-context" icon="book" label={t("阅读整篇","Read document")} press={pick(r.openBook)}/>:null}
    {r.localRanges().map(v=><Line id={"range-"+v.kind} icon={v.kind==="chapter"?"book":"folder"} label={v.label} press={pick(v.run)}/>)}
    {!r.current()?.rss&&r.chapterList().length>1?<Line id="context" choice icon="file" label={r.contextual()?t("收起上下文","Hide context"):t("查看上下文","Show context")} press={pick(r.context)}/>:null}
      <Line id="copy-card" choice icon="book" label={t("复制卡片正文","Copy card text")} press={pick(()=>void r.copyCard())}/>
      <Line id="cite-card" choice icon="book" label={t("复制并附带出处","Copy with source")} press={pick(()=>r.study.context.chooseCopy(r.study.readingId()))}/>
      <Line id="card-font" icon="settings" label={t("阅读排版","Typography")} press={()=>p.sheet.set("font")}/>
      <View style={{height:1,marginHorizontal:16,backgroundColor:c().line}}/>
      <Line id="organize-card" icon="stream" label={tr("整理此卡")} press={pick(s.organize)}/>
      <Line id="mastered" choice icon="check" label={r.current()?.mastered?tr("取消掌握"):tr("掌握")} press={pick(r.actions.m)}/>
      {r.canTune()&&r.visible().length>1?<View>
        <Line id="snooze" icon="clock" label={t("推迟这张卡片","Snooze card")} press={()=>delay.set(!delay())}/>
        {delay()?<View style={{paddingLeft:16,backgroundColor:c().control}}>
          <Line id="delay-day" icon="clock" label={t("今天不再看","Until tomorrow")} press={pick(()=>r.snooze(1))}/>
          <Line id="delay-week" icon="clock" label={t("一周后","In a week")} press={pick(()=>r.snooze(7))}/>
          <Line id="delay-month" icon="clock" label={t("一个月后","In a month")} press={pick(()=>r.snooze(30))}/>
        </View>:null}
      </View>:null}
      {r.canTune()&&r.visible().some(v=>v.name!==r.current()?.name)?<Line id="skip-source" choice icon="arrow" label={t("本轮跳过这份资料","Skip source")} press={pick(()=>r.tune("skip"))}/>:null}
      {r.canTune()&&r.directory()?<Line id="skip-folder" choice icon="folder" label={t("本轮跳过文件夹","Skip folder")} press={pick(r.skipFolder)}/>:null}
      {r.canTune()&&r.shuffled()?<Line id="less-source" choice icon="down" label={t("少看这份资料","Show less")} press={pick(()=>r.tune("less"))}/>:null}
      <View style={{height:1,marginHorizontal:16,backgroundColor:c().line}}/>
      <Line id="reference-only" choice icon="file" label={r.referenceOnly().has(r.current()?.id??0)?t("恢复参与随机阅读","Include in shuffle"):t("不参与随机阅读","Skip in shuffle")} press={pick(()=>r.toggleReference())}/>
      <Line id="hidden" choice icon={r.current()?.dismissed?"restore":"hide"} label={r.current()?.dismissed?tr("恢复显示"):tr("隐藏")} press={pick(r.actions.h)}/>
    </View>}
  </View>;
}

function Dots(props:{rail?:boolean}){
  return <View style={{...row,...center,width:props.rail?36:48,height:48,gap:4}}>
    {[0,1,2].map(()=><View style={{width:4,height:4,borderRadius:2,backgroundColor:c().body}}/>)}
  </View>;
}

function FloatingTools(props:Props & {drag:ReturnType<typeof draggable>}){
  const p=props.p,r=p.r,d=props.drag;
  const shortcut=()=>r.appearance.value().shortcut;
  const title=()=>[r.pdfReading()&&r.chapterList().length>1?t("查看本节","Read section"):tr("阅读全文"),tr("收藏"),tr("稍后再看")][shortcut()];
  let held=false;
  function hold(){
    if(!d.canPress())return;
    held=true;
    [()=>p.sheet.set("font"),r.openDetail,r.actions.f][r.appearance.value().hold]();
  }
  const idle=linkedSignal(()=>{r.current()?.id;p.sheet();return false;});
  let timer:number|undefined;
  function wake(){held=false;idle.set(false);scheduleFade();}
  function scheduleFade(){
    clearTimeout(timer);
    timer=setTimeout(()=>idle.set(true),2600);
  }
  effect(()=>{r.current()?.id;p.sheet();scheduleFade();});
  cleanup(()=>clearTimeout(timer));
  return <View {...d.handlers} onTouchStartCapture={wake} testID="floating-tools" onLayout={e=>d.size.set(e.bounds.size)}
    style={{...row,opacity:p.sheet()?1:idle()?[1,0.94,0.85][r.appearance.value().fade]:1,
      transitionProperty:"opacity",transitionDuration:reduceMotion()?0:180,flexDirection:d.rail()?"column":"row",position:"absolute",left:d.position().x+d.margin(),top:d.position().y+8,
    borderRadius:d.rail()?18:22,
    borderWidth:1,borderColor:c().line,backgroundColor:c().surface+(p.sheet()?"ff":idle()?["ec","c9","94"][r.appearance.value().fade]:"ea"),boxShadow:"0 4px 14px #00000024"}}>
    <View testID="detail" role="button" hitSlop={d.rail()?{left:4,right:4}:undefined} accessibilityLabel={title()} onLongPress={hold} focusVisibleStyle={focusRing()}
      onPress={e=>{if(!held&&(d.canPress()||!e.clickCount))[r.openDetail,r.actions.f,r.actions.l][shortcut()]();}}
      pressedStyle={{opacity:0.6}} style={{...center,height:48,width:d.rail()?36:undefined,paddingLeft:d.rail()?0:16,paddingRight:d.rail()?0:12}}>
      {d.rail()?<Icon name={shortcut()===1?"bookmark":shortcut()===2?"clock":"book"} size={20} color={c().accent}/>:<Text style={{color:shortcut()===0&&(r.current()?.summary.length??0)<140?c().body:c().accent,fontSize:16,fontWeight:"600"}}>{[r.chapterList().length>1?t("本节","Section"):t("全文","Read"),tr("收藏"),t("稍后","Later")][shortcut()]}</Text>}
    </View>
    <View style={{height:d.rail()?1:20,width:d.rail()?20:1,backgroundColor:c().line}}/>
    <Popover open={p.sheet()==="actions"} placement={p.dock.anchor().fraction<0.5?"bottom":"top"} align={p.dock.anchor().right?"end":"start"} margin={12} offset={8}
      onOpenChange={e=>{if(e.open){if(d.canPress())p.sheet.set("actions");}else if(p.sheet()==="actions"){if(p.moreActions())p.moreActions.set(false);else p.closeSheet();}}}
      popupStyle={{backgroundColor:c().surface,borderWidth:1,borderColor:c().line,borderRadius:16,padding:8,boxShadow:"0 4px 16px #00000020"}}
      trigger={<View testID="card-more" role="button" accessibilityLabel={t("更多操作","More actions")}
        focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.5}}><Dots rail={d.rail()}/></View>}>
      <View style={{width:Math.min(windowSize().width-48,p.moreActions()?240:224)}}>
        {p.moreActions()?<View style={{...row,gap:8,borderBottomWidth:1,borderColor:c().line}}>
          <Action id="action-back" icon="back" label={tr("返回")} press={()=>p.moreActions.set(false)}/>
          <Text style={{fontSize:16,fontWeight:"600",color:c().ink}}>{t("更多阅读操作","Reading tools")}</Text>
        </View>:<View testID="pager" style={{...row,justifyContent:"space-between",paddingHorizontal:8,borderBottomWidth:1,borderColor:c().line}}>
          <Action id="prev" icon="back" label={tr("上一张")} press={r.actions.up}/>
          <Text style={{...small(),fontVariant:"tabular-nums"}}>{r.index()+1+" / "+r.visible().length}</Text>
          <Action id="next" icon="arrow" label={tr("下一张")} press={r.actions.down}/>
        </View>}
        {[p.moreActions()].map(()=> <Scroll style={{maxHeight:Math.max(86,windowSize().height-safeArea().top-safeArea().bottom-(short()?174:238))}}><MenuItems p={p}/></Scroll>)}
      </View>
    </Popover>
  </View>;
}

function CardBody(props:Props){
  const p=props.p;
  const r=p.r;
  const gesture=readingGesture(p),offset=gesture.offset,drag=draggable(p.dock);
  const review=()=>p.tab()==="review";
  const recalling=r.recalling;
  const displayName=()=>r.masked(contextLabel(r.current(),true));
  const padding=()=>inset()+r.appearance.margin();
  const width=()=>windowSize().width-safeArea().left-safeArea().right-2*padding();
  const cjk=()=>/^[\u3000-\u9fff，。、？！]+$/.test(r.readingTitle());
  const font=()=>{
    if(short())return 20;
    const base=windowSize().width<360?24:28;
    const fit=Math.floor((width()-2)/r.readingTitle().length);
    return cjk()&&fit>=base-3?Math.min(base,fit):base;
  };
  // Break at a natural pause when both phrases fit on their own line.
  const heading=()=>{
    const title=r.questionTitle(!recalling()),limit=Math.floor(width()/font());
    const at=title.search(/[，。、？！]/)+1;
    return cjk()&&!short()&&title.length>limit&&at>=4&&at<=limit&&title.length-at<=limit
      ?title.slice(0,at)+"\n"+title.slice(at):title;
  };
  const titleWidth=()=>{
    const n=heading().length;
    return cjk()&&!heading().includes("\n")&&n*font()>width()&&n*font()<width()*1.45
      ?Math.ceil(n*0.55)*font()+4:undefined;
  };
  return <View onLayout={e=>drag.area.set(e.bounds.size)} style={{flex:1,paddingTop:short()?0:12,backgroundColor:r.appearance.background()}}>
    <View style={{...row,gap:8,paddingHorizontal:padding()}}>
      <View testID="source" role="button" accessibilityLabel={r.masked(r.current()?.name??"")} pressedStyle={{opacity:0.6}}
        style={{...row,flex:1,gap:8,minHeight:44}} onPress={()=>p.page.set("source")}>
        <Marker/>
        <Text style={{fontSize:13,color:c().muted,numberOfLines:1,flexShrink:1}}>{displayName()}</Text>
        {!recalling()?<Pending s={r.study} id={r.study.readingId()}/>:null}
        <Icon name="right" size={14} color={c().muted}/>
      </View>
      {!recalling()?<CardTags s={r.study}/>:null}
      {!review()&&r.shuffled()?<Icon name="shuffle" color={c().accent} size={16}/>:null}
      {!review()?<Text style={{...small(),fontVariant:"tabular-nums"}}>{r.index()+1+" / "+r.visible().length}</Text>:null}
      {review()&&!recalling()?<View testID="card-more" role="button" accessibilityLabel={t("更多操作","More actions")}
        onPress={()=>p.sheet.set("actions")} pressedStyle={{opacity:0.5}}><Dots/></View>:null}
    </View>
    <View {...gesture.handlers} testID="card-swipe"
      style={{flex:1,paddingHorizontal:padding(),justifyContent:recalling()?"center":"flex-start",overflow:"hidden",
        transform:[{translateX:offset()}],transitionProperty:"transform",transitionDuration:offset()?0:140,transitionTimingFunction:"ease-out"}}>
      {recalling()?<Text style={{...small(),marginBottom:12}}>{r.recommendation()}</Text>:null}
      <View testID="swipe-heading">
        <Text testID="card-title" style={{fontSize:font(),lineHeight:short()?28:36,fontWeight:"600",maxWidth:titleWidth(),
          marginTop:short()?0:8,marginBottom:short()?4:20,numberOfLines:short()?1:3,color:c().ink}}>{heading()}</Text>
      </View>
      {review()&&r.prompts().missing.size&&!r.prompts().count?<Text style={small()}>{t("遮挡已失效，请在全文中重新选字","Select the changed text again")}</Text>:null}
      {review()&&r.prompts().count?<Answers r={r} shown={p.revealed} reveal={()=>p.revealed.set(true)}/>:recalling()?<Text style={{color:c().muted,fontSize:16,lineHeight:28}}>{t("先试着用自己的话讲一遍。","Try explaining it in your own words.")}</Text>:
        <Summary p={p}/>}
    </View>
    {review()?<Tray p={p} kind="actions" title={r.readingTitle()}><MenuItems p={p}/></Tray>:<FloatingTools p={p} drag={drag}/>}
    <FontChoices p={p}/>
  </View>;
}

export function Reading(props:Props&{onReviewHeight:(height:number)=>void}){
  const p=props.p;
  const r=p.r,l=r.study.learning;
  const review=()=>p.tab()==="review";
  const done=()=>l.answered().size;
  const total=()=>r.visible().length;
  const complete=()=>review()&&done()>=total();
  return <View style={{flex:1,backgroundColor:r.appearance.background()}}>
    {review()?<View style={{gap:12,paddingHorizontal:inset(),paddingTop:8}}>
      <View style={{...row,gap:8}}>
        <Text style={{flex:1,fontSize:14,fontWeight:"500",color:c().muted,fontVariant:"tabular-nums"}}>{t("本轮已完成 ","Reviewed ")+done()+" / "+total()}</Text>
        {total()>1&&!complete()?<Action id="skip-review" label={t("跳过","Skip")} press={()=>r.move(1)}/>:null}
      </View>
      <ReadingProgress position={done()} total={total()}/>
    </View>:null}
    {!r.current()||complete()?<View onLayout={()=>props.onReviewHeight(0)} style={{flex:1,...center,gap:16,padding:24}}>
      <Icon name={review()?"review":"book"} color={c().accent} size={32}/>
      <Text style={{color:c().ink,fontSize:22,fontWeight:"600"}}>{review()&&r.current()?tr("本轮已完成"):tr("这里还没有卡片")}</Text>
      {review()?<View style={{gap:8}}><Action id="review-resume" primary label={t("继续阅读","Resume reading")} press={()=>p.navigate("read")}/><Action id="again" label={t("再来一轮综合回顾","Review all again")} press={()=>p.review("all")}/></View>:
        r.mode()==="feed"&&!r.scoped()?<Action id="empty-import" primary label={tr("导入文件")} press={()=>p.sheet.set("import")}/>:
        <Action id="return" label={tr("返回全部卡片")} press={()=>p.choose("feed")}/>}
    </View>:<View style={{flex:1}}>
      <CardBody p={p}/>
      {review()?<View onLayout={e=>props.onReviewHeight(e.bounds.size.height)}
        style={{gap:10,paddingHorizontal:16,paddingTop:short()?4:8,paddingBottom:short()?4:12,width:"100%",maxWidth:640,alignSelf:"center"}}>
        {!r.recalling()?<View testID="detail" role="button" accessibilityLabel={r.pdfReading()&&r.chapterList().length>1?t("查看本节","Read section"):tr("阅读全文")} onPress={r.openDetail}
          focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.7}}
          style={{...row,...center,gap:8,minHeight:48,paddingHorizontal:12,borderRadius:8,backgroundColor:c().tint}}>
          <Icon name="book" color={c().accent} size={19}/>
          <Text style={{fontSize:16,fontWeight:"600",color:c().ink}}>{r.pdfReading()&&r.chapterList().length>1?t("查看本节","Read section"):tr("阅读全文")}</Text>
        </View>:null}
        <View style={{...row,gap:8}}>
        {!r.recalling()?(["忘记了","有印象","已掌握"] as const).map((label,n)=>
          <Action id={"rate-"+n} label={tr(label)} rating={n} when={r.reviewInterval(n)} expand press={()=>p.rate(n)}/>):
          <Action id="reveal" primary expand label={r.prompts().count?t("显示全部答案","Show all answers"):t("显示内容","Show answer")} press={()=>p.revealed.set(true)}/>}
        </View>
      </View>:<ReadingProgress position={r.index()+1} total={total()}/>}
    </View>}
  </View>;
}

export function Full(props:Props){
  const p=props.p;
  const r=p.r,s=r.study;
  const swipe=readingGesture(p,true);
  const chapters=()=>r.chapterIndex()>=0&&r.chapterList().length>1;
  // The shell already excludes the keyboard and system bars from this height.
  const available=signal(windowSize().height);
  const sheetHeight=()=>Math.round(Math.min(480,Math.max(available()*.5,Math.min(190,available()*.7))));
  return <View testID="full" onLayout={e=>available.set(e.bounds.size.height)}
    onPress={s.drawer()?undefined:r.barsHidden()?()=>r.hidden.set(false):r.appearance.value().hide?()=>{if(!s.selection()&&!p.sheet()&&!s.tagging())r.hidden.set(true);}:undefined} style={{flex:1,width:"100%",alignSelf:"center",maxWidth:r.controls.width()||Math.min(920,r.appearance.type(false).fontSize*40+48),backgroundColor:r.appearance.background()}}>
    <View {...swipe.handlers} testID="full-swipe" style={{flex:1,paddingHorizontal:notePage(r)?0:inset()+r.appearance.margin(),transitionProperty:"transform",transitionDuration:reduceMotion()||swipe.offset()?0:140,paddingVertical:notePage(r)?0:r.barsHidden()?4:12,gap:8,transform:[{translateX:swipe.offset()}]}}>
      {!notePage(r)&&!r.controls.focus()&&!r.barsHidden()?<View style={{...row,gap:8}}>
        <Text style={{flex:1,color:c().ink,fontSize:windowSize().width<390?21:24,lineHeight:32,fontWeight:"600",numberOfLines:2}}>{r.readingTitle()}</Text>
        <CardTags s={s}/>
      </View>:null}
      <DetailPanel r={r} compact={regular} bottomInset={s.drawer()?sheetHeight()+12:0}/>
    </View>
    {s.binding()?<RelinkBar s={s}/>:!r.barsHidden()&&!s.drawer()?<View style={{...row,justifyContent:"space-between",borderTopWidth:1,borderColor:c().line,paddingHorizontal:12,paddingVertical:4}}>
      <View style={{flex:1,alignItems:"flex-start"}}>{chapters()?<Chapters r={r}/>:null}</View>
      {!r.controls.focus()?<Modes r={r}/>:null}
      <View style={{...row,flex:1,justifyContent:"flex-end",gap:0}}>
      <Action id="add-memo" icon="memo" label={tr("批注")+(s.marks().length?" "+s.marks().length:"")} active={!!(s.marks().length||s.covers().length)} press={()=>{s.dismissPassage();s.showDrawer();}}/>
      <Action id="focus" icon="focus" active={r.controls.focus()} label={r.controls.focus()?tr("退出专注"):tr("专注")} press={()=>r.controls.focus.set(!r.controls.focus())}/>
      </View>
    </View>:null}
    {!r.continuous()?<PassageBar s={s} reader={r}/>:null}
    <FontChoices p={p}/>
    {!r.continuous()&&s.drawer()?<CardNotes r={r} s={s} phone height={sheetHeight()}/>:null}
  </View>;
}
