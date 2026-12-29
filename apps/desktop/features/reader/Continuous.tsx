import {Pending} from "./NotePanel";
import {FootnotePage,Footnotes,footnoteNavigation} from "./Footnotes";
import {FootnoteList,splitFootnotes} from "./FootnoteList";
import {BookSidebar} from "./BookSidebar";
import {Related} from "./Related";
import { cleanup,computed,fontScale,keymap,Image,List,reduceMotion,Scroll,signal,Text,View,safeArea,keyboardFrame,windowSize,type ListRef } from "nsh";
import { Dialog, Input } from "nsh/base";
import type {createReader} from "../../reader";
import { clickable, feedback,inlineRow as row,small,palette as c } from "../../Ui";
import {local as t} from "../i18n";
import {passages} from "./passages";
import {chapterTitles} from "./Chapters";
import {BookAction,BookNavigation,OriginalNoteAction} from "./BookBar";
import {bookLayout,type BookLayout,barStyle,columnStyle,bodyStyle,ColumnButton,SectionHeading,FocusLine} from "./BookLayout";
import {BookText,OriginalText} from "./BookText";
import {PlainText} from "./AnnotatedText";
import {sourceMatches,type SourceView} from "./sourceView";
import {PassageBar} from "../study/PassageBar";
import {CardNotes} from "../study/CardNotes";
import {Modes,PdfNotice} from "./Modes";
import {pdfCardAt,pdfPages} from "./pdfFlow";
import {PaperTools,paperControls} from "./PdfTools";
import {PagePicker} from "./PagePicker";
import {readingSwipe} from "./readingSwipe";
import type {HorizontalEdges} from "./HorizontalBlock";

// The stream has its own cursor. Never navigate the underlying reading round.
export function Continuous(p:{r:ReturnType<typeof createReader>;layout?:BookLayout;paper?:boolean;source?:SourceView}){
  const r=p.r,original=r.original,physical=!!p.paper,pdf=r.pdfReading(),chapters=r.chapterList();
  const source=p.source,raw=physical||!!source;
  const total=physical?original.pages():source?.parts.length??chapters.length;
  const bookmarks=physical?original.chapters():[];
  const outline=source?source.outline.map((v,i)=>({...chapters[source.parts[v.index].owner],id:-i-1,title:v.title,trail:v.trail})):
    bookmarks.length?bookmarks.map(([page,,title],i)=>({...chapters[0],id:-i-1,title,trail:t("第 "+page+" 页","Page "+page)})):undefined;
  const book=r.study.context.book,previous=book.restore;
  book.restore=undefined;
  const resume=previous&&!raw?chapters.findIndex(c=>c.id===previous.id):-1;
  const initial=source?source.initial:physical?original.physical()-1:resume>=0?resume:Math.max(0,r.chapterIndex());
  book.cursor=!raw&&chapters[initial]?{id:chapters[initial].id,pct:resume>=0?previous!.pct:0}:undefined;
  const dual=signal(false);
  const columns=()=>physical&&!r.phone&&dual()&&windowSize().width>900?2:1;
  const pages=computed(()=>Array.from({length:Math.ceil(total/columns())},(_,i)=>i*columns()));
  const media=r.bookMedia(),hidden=signal(false);
  const layout=p.layout??bookLayout(r,r.viewKey());
  const {pin,measure,rail,closed,fold}=layout;
  const heading=outline?(i:number)=>outline[i]?.title??"":chapterTitles(chapters);
  const at=signal(initial);
  const cache=physical?original.pageCache():null;
  const name=r.current()?.name??"",markdown=/\.(md|markdown)$/i.test(name);
  const notes=source?footnoteNavigation(()=>source.footnotes,jump):markdown?splitFootnotes(r,chapters,jump):undefined;
  const pageOf=(i:number)=>(pdfPages(chapters[i]?.trail??"")?.first??1)-1;
  const paperStart=r.paperStart();
  // A bookmark may share its page with another section. Honor an explicit
  // contents selection until the user chooses a different one.
  const preferred=signal(paperStart?.index??r.chapterIndex());
  let list:ListRef|undefined;
  const bounds=signal({width:Math.max(100,windowSize().width-32),height:windowSize().height-140});
  const file=name.split(/[\\/]/).pop()??name;
  const titleSize=()=>r.appearance.type(false).fontSize+1;
  const tight=()=>windowSize().width/Math.max(1,fontScale())<760;
  const tools=paperControls(bounds,()=>list,columns,r.phone&&physical?()=>toText(true):undefined);
  const {scale,fit,zoom}=tools;
  if(physical&&!r.phone)tools.wake();
  const heights=new Map<number,number>();
  let stopped=false,moved=false,seq=0;
  let restore:{index:number;pct:number}|undefined=resume>=0?{index:resume,pct:previous!.pct}:undefined;
  let anchor:{index:number;pct:number}|undefined;
  const widths=new Map<number,string>();
  let cachedPage=-1,cachedPreference=-1,cachedIndex=-1;
  function cardIndex(i:number){
    if(source)return source.parts[i]?.owner??-1;
    if(!physical)return i;
    if(cachedPage!==i||cachedPreference!==preferred()){
      cachedPage=i;cachedPreference=preferred();
      cachedIndex=pdfCardAt(chapters,i+1,cachedPreference);
    }
    return cachedIndex;
  }
  const chapter=computed(()=>cardIndex(at()));
  const navIndex=computed(()=>{
    if(source)return source.parts[at()]?.nav??0;
    if(!bookmarks.length)return chapter();
    let selected=0;
    for(let i=0;i<bookmarks.length&&bookmarks[i][0]<=at()+1;i++)selected=i;
    return selected;
  });
  const key=r.sourcePosition();
  let sourcePct=source?.pct??0;
  if(source&&sourcePct)restore={index:initial,pct:sourcePct};
  // Fingerprint the paragraphs once while scrolling within the same chapter.
  let tracked:{id:number;anchors:ReturnType<typeof passages>}|undefined;
  function remember(i:number,offset:number){
    const index=cardIndex(i),card=chapters[index];
    if(stopped||!card||i<0||i>=total)return;
    const pct=Math.max(0,Math.min(100,Math.round(offset*100/Math.max(1,heights.get(i)??1))));
    if(source){sourcePct=pct;anchor={index:i,pct};return;}
    if(!physical&&heights.has(i)){anchor={index:i,pct};book.cursor={id:card.id,pct};}
    if(tracked?.id!==card.id)tracked={id:card.id,anchors:passages(card,physical?"":r.sectionText(card.id))};
    const hash=tracked.anchors.hash(pct,physical?Math.max(0,i-pageOf(index)):0);
    r.activity.rememberBook(chapters[0].id,card,hash,pct,physical?i+1:0);
  }
  const pastStart=signal(false);
  const threshold=(h:number)=>Math.min(h*0.48,bounds().height*0.26);
  function measurePosition(){
    r.pictures.zoomTip.set(null);
    if(!physical)media.measure();
    r.study.dismissPassage();
    const token=++seq;
    void list?.measureScrollPosition().then(p=>{
      if(stopped||!p||token!==seq||restore)return;
      const i=p.index*columns();
      if(!moved&&i===initial&&p.offset<2)return;
      moved=true;
      pastStart.set(i===initial&&p.offset>bounds().height*0.35);
      if(physical){
        const page=columns()===2&&at()===i+1?i+1:i;
        remember(page,p.offset);return;
      }
      // Read near the upper quarter. A short section keeps focus for its first half.
      const h=heights.get(i);
      const next=h!==undefined&&i+1<total&&h-p.offset<threshold(h);
      at.set(next?i+1:i);
      remember(at(),next?0:p.offset);
    }).catch(()=>{});
  }
  function placeText(index:number,w:number,h:number){
    const type=r.appearance.type(false);
    const key=[Math.round(w),type.fontSize,type.lineHeight,type.fontFamily,r.appearance.margin(),r.appearance.value().paragraph].join("/");
    if(!restore&&widths.has(index)&&widths.get(index)!==key&&anchor?.index===index&&at()===index&&!r.fromSearch()){
      seq++;restore=anchor;
    }
    widths.set(index,key);
    place(index,h);
  }
  function place(index:number,h:number){
    heights.set(index,h);
    if(restore?.index!==index||!h)return;
    const pct=restore.pct;if(!physical)anchor=restore;restore=undefined;
    // Never restore so close to the end that the next section takes focus on entry.
    const offset=physical||index===total-1?h*pct/100:Math.min(h*pct/100,Math.max(0,h-threshold(h)-2));
    list?.scrollToIndex({index:Math.floor(index/columns()),animated:false,viewOffset:-offset});
  }
  if(!source&&resume<0&&chapters.length&&!r.fromSearch()&&(!physical||paperStart?.resume))void r.activity.lastBook(chapters[0].id).then(point=>{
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
  if(pdf&&physical&&!paperStart?.resume&&!r.fromSearch())remember(initial,0);
  let tap:number|undefined,lastTap=0;
  function imageTap(count:number,point:{x:number;y:number}){
    clearTimeout(tap);
    const now=Date.now();
    if(count===2||r.phone&&now-lastTap<310){
      lastTap=0;
      if(fit()){fit.set(false);tools.reset(at());}else scale(zoom()>1?1:2,point);
    }else if(r.phone){
      lastTap=now;
      tap=setTimeout(()=>hidden.set(!hidden()),310);
    }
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
  const toText=(full:boolean)=>physical?r.textView(at()+1,preferred(),full):
    source?r.leaveSource(chapter(),full,sourcePct):section();
  const swipe=readingSwipe(!raw&&r.hasSource()?"middle":"book",edges,canReturn,
    step=>raw?toText(true):step>0?r.showSource():section(),r.phone);
  if(!physical)cleanup(keymap.bind({
    [r.controls.keys().left]:()=>{if(canReturn())toText(raw);}
  },{when:"notEditing"}));
  function selectChapter(i:number){
    if(source){jump(source.outline[i].index);return;}
    if(bookmarks.length){jump(bookmarks[i][0]-1);return;}
    if(physical)preferred.set(i);
    jump(physical?pageOf(i):i);
  }
  const modes=()=><Modes r={r} source={raw} onSection={()=>toText(false)} onFull={()=>toText(true)}/>;
  const finding=signal(false),query=signal("");
  const selected=signal(-1);
  const hits=computed(()=>sourceMatches(source?.parts??[],finding()?query():""));
  const match=computed(()=>hits().rows[selected()]);
  function find(step:number){
    const rows=hits().rows;
    if(!rows.length)return;
    const next=selected()<0?(step>0?0:rows.length-1):(selected()+step+rows.length)%rows.length;
    selected.set(next);jump(rows[next].index);
  }
  function anchorJump(value:string){
    let title=value.slice(1);
    try{title=decodeURIComponent(title);}catch{}
    const slug=(v:string)=>v.toLowerCase().trim().replace(/\s+/g,"-");
    const index=source?.parts.findIndex((p,i)=>p.anchor===title||source.outline[p.nav].index===i&&slug(source.outline[p.nav].title)===slug(title))??-1;
    if(index>=0)jump(index);
    return index>=0;
  }
  const navigation=()=><BookNavigation r={r} outline={outline} physical={physical} at={source?navIndex:at} total={source?.outline.length??total} chapter={navIndex} pinned={pin}
    toggle={layout.toggle} jump={source?selectChapter:jump} select={selectChapter}/>;
  const back=()=><BookAction id="book-back" icon="back" label={r.phone?t("返回","Back"):pdf?r.backLabel():r.bookBackLabel()} phone={r.phone} compact={r.phone||tight()} press={r.closeBook}/>;
  const start=()=><BookAction id="book-return" icon="locate" label={t("回到起读处","Starting point")} phone={r.phone} compact={r.phone||tight()} press={()=>{preferred.set(paperStart?.index??r.chapterIndex());jump(initial);}}/>;
  // The Android dialog host already positions its content below the status bar.
  const height=()=>r.phone?Math.max(156,windowSize().height-safeArea().top-Math.max(12,safeArea().bottom,keyboardFrame().height)):windowSize().height;
  const close=()=>{
    if(finding())finding.set(false);
    else if(r.study.context.panel())r.study.context.dismiss();
    else if(r.study.tools.popup())r.study.dismissPassage();
    else if(r.study.drawer())r.study.hideDrawer();
    else r.closeBook();
  };
  cache?.show(initial+1,initial+1);
  if(!r.phone)cleanup(keymap.bind({
    pageup:()=>jump(at()-columns()),pagedown:()=>jump(at()+columns()),
    "mod+=":()=>scale(zoom()*1.2),"mod+-":()=>scale(zoom()/1.2),"mod+0":()=>scale(1)
  },{when:"notEditing"}));
  cleanup(()=>{r.study.dismissPassage();r.study.hideDrawer();});
  cleanup(()=>{if(source)void r.prefs.setItem(key,JSON.stringify({index:at(),pct:sourcePct,revision:source.revision})).catch(()=>{});
    stopped=true;clearTimeout(tap);r.activity.flushBook();cache?.dispose();media.close();});
  return <Dialog animation="none" open={r.continuous()} onOpenChange={e=>{if(!e.open)close();}}
    style={{alignItems:"center",justifyContent:"center"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="book" onTouchStart={r.phone?undefined:()=>r.study.dismissPassage()} onAuxClick={e=>{if(e.button==="back")close();else if(e.button==="forward")r.navigateLink(e.button);}} style={{width:windowSize().width-safeArea().left-safeArea().right,height:height(),backgroundColor:r.appearance.background()}}>
      {!hidden()?<View style={barStyle(r.phone)}>
        <View style={{...row,flex:1,gap:r.phone?4:tight()?2:12}}>
          {back()}
          {!r.phone&&!tight()?<View style={{width:1,height:16,backgroundColor:c().border}}/>:null}
          <Text testID="book-source" onPress={()=>r.study.context.source(chapters[chapter()]?.id??r.study.readingId())} hoverStyle={{color:c().accent}} style={{...clickable,flexShrink:1,color:c().body,fontSize:14,fontWeight:"500",numberOfLines:1}}>{file}</Text>
          {!raw?<Pending s={r.study} id={chapters[chapter()]?.id??0}/>:null}
          {!physical&&!/\.pdf$/i.test(name)?<OriginalNoteAction r={r} book/>:null}
        </View>
        {!r.phone?navigation():null}
        <View style={{...row,flex:r.phone?undefined:1,justifyContent:"flex-end",gap:6}}>
          {(at()!==initial||pastStart())&&(!r.phone||!physical)?start():null}
          {source?<BookAction id="source-search" compact phone={r.phone} icon="search" label={t("查找","Find")} press={()=>finding.set(!finding())}/>:null}
          {r.phone&&total>1?<PagePicker physical={physical} total={total} at={at} jump={jump}/>:null}
          {physical&&!r.phone&&windowSize().width>900&&total>1?<View style={{...row,gap:0,padding:2,borderRadius:8,backgroundColor:c().raised}}>
            {[false,true].map(pair=><View testID={pair?"book-dual":"book-single"} role="button" accessibilityState={{selected:dual()===pair}}
              onPress={()=>{if(dual()!==pair){dual.set(pair);tools.reset(at());}}}
              style={{paddingHorizontal:10,height:30,borderRadius:6,justifyContent:"center",...clickable,backgroundColor:dual()===pair?c().tint:"transparent"}}>
              <Text style={{fontSize:13,color:dual()===pair?c().accent:c().muted}}>{pair?t("双页","Two pages"):t("单页","Single")}</Text>
            </View>)}
          </View>:null}
          {!physical&&!r.phone&&windowSize().width>900?<ColumnButton layout={layout}/>:null}
          {!r.phone?modes():null}
        </View>
      </View>:null}
      {finding()?<View style={{...row,gap:8,paddingHorizontal:12,paddingVertical:4,backgroundColor:c().surface}}>
        <Input testID="source-query" value={query()} placeholder={t("查找原文","Find in source")} onChange={e=>{selected.set(-1);query.set(e.value);}} onSubmit={()=>find(1)}
          style={{flex:1,height:36,paddingHorizontal:12,color:c().ink,backgroundColor:c().raised,borderRadius:8}}/>
        <Text style={small()}>{(selected()>=0?String(selected()+1)+" / ":"")+hits().rows.length}</Text>
        <BookAction id="source-prev" icon="back" compact label={t("上一处","Previous")} press={()=>find(-1)}/>
        <BookAction id="source-next" icon="arrow" compact label={t("下一处","Next")} press={()=>find(1)}/>
        <BookAction id="source-clear" icon="close" compact label={t("关闭","Close")} press={()=>finding.set(false)}/>
      </View>:null}
      {pdf&&!physical?<PdfNotice r={r}/>:null}
      <View style={{flex:1,flexDirection:"row"}}>
      {pin()&&!r.phone?<BookSidebar cards={outline??chapters} heading={heading} at={navIndex} select={selectChapter}
        width={rail()} closed={closed()} fold={fold} resize={layout.resize}/>:null}
      <View {...physical?r.phone?tools.handlers:{}:swipe.handlers} onMouseMove={physical&&!r.phone?tools.wake:undefined}
        style={{flex:1,backgroundColor:physical?c().side:undefined,overflow:"hidden",transitionProperty:"transform",
        transitionDuration:!r.phone||reduceMotion()||swipe.offset()?0:140,transform:[{translateX:swipe.offset()}]}} onLayout={e=>bounds.set(e.bounds.size)}
        onWheel={physical?e=>{if(e.modifiers.control)scale(zoom()*(e.delta.y>0?0.85:1.18),e.position);}:undefined}
        onPinch={physical&&!r.phone?e=>scale(zoom()*(1+e.delta),e.position):undefined}>
        <Footnotes.Provider value={notes}>
        <List testID="book-list" ref={node=>{list=node;}} each={pages()} onScroll={measurePosition} scrollEventThrottle={physical?160:48} keyExtractor={i=>String(i)} style={{flex:1}}
          estimatedItemSize={physical?Math.round(bounds().width/columns()/original.aspectRatio())+12:360}
          initialScrollIndex={initial} viewabilityConfig={physical?{viewAreaCoverageThreshold:0.34}:undefined} onViewableItemsChange={e=>{
            if(!physical){media.show(e.viewableItems.map(v=>source?-1-v.index:chapters[cardIndex(v.index)]?.id));return;}
            const items=e.viewableItems.map(v=>v.index*columns());
            if(!items.length)return;
            if(columns()===1||!items.includes(at()-at()%2))at.set(Math.min(...items));
            cache?.show(Math.min(...items)+1,Math.min(total,Math.max(...items)+columns()));
          }}>
          {index=>{
            const n=()=>index()+1;
            const img=()=>cache?.images().get(n());
            const other=()=>columns()===2&&n()<total?cache?.images().get(n()+1):undefined;
            const ratio=()=>img()?.ratio??original.aspectRatio();
            const width=()=>Math.max(1,(fit()?Math.min(bounds().width/columns(),(bounds().height-12)*ratio()):bounds().width/columns())*zoom());
            const missing=(page:number)=><View style={{width:width(),height:width()/ratio(),alignItems:"center",justifyContent:"center"}}>
              {cache?.failed().has(page)?<View role="button" testID={"retry-page-"+page} onPress={()=>cache?.retry(page)} style={{padding:14,backgroundColor:c().raised,borderRadius:10,...clickable}}>
                <Text style={{color:c().accent}}>{t("第 "+page+" 页加载失败，点击重试","Retry page "+page)}</Text>
              </View>:<Text style={small()}>{String(page)}</Text>}
            </View>;
            const card=()=>chapters[cardIndex(index())];
            const active=()=>at()===index();
            const body=computed(()=>physical?"":source?source.parts[index()].text:r.sectionText(card().id));
            return physical?<View onLayout={e=>place(index(),e.bounds.size.height)} style={{alignItems:"center",height:width()/Math.min(ratio(),other()?.ratio??ratio())+12,paddingBottom:12}}>
              <Scroll horizontal contentOffset={tools.pan()} onScroll={e=>{if(at()>=index()&&at()<index()+columns())tools.scroll(e.offset.x);}} style={{width:"100%",flex:1}}>
                <View style={{...clickable,width:Math.max(width()*columns(),bounds().width),flexDirection:"row",alignItems:"flex-start",justifyContent:"center"}} onPress={e=>imageTap(e.clickCount,e.position)}>
                  {img()?<Image testID={"book-image-"+n()} src={img()!.url} style={{width:width(),height:width()/ratio()}}/>:
                    missing(n())}
                  {other()?<Image testID={"book-image-"+(n()+1)} src={other()!.url} style={{width:width(),height:width()/other()!.ratio}}/>:columns()===2&&n()<total?missing(n()+1):null}
                </View>
              </Scroll>
            </View>:source?<View testID={"source-section-"+n()} onLayout={e=>placeText(index(),e.bounds.size.width,e.bounds.size.height)}
              style={{...columnStyle(r,measure()),paddingTop:index()===0?24:source.plain||source.parts[index()].footnote?0:12,paddingBottom:source.plain?0:8,
                minHeight:n()===total&&!source.parts[index()].footnote?bounds().height:undefined}}>
              <FootnotePage.Provider value={index()}>
              <OriginalText r={r} card={card()} media={media} horizontal={r.phone?edges:undefined} index={index()} document={source.parts[index()].document}
                footnote={source.parts[index()].footnote}
                anchor={anchorJump} matches={hits().ranges.get(index())} query={finding()?query().trim():""} chosen={match()?.index===index()?match()?.local:undefined}/>
              </FootnotePage.Provider>
            </View>:<View testID={"book-section-"+n()} onLayout={e=>placeText(index(),e.bounds.size.width,e.bounds.size.height)}
              style={{...columnStyle(r,measure()),minHeight:n()===total?bounds().height:undefined}}>
              <View accessibilityState={{selected:active()}}
                style={{...feedback,opacity:active()?1:0.82}}>
                {active()?<FocusLine id={"book-focus-"+n()} phone={r.phone}/>:null}
                <SectionHeading n={n()} open={()=>section(index())} file={file} trail={card().trail} title={card().title} heading={heading(index())} size={titleSize()} origin={index()===initial} active={active()} phone={!!r.phone}/>
                <View testID={"book-body-"+n()} onPress={r.phone?()=>{if(!r.study.selection()&&!r.study.drawer())hidden.set(!hidden());}:undefined} style={bodyStyle(r.phone)}>
                  {markdown||pdf?<FootnotePage.Provider value={index()}><BookText card={card()} text={body()} r={r} media={media} horizontal={r.phone?edges:undefined}/></FootnotePage.Provider>:
                    <PlainText study={r.study} bookCard={card().id} block="plain" text={body()} style={{...r.appearance.type(false),color:c().body}}/>}
                  {n()===total&&notes?<FootnoteList r={r} nav={notes} card={card()}/>:null}
                  {n()===total?<Related r={r} card={card} body={body}/>:null}
                </View>
              </View>
            </View>;
          }}
        </List>
        </Footnotes.Provider>
      {physical&&!r.phone&&tools.visible()?<PaperTools tools={tools} page={at()}/>:null}
      </View>
      </View>
      {r.phone&&!hidden()?<View style={{...row,paddingHorizontal:10,minHeight:56,paddingBottom:4,backgroundColor:c().surface,borderTopWidth:1,borderColor:c().line}}>
        <View style={{flex:1,alignItems:"flex-start"}}>{navigation()}</View>
        {modes()}
        <View style={{flex:1,alignItems:"flex-end"}}>
          {physical?<BookAction id="book-fit" phone compact icon="fit" label={fit()?t("适宽","Fit width"):t("整页","Fit page")} press={()=>tools.toggleFit(at())}/>:
          !raw?<BookAction id="book-memo" phone compact icon="memo" label={t("批注","Notes")} press={()=>{section();r.study.showDrawer();}}/>:null}
        </View>
      </View>:null}
      <PassageBar s={r.study} book reader={r}/>
      {!physical&&r.study.drawer()&&r.study.editing()?<CardNotes r={r} s={r.study} phone={r.phone} passageOnly={r.phone} height={r.phone?Math.min(460,Math.round(height()*.54)):undefined}/>:null}
    </View>
  </Dialog>;
}
