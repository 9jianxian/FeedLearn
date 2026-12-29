import {Pending} from "./NotePanel";
import {Footnotes} from "./Footnotes";
import {FootnoteList,splitFootnotes} from "./FootnoteList";
import {Related} from "./Related";
import {PdfNotice} from "./Modes";
import {Continuous} from "./Continuous";
import {chapterTitles} from "./Chapters";
import {readingSwipe} from "./readingSwipe";
import {type BookLayout,notePage,columnStyle,bodyStyle,SectionHeading,FocusLine} from "./BookLayout";
import {CardTags} from "../study/Tags";
import {passages} from "./passages";
import { displayTrail, tr,local as t } from "../i18n";
import { computed,signal, Text, View, Scroll } from "nsh";
import { MarkdownBody } from "./MarkdownBody";
import { PdfText } from "./PdfText";
import { PlainText } from "./AnnotatedText";
import { Icon } from "../../Art";
import { Button, HintView,focusRing, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

// Keep the nearest context on screen. Full source identity stays available on
// hover or tap, including a PDF's physical page range and duplicate file names.
function readingTrail(name:string,trail:string,title:string,phone:boolean){
  const path=name.split(/[\\/]/).filter(Boolean);
  const file=path.pop()||name;
  const stem=file.replace(/\.(md|markdown|txt)$/i,"");
  const parts=trail.split(" / ").map(x=>x.trim()).filter(x=>x&&x!==title&&x!==file&&x!==stem);
  const context=parts.pop();
  const folder=path.pop();
  const clean=(x?:string)=>x?.replace(/^\d+([.-]\d+)*[.\s_-]+/,"").trim();
  const parent=phone||clean(folder)===clean(stem)||clean(folder)===clean(context)?undefined:folder;
  return [parent,file,context].filter(Boolean).join("  /  ");
}

export function DetailPanel(p: { r: ReturnType<typeof createReader>; compact: () => boolean; layout?:BookLayout; bottomInset?:number }) {
  const r=p.r;
  const note=()=>notePage(r);
  const touch=r.phone?undefined:readingSwipe("section",{},r.canExpandSection,r.expandSection,false);
  const compact=()=>!note()&&p.compact();
  const heading=computed(()=>chapterTitles(note()?r.chapterList():[]));
  const file=()=>r.current()?.name.split(/[\\/]/).pop()??"";
  const percent=signal(0),scrollable=signal(false);
  const find=r.study.find;
  const meta=()=>["memo","quote","tag"].includes(r.hit()?.field??"");
  function findLabel(){
    const field=r.hit()?.field;
    if(meta()){
      const name=field==="memo"?t("批注","Note"):field==="quote"?t("摘录","Excerpt"):t("标签","Tag");
      return name+" · "+(r.hit()?.summary??"");
    }
    if(find.hits().length)return (field==="code"?t("代码 · ","Code · "):"")+(find.index()+1)+" / "+find.hits().length;
    return field==="chapter"?t("章节命中","Chapter match"):field==="title"||field==="source"?t("标题或来源命中","Title or source"):t("原文命中","Source text match");
  }
  let passage:ReturnType<typeof passages>|undefined,active=0;
  const initial=()=>r.fromSearch()||r.activity.target()!==null?0:r.position.y();
  let height=0,body=0,previous=r.position.y();
  let measured=0,width=0,layout="",lastHeight=0;
  function measureBody(w:number,h:number){
    const id=r.current()?.id??0;
    const type=r.appearance.type(compact());
    const key=[type.fontSize,type.lineHeight,type.fontFamily,r.appearance.margin(),r.appearance.value().paragraph].join("/");
    const extent=body-(lastHeight||height);
    const reflow=measured===id&&width>0&&(Math.abs(width-w)>1||key!==layout);
    const fraction=extent>0?Math.min(1,r.position.y()/extent):0;
    body=h;width=w;measured=id;layout=key;lastHeight=height;
    // Only reflow the current text. Search, explicit jumps and loaded images keep their own anchors.
    if(reflow&&height&&fraction>0&&!r.fromSearch()&&r.activity.target()===null&&!r.continuous()){
      previous=Math.round(Math.max(0,h-height)*fraction);
      r.position.scroll(previous);offset.set({y:previous});
    }
    progress(r.position.y());
  }
  function progress(y:number){
    if(!height||!body)return;
    scrollable.set(body>height);
    const target=r.activity.target();
    if(target!==null){
      r.activity.target.set(null);
      percent.set(target);
      r.position.scroll(Math.max(0,body-height)*target/100);
      offset.set({y:r.position.y()});
      return;
    }
    percent.set(body<=height?100:Math.min(100,Math.max(0,Math.round(100*y/(body-height)))));
  }
  const offset=signal({y:initial()});
  const showJoined = r.pdfDetail;
  const sourceLabel = () => r.current()?.rss?tr("订阅内容"):displayTrail(r.current())||tr("正文");
  const expandedPath=signal<number|null>(null);
  const fullSource=()=>[r.current()?.name,sourceLabel()===tr("正文")?"":sourceLabel()].filter(Boolean).join("   /   ");
  const briefSource=()=>r.current()?.rss?fullSource():readingTrail(r.current()?.name??"",sourceLabel()===tr("正文")?"":sourceLabel(),r.readingTitle(),r.phone);
  const pathOpen=()=>expandedPath()===r.current()?.id;
  const interactive=()=>r.phone&&briefSource()!==fullSource();
  function togglePath(){
    expandedPath.set(pathOpen()?null:r.current()!.id);
  }
  const quiet=()=>!r.fromSearch()&&!r.original.url()&&(r.barsHidden()||r.controls.focus());
  const pdfText = () => showJoined()?.text ?? r.body();
  const notes=splitFootnotes(r);
  return (
    <View {...touch?.handlers} style={{ flex: 1, gap: note()?0:compact() ? 8 : 12, overflow: "hidden" }}>
      {r.continuous()?r.sourceDoc()?<Continuous r={r} layout={p.layout} source={r.sourceDoc()!}/>:r.original.url()?<Continuous r={r} layout={p.layout} paper/>:<Continuous r={r} layout={p.layout}/>:null}
      {r.pdfReading()&&!r.continuous()?<PdfNotice r={r}/>:null}
      {!quiet()&&!note()?<View style={{...row,gap:r.phone?6:12}}>
      <HintView style={{...row,flex:1,gap:6,minHeight:r.phone&&interactive()?44:32,userSelect:"none",cursor:interactive()?"pointer":"default"}}
        role={interactive()?"button":undefined} testID="reading-source" focusVisibleStyle={focusRing()}
        hint={r.phone?undefined:(fullSource())}
        accessibilityLabel={fullSource()}
        onPress={interactive()?togglePath:undefined}>
        {!r.phone?<Icon name={r.current()?.rss?"rss":"file"} size={15} color={palette().faint}/>:null}
        <Text style={{...small(),lineHeight:20,flexShrink:1,numberOfLines:pathOpen()?undefined:r.phone?2:1}}>
          {pathOpen()?fullSource():briefSource()}
        </Text>
        <Pending s={r.study} id={r.study.readingId()}/>
        {interactive()?<Icon name={pathOpen()?"up":"down"} size={14} color={palette().muted}/>:null}
      </HintView>
      {r.missingPhoneNote()?<Button id="phone-relink" label={t("关联原件","Link file")} disabled={r.launching()} press={()=>void r.repairPhoneNote()}/>:null}
      {r.phoneOriginal()?<Button quiet id="external-note" label={t("外部打开","Open file")} press={()=>r.viewOriginal(r.current()!.name)}/>:null}
      {r.canOpenNote()?r.changedNote()===r.current()?.name?
        <Button id="preview-changed" label={t("原件已修改 · 预览更新","Review changes")} press={()=>r.refreshNote(r.current()!.name,r.current()!.id)}/>:
        <Button quiet id="open-note" label={r.missingNote()===r.current()?.name?t("重新关联原件…","Relink original…"):t("打开原始笔记","Open original note")} disabled={r.launching()} press={()=>r.openNote(r.missingNote()===r.current()?.name)}/>:null}
      {!r.original.url()?<Text testID="read-percent" style={{...small(),fontVariant:"tabular-nums",fontSize:12,color:palette().faint}}>{percent()+"%"}</Text>:null}</View>:null}
      {r.fromSearch()?<View style={{...row,gap:6,paddingHorizontal:note()?16:0}}>
        <Text testID="match-count" style={{...small(),flex:1,numberOfLines:meta()?2:1,color:palette().accent}}>{findLabel()}</Text>
        {meta()&&r.study.focus()?<Button id="matched-note" label={t("查看批注","Show note")} press={()=>r.study.showDrawer()}/>:null}
        {find.hits().length>1?<View style={{...row,gap:4}}>
          <Button id="match-prev" label={t("上一处","Previous")} press={()=>find.step(-1)}/>
          <Button id="match-next" label={t("下一处","Next")} press={()=>find.step(1)}/>
        </View>:null}
        <Button id="return-search" label={t("返回结果","Results")} press={r.close}/>
      </View>:null}
      {!quiet()&&r.accessIssue().name===r.current()?.name&&!r.original.span()?<View style={{...row,gap:8,paddingHorizontal:note()?16:0}}>
        <Text style={{...small(),color:palette().warning,flex:1}}>{r.accessIssue().message}</Text>
        <Button id="retry-note" label={t("重新检查","Check again")} press={()=>r.checkLinkState(r.current()!.name)}/>
      </View>:null}
      {r.feeds.article() ? (
        <View style={{ ...row, gap: 12 }}>
          <Text style={{ ...small(), flex: 1, userSelect: "text", numberOfLines: 2 }}>{r.feeds.article() ?? ""}</Text>
          <View testID="open-article" role="button" onPress={() => void r.feeds.openArticle()}
            style={{ ...box,userSelect:"none", paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: palette().control }}>
            <Text style={{ color: palette().accent, fontSize: 14 }}>{tr("浏览器打开原文 ↗")}</Text>
          </View>
        </View>
      ) : null}
      <Scroll testID="detail-scroll" style={{ flex: 1 }} contentOffset={offset()}
        scrollbarInset={{bottom:p.bottomInset??0}}
        onLayout={e=>{height=e.bounds.size.height;if(!lastHeight)lastHeight=height;progress(r.position.y());}}
        scrollEventThrottle={80} onScroll={e=>{
          r.pictures.zoomTip.set(null);
          const y=Math.max(0,e.offset.y);
          if(Math.abs(y-previous)>1&&!r.continuous())r.study.dismissPassage();
          if(r.appearance.value().hide&&Math.abs(y-previous)>10)r.hidden.set(y>previous&&y>52);
          previous=y;
          if(!r.fromSearch())r.position.scroll(y);
          progress(y);
          const card=r.current();
          if(card&&!r.fromSearch()&&height&&body){
            if(!passage||active!==card.id){passage=passages(card,r.body());active=card.id;}
            const hash=passage.hash(percent(),r.position.lastPage());
            r.position.bookmark(hash,percent());
            if(r.activity.share())r.activity.record(card,hash,percent());
          }
        }}>
        <View style={note()?columnStyle(r,p.layout?.measure()??800):{paddingBottom:32}} onLayout={e=>measureBody(e.bounds.size.width,e.bounds.size.height)}>
        <View>
        {note()?<FocusLine id="section-focus" phone={r.phone}/>:null}
        {note()?<SectionHeading source={()=>r.study.context.source(r.study.readingId())} file={file()}
          title={r.pdfReading()?r.readingTitle():r.current()?.title??""} heading={r.pdfReading()?r.readingTitle():heading()(r.chapterIndex())||r.readingTitle()}
          trail={r.pdfRange(showJoined())||r.current()?.trail||""} size={r.appearance.type(false).fontSize+1} origin={false} active phone={r.phone}
          tools={()=>quiet()?null:<View style={{...row,gap:6}}><Pending s={r.study} id={r.study.readingId()}/><CardTags s={r.study} compact/></View>}/>:
          r.controls.focus()||r.barsHidden()?<Text style={{fontSize:compact()?20:26,lineHeight:compact()?30:36,fontWeight:"600",color:palette().ink,marginBottom:16,userSelect:"text"}}>{r.readingTitle()}</Text>:null}
        <Footnotes.Provider value={notes}>
        <View testID="section-body" style={note()?bodyStyle(r.phone):{}}>
        {r.pictures.active(r.current()?.id) ? (
          <View style={{gap:12}}>
            <MarkdownBody r={r} compact={compact} />
            {showJoined() && pdfText().startsWith(r.body()) ? <PdfText r={r} compact={compact} block="continued" text={() => pdfText().slice(r.body().length)} /> : null}
          </View>
        ) :
        !r.current()?.rss && /\.txt$/i.test(r.current()?.name ?? "") ? (
          <PlainText study={r.study} block="plain" text={r.body()} style={{...r.appearance.type(compact()), ...r.appearance.paragraph(0), color: palette().body}}/>
        ) : !r.current()?.rss && /\.pdf$/i.test(r.current()?.name ?? "") ? (
          <PdfText r={r} compact={compact} text={pdfText} />
        ) : (
          <MarkdownBody r={r} compact={compact} />
        )}
        {r.current()&&notes.entries().size?<FootnoteList r={r} nav={notes} card={r.current()!}/>:null}
        </View>
        </Footnotes.Provider>
        </View>
        {!r.continuous()&&!r.controls.focus()&&!r.fromSearch()?<Related r={r} card={r.current} body={r.body}/>:null}
        </View>
        {/* Let the last paragraph scroll above the editor without counting the extra space as text. */}
        {p.bottomInset?<View style={{height:p.bottomInset}}/>:null}
      </Scroll>
      {quiet()||note()&&scrollable()&&percent()>0?<View style={{position:"absolute",bottom:0,right:0,paddingHorizontal:8,paddingVertical:4,borderRadius:6,backgroundColor:r.appearance.background()}}>
        <Text testID="read-percent" style={{...small(),fontVariant:"tabular-nums",fontSize:12}}>{percent()+"%"}</Text>
      </View>:null}
    </View>
  );
}
