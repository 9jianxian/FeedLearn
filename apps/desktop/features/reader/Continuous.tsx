import {BookSidebar} from "./BookSidebar";
import {Related} from "./Related";
import { cleanup,computed,fontScale,keymap,Image,List,reduceMotion,Scroll,signal,Text,View,safeArea,keyboardFrame,windowSize,type ListRef } from "nsh";
import { Dialog } from "nsh/base";
import type {createReader} from "../../reader";
import { feedback,inlineRow as row,small,palette as c } from "../../Ui";
import {local as t} from "../i18n";
import {passages} from "./passages";
import {chapterTitles} from "./Chapters";
import {BookAction,BookNavigation,OriginalNoteAction} from "./BookBar";
import {bookLayout,type BookLayout,barStyle,columnStyle,bodyStyle,ColumnButton,SectionHeading,FocusLine} from "./BookLayout";
import {BookText} from "./BookText";
import {PlainText} from "./AnnotatedText";
import {PdfText} from "./PdfText";
import {PassageBar} from "../study/PassageBar";
import {CardNotes} from "../study/CardNotes";
import {Modes} from "./Modes";
import {readingSwipe} from "./readingSwipe";
import type {HorizontalEdges} from "./HorizontalBlock";

// The stream has its own cursor. Never navigate the underlying reading round.
export function Continuous(p:{r:ReturnType<typeof createReader>;layout?:BookLayout}){
  const r=p.r,original=r.original,physical=!!original.url(),chapters=r.chapterList();
  const total=physical?original.pages():chapters.length;
  const initial=physical?original.physical()-1:Math.max(0,r.chapterIndex());
  const dual=signal(false);
  const columns=()=>physical&&dual()&&windowSize().width>900?2:1;
  const pages=computed(()=>Array.from({length:Math.ceil(total/columns())},(_,i)=>i*columns()));
  const media=r.bookMedia(),hidden=signal(false);
  const layout=p.layout??bookLayout(r,r.viewKey());
  const {pin,measure,rail,closed,fold}=layout;
  const heading=chapterTitles(chapters);
  const at=signal(initial),zoom=signal(1),fit=signal(false);
  const cache=physical?original.pageCache():null;
  const name=r.current()?.name??"",markdown=/\.(md|markdown)$/i.test(name);
  const pageOf=(index:number)=>Number(/^PDF · 第 (\d+)/.exec(chapters[index]?.trail??"")?.[1]??1)-1;
  const chapter=computed(()=>{
    if(!physical)return at();
    let selected=0;
    for(let i=0;i<chapters.length&&pageOf(i)<=at();i++)selected=i;
    return selected;
  });
  let list:ListRef|undefined;
  const bounds=signal({width:Math.max(100,windowSize().width-32),height:windowSize().height-140});
  const file=name.split(/[\\/]/).pop()??name;
  const titleSize=()=>r.appearance.type(false).fontSize+1;
  const tight=()=>windowSize().width/Math.max(1,fontScale())<760;
  const scale=(value:number)=>zoom.set(Math.min(4,Math.max(1,value)));
  const heights=new Map<number,number>();
  let stopped=false,moved=false,seq=0;
  let restore:{index:number;pct:number}|undefined;
  function cardIndex(i:number){
    if(!physical)return i;
    let j=0;while(j+1<chapters.length&&pageOf(j+1)<=i)j++;return j;
  }
  // Fingerprint the paragraphs once while scrolling within the same chapter.
  let tracked:{id:number;anchors:ReturnType<typeof passages>}|undefined;
  function remember(i:number,offset:number){
    const card=chapters[cardIndex(i)];
    if(stopped||!card||i<0||i>=total)return;
    const pct=Math.max(0,Math.min(100,Math.round(offset*100/Math.max(1,heights.get(i)??1))));
    if(tracked?.id!==card.id)tracked={id:card.id,anchors:passages(card,physical?"":r.sectionText(card.id))};
    const hash=tracked.anchors.hash(pct,physical?Math.max(0,i-pageOf(cardIndex(i))):0);
    r.activity.rememberBook(chapters[0].id,card,hash,pct,physical?i+1:0);
  }
  const pastStart=signal(false);
  const threshold=(h:number)=>Math.min(h*0.48,bounds().height*0.26);
  function measurePosition(){
    r.study.dismissPassage();
    const token=++seq;
    void list?.measureScrollPosition().then(p=>{
      if(stopped||!p||token!==seq||restore)return;
      const i=p.index*columns();
      if(!moved&&i===initial&&p.offset<2)return;
      moved=true;
      pastStart.set(i===initial&&p.offset>bounds().height*0.35);
      if(physical){remember(i,p.offset);return;}
      // Read near the upper quarter. A short section keeps focus for its first half.
      const h=heights.get(i);
      const next=h!==undefined&&i+1<total&&h-p.offset<threshold(h);
      at.set(next?i+1:i);
      remember(at(),next?0:p.offset);
    }).catch(()=>{});
  }
  function place(index:number,h:number){
    heights.set(index,h);
    if(restore?.index!==index||!h)return;
    const pct=restore.pct;restore=undefined;
    // Never restore so close to the end that the next section takes focus on entry.
    const offset=physical||index===total-1?h*pct/100:Math.min(h*pct/100,Math.max(0,h-threshold(h)-2));
    list?.scrollToIndex({index:Math.floor(index/columns()),animated:false,viewOffset:-offset});
  }
  if(chapters.length&&!r.fromSearch())void r.activity.lastBook(chapters[0].id).then(point=>{
    if(stopped||moved||!point||physical!==!!point[3])return;
    const index=physical?point[3]-1:chapters.findIndex(c=>c.id===point[0]);
    const card=chapters[cardIndex(index)];
    if(index<0||index>=total||!card||card.id!==point[0])return;
    // A card opened deliberately in another chapter always starts at that chapter.
    if(card.id!==chapters[cardIndex(initial)]?.id)return;
    const pct=physical?point[2]:passages(card,r.sectionText(card.id)).locate(point[1],point[2]).pct;
    restore={index,pct};at.set(index);cache?.show(index+1,index+1);
    if(heights.has(index))place(index,heights.get(index)!);
    else list?.scrollToIndex({index:Math.floor(index/columns()),animated:false});
  });
  let tap:number|undefined;
  function imageTap(count:number){
    clearTimeout(tap);
    if(count===2)scale(zoom()>1?1:2);
    else if(r.phone)tap=setTimeout(()=>hidden.set(!hidden()),300);
  }
  function jump(i:number){
    if(!Number.isInteger(i)||i<0||i>=total)return;
    moved=true;restore=undefined;seq++;remember(i,0);
    pastStart.set(false);at.set(i);cache?.show(i+1,i+1);
    list?.scrollToIndex({index:Math.floor(i/columns()),animated:false,viewPosition:0});
  }
  function section(index=chapter()){
    const selected=chapters[index];
    if(!selected||stopped)return;
    r.sectionView();
    if(selected.id!==r.current()?.id)r.jumpChapter(selected);
  }
  const edges:HorizontalEdges={};
  const canReturn=()=>!physical&&r.continuous()&&!r.pictures.viewer.photo()&&!r.study.selection()&&!r.study.opened()&&!r.study.editing();
  const swipe=readingSwipe("book",edges,canReturn,()=>section(),r.phone);
  if(!physical)cleanup(keymap.bind({
    [r.controls.keys().left]:()=>{if(canReturn())section();}
  },{when:"notEditing"}));
  const selectChapter=(i:number)=>jump(physical?pageOf(i):i);
  const navigation=()=><BookNavigation r={r} physical={physical} at={at} total={total} chapter={chapter} pinned={pin}
    toggle={layout.toggle} jump={jump} select={selectChapter}/>;
  const back=()=><BookAction id="book-back" icon="back" label={r.phone||physical?t("返回","Back"):r.bookBackLabel()} phone={r.phone} compact={!r.phone&&tight()} press={r.closeBook}/>;
  const start=()=><BookAction id="book-return" icon="locate" label={t("回到起读处","Starting point")} phone={r.phone} compact={r.phone||tight()} press={()=>jump(initial)}/>;
  // The Android dialog host already positions its content below the status bar.
  const height=()=>r.phone?Math.max(156,windowSize().height-safeArea().top-Math.max(12,safeArea().bottom,keyboardFrame().height)):windowSize().height;
  const close=()=>{
    if(r.study.tools.popup())r.study.dismissPassage();
    else if(r.phone&&r.study.drawer())r.study.hideDrawer();
    else r.closeBook();
  };
  cache?.show(initial+1,initial+1);
  if(!r.phone)cleanup(keymap.bind({
    pageup:()=>jump(at()-columns()),pagedown:()=>jump(at()+columns()),
    "mod+=":()=>scale(zoom()*1.2),"mod+-":()=>scale(zoom()/1.2),"mod+0":()=>scale(1)
  },{when:"notEditing"}));
  cleanup(()=>{r.study.dismissPassage();r.study.hideDrawer();});
  cleanup(()=>{stopped=true;clearTimeout(tap);r.activity.flushBook();cache?.dispose();media.close();});
  return <Dialog animation="none" open={r.continuous()} onOpenChange={e=>{if(!e.open)close();}}
    style={{alignItems:"center",justifyContent:"center"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="book" onTouchStart={r.phone?undefined:()=>r.study.dismissPassage()} onAuxClick={e=>{if(e.button==="back")close();else if(e.button==="forward")r.navigateLink(e.button);}} style={{width:windowSize().width-safeArea().left-safeArea().right,maxWidth:physical?1100:undefined,height:height(),backgroundColor:r.appearance.background()}}>
      {!hidden()?<View style={barStyle(r.phone)}>
        <View style={{...row,flex:1,gap:r.phone?4:tight()?2:12}}>
          {!r.phone?back():null}
          {!r.phone&&!tight()?<View style={{width:1,height:16,backgroundColor:c().border}}/>:null}
          <Text style={{flexShrink:1,color:c().body,fontSize:14,fontWeight:"500",numberOfLines:1}}>{file}</Text>
          {!physical&&!/\.pdf$/i.test(name)?<OriginalNoteAction r={r} book/>:null}
        </View>
        {!r.phone?navigation():null}
        <View style={{...row,flex:r.phone?undefined:1,justifyContent:"flex-end",gap:6}}>
          {!r.phone&&(at()!==initial||pastStart())?start():null}
          {!r.phone&&windowSize().width>900?(physical?
            <BookAction id="book-dual" icon="book" label={dual()?t("单页","Single"):t("双页","Two pages")} press={()=>{const i=at();dual.set(!dual());scale(1);jump(i);}}/>:
            <ColumnButton layout={layout}/>):null}
          {physical?<BookAction id="book-fit" icon="fit" label={fit()?t("适宽","Fit width"):t("整页","Fit page")} press={()=>{fit.set(!fit());scale(1);}}/>:
            <Modes r={r} onSection={()=>section()}/>}
        </View>
      </View>:null}
      <View style={{flex:1,flexDirection:"row"}}>
      {pin()&&!r.phone?<BookSidebar cards={chapters} heading={heading} at={chapter} select={selectChapter}
        width={rail()} closed={closed()} fold={fold} resize={layout.resize}/>:null}
      <View {...physical?{}:swipe.handlers} style={{flex:1,overflow:"hidden",transitionProperty:"transform",
        transitionDuration:!r.phone||reduceMotion()||swipe.offset()?0:140,transform:[{translateX:swipe.offset()}]}} onLayout={e=>bounds.set(e.bounds.size)}
        onWheel={physical?e=>{if(e.modifiers.control)scale(zoom()*(e.delta.y>0?0.85:1.18));}:undefined}
        onPinch={physical?e=>scale(zoom()*(1+e.delta)):undefined}>
        <List testID="book-list" ref={node=>{list=node;}} each={pages()} onScroll={measurePosition} scrollEventThrottle={physical?160:48} keyExtractor={i=>String(i)} style={{flex:1}}
          estimatedItemSize={physical?Math.round(bounds().width/columns()/original.aspectRatio())+12:360}
          initialScrollIndex={initial} viewabilityConfig={physical?{viewAreaCoverageThreshold:0.34}:undefined} onViewableItemsChange={e=>{
            if(!physical)return;
            const items=e.viewableItems.map(v=>v.index*columns());
            if(!items.length)return;
            at.set(Math.min(...items));
            cache?.show(at()+1,Math.min(total,Math.max(...items)+columns()));
          }}>
          {index=>{
            const n=()=>index()+1;
            const img=()=>cache?.images().get(n());
            const other=()=>columns()===2&&n()<total?cache?.images().get(n()+1):undefined;
            const ratio=()=>img()?.ratio??original.aspectRatio();
            const width=()=>Math.max(1,(fit()?Math.min(bounds().width/columns(),(bounds().height-12)*ratio()):bounds().width/columns())*zoom());
            const card=()=>chapters[index()];
            const active=()=>at()===index();
            const body=computed(()=>physical?"":r.sectionText(card().id));
            return physical?<View onLayout={e=>place(index(),e.bounds.size.height)} style={{alignItems:"center",height:width()/Math.min(ratio(),other()?.ratio??ratio())+12,paddingBottom:12}}>
              <Scroll horizontal style={{width:"100%",flex:1}}>
                <View style={{width:Math.max(width()*columns(),bounds().width),flexDirection:"row",alignItems:"flex-start",justifyContent:"center"}} onPress={e=>imageTap(e.clickCount)}>
                  {img()?<Image testID={"book-image-"+n()} src={img()!.url} style={{width:width(),height:width()/ratio()}}/>:
                    <Text style={small()}>{cache?.failed().has(n())?t("无法显示第 "+n()+" 页","Cannot render page "+n()):String(n())}</Text>}
                  {other()?<Image testID={"book-image-"+(n()+1)} src={other()!.url} style={{width:width(),height:width()/other()!.ratio}}/>:null}
                </View>
              </Scroll>
            </View>:<View testID={"book-section-"+n()} onLayout={e=>place(index(),e.bounds.size.height)}
              style={{...columnStyle(r,measure()),minHeight:n()===total?bounds().height:undefined}}>
              <View accessibilityState={{selected:active()}}
                style={{...feedback,opacity:active()?1:0.82}}>
                {active()?<FocusLine id={"book-focus-"+n()} phone={r.phone}/>:null}
                <SectionHeading n={n()} open={()=>section(index())} file={file} trail={card().trail} title={card().title} heading={heading(index())} size={titleSize()} origin={index()===initial} active={active()} phone={!!r.phone}/>
                <View testID={"book-body-"+n()} onPress={r.phone?()=>{if(!r.study.selection()&&!r.study.drawer())hidden.set(!hidden());}:undefined} style={bodyStyle(r.phone)}>
                  {markdown?<BookText card={card()} text={body()} r={r} media={media} horizontal={r.phone?edges:undefined}/>:
                    /\.pdf$/i.test(name)?<PdfText r={r} bookCard={card()} compact={()=>false} text={body}/>:
                    <PlainText study={r.study} bookCard={card().id} block="plain" text={body()} style={{...r.appearance.type(false),color:c().body}}/>}
                  {n()===total?<Related r={r} card={card} body={body}/>:null}
                </View>
              </View>
            </View>;
          }}
        </List>
      {r.notice()&&!r.reversal()&&(!r.phone||!r.coverFeedback())?<View style={{position:"absolute",bottom:16,alignSelf:"center",maxWidth:"90%",pointerEvents:"none",
        paddingHorizontal:13,paddingVertical:8,borderRadius:7,borderWidth:1,borderColor:c().strongBorder,backgroundColor:c().surface}}>
        <Text style={{...small(),color:c().ink}}>{r.notice()}</Text>
      </View>:null}
      </View>
      </View>
      {r.phone&&!hidden()?<View style={{...row,paddingHorizontal:10,minHeight:56,paddingBottom:4,backgroundColor:c().surface,borderTopWidth:1,borderColor:c().line}}>
        {navigation()}
        <View style={{flex:1}}/>
        {(at()!==initial||pastStart())?start():null}
        {back()}
      </View>:null}
      {!physical?<PassageBar s={r.study} book/>:null}
      {!physical&&r.study.drawer()&&r.study.editing()?<CardNotes r={r} s={r.study} phone={r.phone} passageOnly={r.phone} height={r.phone?Math.min(460,Math.round(height()*.54)):undefined}/>:null}
    </View>
  </Dialog>;
}
