import {Related} from "./Related";
import {Modes} from "./Modes";
import {Continuous} from "./Continuous";
import {chapterTitles} from "./Chapters";
import {readingSwipe} from "./readingSwipe";
import {type BookLayout,notePage,columnStyle,bodyStyle,SectionHeading,FocusLine} from "./BookLayout";
import {CardTags} from "../study/Tags";
import {passages} from "./passages";
import { displayTrail, tr,local as t } from "../i18n";
import { computed,signal,Image, Text, View, Scroll } from "nsh";
import { MarkdownBody } from "./MarkdownBody";
import { PdfText } from "./PdfText";
import { PlainText } from "./AnnotatedText";
import { Icon } from "../../Art";
import { Button, Tip,focusRing, inlineRow as row, small, box, palette } from "../../Ui";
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
  const percent=signal(0),scrollable=signal(false),expandedSource=signal<number|null>(null);
  const linked=()=>!!r.current()&&/\.pdf$/i.test(r.current()!.name)&&r.original.linked()&&!r.original.stored();
  const expanded=()=>linked()&&expandedSource()===r.current()?.id;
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
  const showJoined = () => !r.original.url() && r.showContinuation() ? r.pdfDetail() : null;
  const sourceLabel = () => {
    if (r.current()?.rss) return tr("订阅内容");
    const span = r.original.span();
    if (span && r.original.url()) return tr("PDF · 第 {0} 页", span.first + r.original.offset());
    return r.pdfRange(showJoined()) || displayTrail(r.current()) || tr("正文");
  };
  const expandedPath=signal<number|null>(null);
  const fullSource=()=>[r.current()?.name,sourceLabel()===tr("正文")?"":sourceLabel()].filter(Boolean).join("   /   ");
  const briefSource=()=>r.current()?.rss?fullSource():readingTrail(r.current()?.name??"",sourceLabel()===tr("正文")?"":sourceLabel(),r.readingTitle(),r.phone);
  const pathOpen=()=>expandedPath()===r.current()?.id;
  const interactive=()=>linked()||r.phone&&briefSource()!==fullSource();
  function togglePath(){
    if(linked())expandedSource.set(expanded()?null:r.current()!.id);
    else expandedPath.set(pathOpen()?null:r.current()!.id);
  }
  const quiet=()=>!r.fromSearch()&&!r.original.url()&&(r.barsHidden()||r.controls.focus());
  const pdfText = () => showJoined()?.text ?? r.body();
  return (
    <View {...touch?.handlers} style={{ flex: 1, gap: note()?0:compact() ? 8 : 12, overflow: "hidden" }}>
      {r.continuous()?<Continuous r={r} layout={p.layout}/>:null}
      {!quiet()&&!note()?<View style={{...row,gap:r.phone?6:12}}>
      <View style={{...row,flex:1,gap:6,minHeight:r.phone&&interactive()?44:32,cursor:interactive()?"pointer":"default"}}
        role={interactive()?"button":undefined} testID="reading-source" focusVisibleStyle={focusRing()}
        tooltip={r.phone?undefined:<Tip label={fullSource()}/>}
        accessibilityLabel={linked()?t("原件关联选项","Original file options")+" · "+fullSource():fullSource()}
        onPress={interactive()?togglePath:undefined}>
        {!r.phone?<Icon name={r.current()?.rss?"rss":"file"} size={15} color={palette().faint}/>:null}
        <Text style={{...small(),lineHeight:20,flexShrink:1,numberOfLines:pathOpen()||expanded()?undefined:r.phone?2:1}}>
          {expanded()||pathOpen()?fullSource():briefSource()}
        </Text>
        {interactive()?<Icon name={expanded()||pathOpen()?"up":"down"} size={14} color={palette().muted}/>:null}
      </View>
      {!r.phone?<Modes r={r}/>:null}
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
      {!r.current()?.rss && /\.pdf$/i.test(r.current()?.name ?? "") ? (
        <View style={{ gap: 6 }}>
          {!linked()||expanded()||(!r.original.url()&&r.pdfDetail())?<View style={{ ...row, flexWrap:r.phone?"wrap":"nowrap", gap: 8 }}>
            {!r.original.url()&&r.pdfDetail()?<Button id="pdf-continue" label={r.showContinuation()?tr("仅看本卡"):tr("显示续文")}
              press={()=>r.showContinuation.set(!r.showContinuation())}/>:null}
            {r.original.stored() ? <Text testID="pdf-copy-status" style={small()}>{tr("使用知识库中的 PDF 副本")}</Text> : r.original.linked()
              ? expanded()?<Button id="pdf-unlink" label={tr("取消关联")} press={() => {expandedSource.set(null);void r.original.unlink();}} disabled={r.original.busy()} />:null
              : <Button id="pdf-locate" label={tr("关联原件")} press={() => void r.original.open(true)} disabled={r.original.busy()} />}
            {!r.original.stored()&&(!linked()||expanded()) ? <Text style={{ ...small(), flex: 1 }}>{r.original.linked() ? (r.original.url() ? tr("正在显示原版排版") : tr("已关联原件")) : r.original.error()?"":t("选择本机 PDF，保留当前进度","Choose the PDF on this device. Progress is kept.")}</Text> : null}
          </View>:null}
          {r.original.url() && r.original.span() ? (
            <View style={{ ...row, flexWrap:r.phone?"wrap":"nowrap", gap: 10,backgroundColor:palette().raised,borderRadius:9,padding:4 }}>
              <Button id="pdf-prev-page" label={tr("上一页")} disabled={r.original.offset() === 0}
                press={() => void r.original.open(false, r.original.offset() - 1)} />
              <Text style={{...small(),fontVariant:"tabular-nums",color:palette().ink}}>{r.original.span()!.first+r.original.offset()+" / "+r.original.span()!.last}</Text>
              <Button id="pdf-next-page" label={tr("下一页")}
                disabled={r.original.offset() >= r.original.span()!.last - r.original.span()!.first}
                press={() => void r.original.open(false, r.original.offset() + 1)} />
              <Text style={{ ...small(), flex: 1, numberOfLines: 1, color: palette().ink }}>{r.readingTitle()}</Text>
            </View>
          ) : null}
          {r.original.error() ? <View style={{...row,gap:6}}>
            <Text style={{ ...small(), flex:1,color: palette().warning }}>{r.original.error()}</Text>
            <Button id="pdf-retry" label={t("重试","Retry")} disabled={r.original.busy()} press={()=>void r.original.open(false,undefined,true)}/>
            {r.original.linked()&&!r.original.stored()?<Button id="pdf-repair" label={t("重新关联…","Relink…")} disabled={r.original.busy()} press={()=>void r.original.open(true)}/>:null}
          </View> : null}
        </View>
      ) : null}
      {r.feeds.article() ? (
        <View style={{ ...row, gap: 12 }}>
          <Text style={{ ...small(), flex: 1, userSelect: "text", numberOfLines: 2 }}>{r.feeds.article() ?? ""}</Text>
          <View testID="open-article" role="button" onPress={() => void r.feeds.openArticle()}
            style={{ ...box, paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: palette().control }}>
            <Text style={{ color: palette().accent, fontSize: 14 }}>{tr("浏览器打开原文 ↗")}</Text>
          </View>
        </View>
      ) : null}
      {r.original.url() ? (
        <Scroll testID="pdf-sheet" style={{ flex: 1 }} scrollbarInset={{bottom:p.bottomInset??0}}>
          <View role="button" testID="pdf-zoom" accessibilityLabel={tr("放大")} style={{cursor:"pointer"}}
            onPress={()=>r.pictures.viewer.open({...r.original.size(),url:r.original.url(),title:r.readingTitle()})}>
          <Image testID="pdf-image" src={r.original.url()} style={{ width: "100%", aspectRatio: r.original.aspectRatio() }}
            onError={() => { r.original.clear(); r.original.error.set(tr("无法显示原页，请重新选择原件")); }} />
          </View>
          {p.bottomInset?<View style={{height:p.bottomInset}}/>:null}
        </Scroll>
      ) : (
      r.original.busy() ? <View style={{ flex: 1 }} /> :
      <Scroll testID="detail-scroll" style={{ flex: 1 }} contentOffset={offset()}
        scrollbarInset={{bottom:p.bottomInset??0}}
        onLayout={e=>{height=e.bounds.size.height;progress(r.position.y());}}
        scrollEventThrottle={80} onScroll={e=>{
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
        <View style={note()?columnStyle(r,p.layout?.measure()??800):{paddingBottom:32}} onLayout={e=>{body=e.bounds.size.height;progress(r.position.y());}}>
        <View>
        {note()?<FocusLine id="section-focus" phone={r.phone}/>:null}
        {note()?<SectionHeading file={file()} title={r.current()?.title??""} heading={heading()(r.chapterIndex())||r.readingTitle()}
          trail={r.current()?.trail??""} size={r.appearance.type(false).fontSize+1} origin={false} active phone={r.phone}
          tools={()=>quiet()?null:<CardTags s={r.study} compact/>}/>:
          r.controls.focus()||r.barsHidden()?<Text style={{fontSize:compact()?20:26,lineHeight:compact()?30:36,fontWeight:"600",color:palette().ink,marginBottom:16,userSelect:"text"}}>{r.readingTitle()}</Text>:null}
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
        </View>
        </View>
        {!r.continuous()&&!r.controls.focus()&&!r.fromSearch()?<Related r={r} card={r.current} body={r.body}/>:null}
        </View>
        {/* Let the last paragraph scroll above the editor without counting the extra space as text. */}
        {p.bottomInset?<View style={{height:p.bottomInset}}/>:null}
      </Scroll>
      )}
      {quiet()||note()&&scrollable()?<View style={{position:"absolute",bottom:0,right:0,paddingHorizontal:8,paddingVertical:4,borderRadius:6,backgroundColor:r.appearance.background()}}>
        <Text testID="read-percent" style={{...small(),fontVariant:"tabular-nums",fontSize:12}}>{percent()+"%"}</Text>
      </View>:null}
    </View>
  );
}
