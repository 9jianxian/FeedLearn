import { contextLabel,displayExcerpt } from "./rounds";
import {Answers} from "../study/Answers";
import {Pending} from "./NotePanel";
import { CardTags } from "../study/Tags";
import { ReviewButtons,ReviewScopePicker } from "../study/ReviewTools";
import { MarkdownBody } from "./MarkdownBody";
import { PdfText } from "./PdfText";
import { pdfTrail, tr,local as t } from "../i18n";
import {Context,Lead,Continuation} from "./ReadingPaths";
import { Scroll,PanResponder,signal,reduceMotion,fontScale,Text, View, windowSize } from "nsh";
import {PlainText} from "./AnnotatedText";
import {TextView} from "nsh/base";
import { NoteText,noteDocument } from "./NoteText";
import { Icon, type Glyph } from "../../Art";
import { clickable, Button,IconButton,Tag, ReadingProgress, feedback, focusRing, inlineRow as row, small, box, palette, HintView } from "../../Ui";
import type { createReader } from "../../reader";

function Action(p: { label: string; icon: Glyph; active: boolean; onPress: () => void; id: string;keyHint:string;hint?:string }) {
  return (
    <HintView
      testID={p.id}
      role="button"
      accessibilityLabel={p.hint??p.label}
      hint={(p.hint??p.label)+"  ·  "+p.keyHint}
      onPress={p.onPress} accessibilityState={{selected:p.active}} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.72}}
      style={{
        ...row,
        ...clickable,
        ...feedback, gap: 8,
        borderRadius: 8,
        paddingHorizontal: windowSize().width < 850 ? 6 : 8,
        height: 36,
        backgroundColor: p.active ? palette().tint : palette().surface,
      }}
      hoverStyle={{ backgroundColor: palette().control }}
    >
      <Icon name={p.icon} color={p.active ? palette().accent : palette().muted} size={18} />
      {fontScale()<=1 && (windowSize().width>=880 && p.active || windowSize().width>=1030 && (p.id==="favorite"||p.id==="later"))?<Text style={{ fontSize: 14, color: p.active ? palette().accent : palette().body, fontWeight: "500" }}>{p.label}</Text>:null}
    </HintView>
  );
}

export function ReadingCard(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p;
  const shown=()=>displayExcerpt(r.current()?.summary??"",r.readingTitle());
  const sourceOffset=()=>{
    const raw=r.current()?.summary??"",text=shown();
    return raw===text?0:Math.max(0,TextView.plainText(noteDocument(raw)).lastIndexOf(TextView.plainText(noteDocument(text))));
  };
  const excerptWidth=()=>Math.min(840,r.appearance.type(compact()).fontSize*43);
  const shortText=()=>!!r.current()&&!r.current()?.rss&&!/\.pdf$/i.test(r.current()?.name??"")&&(r.current()?.summary.length??0)<160&&!/[|`!]/.test(r.current()?.summary??"");
  const offset=signal(0);
  const swipe=PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>!review()&&!r.study.selection()&&g.numberActiveTouches===1&&Math.abs(g.dx)>14&&Math.abs(g.dx)>1.6*Math.abs(g.dy),
    onPanResponderMove:(_,g)=>{if(!reduceMotion())offset.set(Math.min(160,Math.max(-160,g.dx*0.8)));},
    onPanResponderRelease:(_,g)=>{
      offset.set(0);
      if(Math.abs(g.dx)>48&&Math.abs(g.dx)>1.5*Math.abs(g.dy))r.move(g.dx<0?1:-1);
    },
    onPanResponderTerminate:()=>offset.set(0),
  }).panHandlers;
  const review=()=>r.mode()==="smart";
  const file=()=>r.masked(contextLabel(r.current(),compact()));
  const source=()=>{
    const c=r.current();
    if(!c)return "";
    if(c.rss)return c.name+"\n"+c.title;
    const page=/\.pdf$/i.test(c.name)?r.pdfRange(r.pdfSummary()):"";
    return [c.name,page,c.trail?pdfTrail(c.trail):"",c.title].filter((v,i,a)=>v&&a.indexOf(v)===i).join("\n");
  };
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor:r.appearance.background(),
      }}
      onWheel={(e) => r.wheel(e.delta.y)}
    >
      <View style={{ width: "100%", maxWidth: 1130, flex: 1 }}>
        {review()||r.scoped()||r.mode()==="mixed"||r.mode()==="mastered"||r.mode()==="dismissed"?<View
          style={{
            ...row,
            marginTop:compact()?4:8,paddingHorizontal:compact()?20:32,
            gap: compact() ? 8 : 12,
            height: compact() ? 24 : 32,
          }}
        >
          {r.mode()==="smart"?<ReviewScopePicker r={r}/>:null}
          {r.mode()==="mastered"||r.mode()==="dismissed"?
            <Text style={{fontSize:13,fontWeight:"500",color:palette().ink}}>{r.mode()==="mastered"?tr("已掌握"):tr("已隐藏")}</Text>:null}
          {r.mode()==="smart"?<Text style={{...small(),fontVariant:"tabular-nums"}}>{tr("已评 {0}",r.study.learning.answered().size)}</Text>:null}
          {r.scoped()?<Button id="exit-selection" label={t("退出选读","Leave selection")} press={r.exitSelection}/>:null}
          <View style={{flex:1}}/>
          {r.mode() === "mixed" ? (
            <View testID="edit-quota" role="button" onPress={r.editQuota} style={{ ...clickable, paddingVertical: 4 }}>
              <Text style={{ ...small(), color: palette().accent }}>{tr("来源配额")}</Text>
            </View>
          ) : null}
          {r.mode()==="smart"?<HintView testID="review-stats" role="button" onPress={()=>r.study.open("stats")}
            hint={tr("阅读统计")} style={{...row,...clickable,gap:5,paddingVertical:4}}>
            <Icon name="chart" color={palette().muted} size={16}/>
            {!compact()?<Text style={small()}>{tr("阅读统计")}</Text>:null}
          </HintView>:null}
          {review()?<Button quiet id="shuffle" label={tr("换一轮")} press={r.shuffle}/>:null}
        </View>:<View style={{height:compact()?12:20}}/>}
        <View
          testID="reading-card" {...swipe}
          onContextMenu={e=>r.readingMenu(e.pagePosition)}
          style={{
            flex: 1,
            backgroundColor: r.appearance.background(),
            overflow: "hidden",
          }}
        >
          <View
            style={{
              ...row,
              paddingTop: compact() ? 4 : 8,
              paddingHorizontal: (compact() ? 20 : 32)+r.appearance.margin(),
              gap: compact() ? 8 : 12,
              backgroundColor: r.appearance.background(),
            }}
          >
            <View style={{ flex: 1, gap: compact() ? 8 : 12 }}>
              <View style={{ ...row, gap: 8 }}>
                <HintView testID="card-source" role="button" onPress={()=>{if(!r.recalling())r.study.context.source(r.study.readingId());}} hint={r.masked(source())} accessibilityLabel={r.masked(source())}
                  style={{...row,flexShrink:1,gap:8,cursor:r.recalling()?"default":"pointer",userSelect:"none"}}>
                  <View style={{width:3,height:16,borderRadius:2,backgroundColor:palette().accent}}/>
                  {r.current()?.rss?<Icon name="rss" color={palette().muted} size={16}/>:null}
                  <Text style={{fontSize:13,fontWeight:"500",flexShrink:1,numberOfLines:1,color:palette().muted}}>{file()}</Text>
                </HintView>
                <View style={{flex:1}}/>
                {!r.recalling()?<Pending s={r.study} id={r.study.readingId()}/>:null}
                {!r.recalling()?<CardTags s={r.study}/>:null}
                {r.current()?.rss ? <Tag label="RSS" color={palette().muted} background={palette().control} /> : null}
                {r.mode() === "smart" ? (
                  <Text style={{...small(),flexShrink:1,numberOfLines:1}}>{r.recommendation()}</Text>
                ) : null}
              </View>
              <HintView hint={r.questionTitle(!r.recalling())}><Text
                style={{
                  fontSize: compact() ? 21 : 28,
                  lineHeight: compact() ? 30 : 40,
                  fontWeight: "600",
                  color: palette().ink,
                  numberOfLines: 2,
                }}
              >
                {r.questionTitle(!r.recalling())}
              </Text></HintView>
            </View>
          </View>
          <View
            style={{
              flex: 1,
              transform:[{translateX:offset()}],transitionProperty:"transform",transitionDuration:reduceMotion()||offset()?0:150,
              marginHorizontal: (compact() ? 20 : 32)+r.appearance.margin(),
              marginTop: compact() ? 12 : 20,
              overflow: "hidden",
            }}
          >
            {review()&&r.prompts().missing.size&&!r.prompts().count?<Text style={small()}>{t("遮挡已失效，请在全文中重新选字","Answer no longer matches. Select again in full text.")}</Text>:null}
            {review()&&r.prompts().count?<Answers r={r} shown={r.revealed} reveal={()=>r.revealed.set(true)}/>:r.recalling()?<View style={{flex:1,justifyContent:"center",alignItems:"center",gap:16}}>
              <Text style={{color:palette().muted,fontSize:16}}>{t("先用自己的话回想，再对照原文。","Recall the answer in your own words.")}</Text>
              <Button primary id="recall-reveal" label={t("查看答案","Reveal answer")} press={()=>r.revealed.set(true)}/>
            </View>:r.contextual()?<Scroll style={{flex:1}}><Context r={r}/></Scroll>:<View testID="summary" style={{ flexShrink: 1, overflow: "hidden",width:"100%",maxWidth:excerptWidth() }}>
              <Lead r={r}/>
              {r.pictures.active(r.current()?.id) ? <MarkdownBody r={r} compact={compact} preview /> :
              r.current()?.rss || /\.txt$/i.test(r.current()?.name ?? "") ? (
                <PlainText study={r.study} block={r.current()?.rss?"rss-0":"plain"} text={r.previewBody()}
                  style={{...r.appearance.type(compact()),...r.appearance.paragraph(0),color:palette().ink}}/>
              ) : /\.pdf$/i.test(r.current()?.name ?? "") ? (
                <PdfText r={r} compact={compact} text={r.previewPdf} />
              ) : (
                <NoteText openWeb={r.openWeb}
                  study={r.study} block="md-0" sourceOffset={sourceOffset()} markdown={shown()}
                  styles={{
                    root: { ...r.appearance.type(compact()), color: palette().body },
                    paragraph:r.appearance.paragraph(compact()?8:12),
                    listItem: { marginBottom: 4 },
                    blockquote: {
                      color: palette().success,
                      backgroundColor: palette().side,
                      borderLeftColor: palette().strongBorder,
                      padding: 12,
                    },
                    codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
                    codeBlockCode: {
                      color: "#eef0fb",
                      ...r.appearance.type(compact(), true),
                    },
                  }}
                />
              )}
              <Continuation r={r}/>
            </View>}
            {/* Keep the fade at the clipping edge so short excerpts end in full ink. */}
            {!shortText()&&!r.prompts().count?<View style={{pointerEvents:"none",position:"absolute",bottom:compact()?36:48,left:0,right:0,height:20,
              backgroundImage:"linear-gradient(to bottom, "+r.appearance.background()+"00, "+r.appearance.background()+")"}}/>:null}
            <View style={{width:"100%",maxWidth:excerptWidth(),alignItems:"flex-end"}}>
              <View style={{...row,gap:8,height:compact()?36:48,...clickable,paddingLeft:12,borderRadius:6}}
                onPress={r.openDetail} testID="detail" role="button" focusVisibleStyle={focusRing()} hoverStyle={{opacity:0.76}}>
                <Text style={{color:shortText()?palette().muted:palette().accent,fontSize:compact()?13:14,fontWeight:shortText()?"400":"600"}}>{r.current()?.rss ? tr("查看详情与出处") : r.chapterList().length>1?t("查看本节","Read section"):tr("阅读全文")}</Text>
                <Icon name="arrow" color={shortText()?palette().muted:palette().accent} size={compact()?14:16}/>
              </View>
            </View>
          </View>
          <ReadingProgress position={review()?r.study.learning.answered().size:r.index()+1} total={r.visible().length}/>
          <View
            style={{
              ...row,
              height: compact() ? 48 : 60,
              backgroundColor: palette().surface,
              paddingHorizontal: compact() ? 12 : 24,
              gap: 4,
            }}
          >
            <Action
              id="favorite" hint={r.current()?.favorite?t("取消收藏","Remove from favorites"):undefined} keyHint={r.controls.label("f")}
              icon="bookmark"
              active={!!r.current()?.favorite}
              label={r.current()?.favorite ? tr("已收藏") : tr("收藏")}
              onPress={() => r.toggle("favorite")}
            />
            <Action
              id="later" hint={r.current()?.later?t("移出稍后再看","Remove from read later"):undefined} keyHint={r.controls.label("l")}
              icon="clock"
              active={!!r.current()?.later}
              label={r.current()?.later ? tr("已加入稍后") : tr("稍后")}
              onPress={() => r.toggle("later")}
            />
            {r.current()?.mastered&&!review()&&r.mode()!=="mastered"?<Text testID="mastered-state" style={small()}>{tr("已掌握")}</Text>:null}
            <Action
              id="dismissed" keyHint={r.controls.label("h")}
              icon={r.current()?.dismissed ? "restore" : "hide"}
              active={!!r.current()?.dismissed}
              label={r.current()?.dismissed ? tr("恢复显示") : tr("不感兴趣")}
              onPress={() => r.toggle("dismissed")}
            />
            <HintView testID="card-memo" role="button" focusVisibleStyle={focusRing()} accessibilityLabel={tr("本卡批注")}
              hint={tr("本卡批注")} onPress={()=>{r.openDetail();r.study.showDrawer();}}
              hoverStyle={{backgroundColor:palette().hover}} style={{...row,...clickable,gap:4,padding:8,borderRadius:8}}>
              <Icon name="memo" size={18} color={r.study.count()?palette().accent:palette().body}/>
              <Text style={{fontSize:13,color:palette().body}}>{tr("批注")+(r.study.count()?" "+r.study.count():"")}</Text>
            </HintView>
            <View style={{flex:1}}/>
            {!review()&&r.mode()!=="history"?<IconButton id="shuffle" icon="shuffle" active={!!r.shuffled()}
              label={r.sequential()?tr("从头阅读"):r.shuffled()?t("恢复顺序阅读","Read in order"):t("开启随机阅读","Shuffle cards")} press={r.shuffle}/>:null}
            {!review()?<Text style={{...small(),fontVariant:"tabular-nums",marginRight:compact()?4:12}}>{(r.index()+1)+" / "+r.visible().length}</Text>:null}
          <View
            onPress={() => r.move(-1)}
            testID="prev" role="button" focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.72}}
            accessibilityLabel={tr("上一张")}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{
              ...box,userSelect:"none",
              width: compact() ? 36 : 40,
              height: compact() ? 36 : 40,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              borderRadius: 8,
            }}
          >
            <Icon name="back" color={palette().ink} />
          </View>
          <View
            onPress={() => r.move(1)}
            testID="next" role="button" focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.72}}
            accessibilityLabel={tr("下一张")}
            hoverStyle={{ backgroundColor: review()?palette().hover:palette().fillHover }}
            style={{
              ...row,
              ...box,userSelect:"none",
              ...feedback, gap: 8,
              height: compact() ? 36 : 40,
              width: compact() ? 56 : 104,
              borderWidth: 1, borderColor: review()?palette().border:palette().fill,
              backgroundColor: review()?palette().surface:palette().fill,
              borderRadius: 8,
            }}
          >
            {compact()?null:<Text style={{ color: review()?palette().body:"#fff", fontWeight: "600", fontSize: 14 }}>{tr("下一张")}</Text>}
            <Icon name="arrow" color={review()?palette().body:"#fff"} size={18} />
          </View>

          </View>
          {r.mode()==="smart"?<View style={{...row,paddingHorizontal:compact()?12:24,paddingBottom:compact()?8:16,backgroundColor:palette().surface}}>
            {r.study.learning.answered().size>=r.visible().length?
              <View style={{...row,flex:1,justifyContent:"center"}}>
                <Button id="review-resume" primary label={t("继续阅读","Resume reading")} press={r.returnToReading}/>
              </View>:!r.recalling()?<ReviewButtons r={r}/>:r.prompts().count?
                <View style={{flex:1,...row,justifyContent:"center",height:compact()?36:48}}>
                  <Button id="recall-reveal" primary label={r.prompts().count===1?t("显示答案","Show answer"):t("显示全部答案","Show all answers")} press={()=>r.revealed.set(true)}/>
                </View>:null}
          </View>:null}
        </View>
      </View>
    </View>
  );
}
