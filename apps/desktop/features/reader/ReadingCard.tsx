import { CardTags } from "../study/Tags";
import { ReviewButtons,ReviewScopePicker } from "../study/ReviewTools";
import { MarkdownBody } from "./MarkdownBody";
import { PdfText } from "./PdfText";
import { pdfTrail, tr } from "../i18n";
import { fontScale,Text, View, windowSize } from "nsh";
import { NoteText } from "./NoteText";
import { Icon, type Glyph } from "../../Art";
import { Tag, inlineRow as row, small, box, palette, Tip } from "../../Ui";
import type { createReader } from "../../reader";

function Action(p: { label: string; icon: Glyph; active: boolean; onPress: () => void; id: string;keyHint:string }) {
  return (
    <View
      testID={p.id}
      role="button"
      accessibilityLabel={p.label}
      tooltip={<Tip label={p.label+"  ·  "+p.keyHint}/>}
      onPress={p.onPress}
      style={{
        ...row,
        cursor: "pointer",
        gap: 7,
        borderRadius: 7,
        paddingHorizontal: windowSize().width < 850 ? 6 : 10,
        height: 38,
        backgroundColor: p.active ? palette().control : palette().surface,
      }}
      hoverStyle={{ backgroundColor: palette().control }}
    >
      <Icon name={p.icon} color={p.active ? palette().accent : palette().muted} size={18} />
      {fontScale()<=1 && (windowSize().width>=880 && p.active || windowSize().width>=1030 && (p.id==="favorite"||p.id==="later"))?<Text style={{ fontSize: 14, color: p.active ? palette().accent : palette().body, fontWeight: "500" }}>{p.label}</Text>:null}
    </View>
  );
}

export function ReadingCard(p: { r: ReturnType<typeof createReader>; compact: () => boolean; heading: () => string; stream: () => boolean }) {
  const { r, compact, heading, stream } = p;
  const file=()=>{
    const c=r.current();
    return c?.rss?c.name.replace(/^RSS\/\d+\s*·\s*/,""):c?.name.split(/[\\/]/).pop()??"";
  };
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
        <View
          style={{
            ...row,
            marginTop:compact()?3:10,paddingHorizontal:compact()?18:36,
            gap: compact() ? 8 : 12,
            height: compact() ? 24 : 29,
          }}
        >
          {r.mode()==="smart"?<ReviewScopePicker r={r}/>:r.mode()!=="file" && !stream() && !compact() ? <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink, maxWidth: 190, numberOfLines: 1 }}>{heading()}</Text> : null}
          {r.mode()==="smart"?<Text style={small()}>{tr("已评 {0}",r.study.learning.answered().size)}</Text>:null}
          <View style={{flex:1}}/>
          {r.mode() === "mixed" ? (
            <View testID="edit-quota" role="button" onPress={r.editQuota} style={{ cursor: "pointer", paddingVertical: 4 }}>
              <Text style={{ ...small(), color: palette().accent }}>{tr("来源配额")}</Text>
            </View>
          ) : null}
          {r.mode()==="smart"?<View testID="review-stats" role="button" onPress={()=>r.study.open("stats")}
            tooltip={<Tip label={tr("阅读统计")}/>} style={{...row,cursor:"pointer",gap:5,paddingVertical:4}}>
            <Icon name="chart" color={palette().accent} size={17}/>
            {!compact()?<Text style={{...small(),color:palette().accent}}>{tr("阅读统计")}</Text>:null}
          </View>:!r.current()?.rss && !r.current()?.dismissed ? (
            <View testID="sequence" role="button" onPress={r.sequence} style={{ cursor: "pointer", paddingVertical: 4 }}>
              <Text style={{ ...small(), color: palette().accent }}>{r.sequential() ? tr("退出顺读") : tr("顺序阅读")}</Text>
            </View>
          ) : null}
          <View
            style={{ ...row, cursor: "pointer", gap: compact() ? 4 : 6, paddingVertical: compact() ? 3 : 5 }}
            onPress={r.shuffle}
            testID="shuffle" role="button"
          >
            <Icon name="shuffle" color={r.shuffled() ? palette().accent : palette().muted} size={compact() ? 14 : 16} />
            <Text style={{ ...small(), color: r.shuffled() ? palette().accent : palette().muted }}>
              {r.sequential() || r.mode() === "mixed" || r.mode() === "articles" ? tr("从头阅读") : r.mode() === "smart" ? tr("换一轮") : r.shuffled() ? tr("恢复顺序") : tr("随机浏览")}
            </Text>
          </View>
        </View>
        <View
          testID="reading-card"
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
              paddingTop: compact() ? 3 : 6,
              paddingHorizontal: compact() ? 20 : 34,
              gap: compact() ? 8 : 12,
              backgroundColor: r.appearance.background(),
            }}
          >
            <View style={{ flex: 1, gap: compact() ? 6 : 12 }}>
              <View style={{ ...row, gap: compact() ? 5 : 7 }}>
                <View testID="card-source" tooltip={<Tip label={source()}/>} accessibilityLabel={source()}
                  style={{...row,flexShrink:1,gap:6}}>
                  <Icon name="book" color={palette().accent} size={compact()?15:17}/>
                  <Text style={{fontSize:13,fontWeight:"500",flexShrink:1,numberOfLines:1,color:palette().accent}}>{file()}</Text>
                </View>
                <View style={{flex:1}}/>
                <CardTags s={r.study}/>
                {r.current()?.rss ? <Tag label="RSS" color={palette().warning} background={palette().warningBg} /> : null}
                {r.mode() === "smart" ? (
                  <Tag label={r.recommendation()} color={palette().success} background={palette().successBg} />
                ) : null}
              </View>
              <Text
                style={{
                  fontSize: compact() ? 21 : 28,
                  lineHeight: compact() ? 28 : 37,
                  fontWeight: "700",
                  color: palette().ink,
                  numberOfLines: 2,
                }}
              >
                {r.readingTitle()}
              </Text>
            </View>
          </View>
          <View
            style={{
              flex: 1,
              marginHorizontal: compact() ? 20 : 34,
              marginTop: compact() ? 10 : 22,
              overflow: "hidden",
            }}
          >
            <View testID="summary" style={{ flex: 1, overflow: "hidden" }}>
              {r.pictures.active(r.current()?.id) ? <MarkdownBody r={r} compact={compact} preview /> :
              r.current()?.rss || /\.txt$/i.test(r.current()?.name ?? "") ? (
                <Text style={{ ...r.appearance.type(compact()), color: palette().ink }}>{r.current()?.summary}</Text>
              ) : /\.pdf$/i.test(r.current()?.name ?? "") ? (
                <PdfText r={r} compact={compact} text={() => r.pdfSummary()?.text ?? ""} />
              ) : (
                <NoteText openWeb={r.openWeb}
                  markdown={r.current()?.summary ?? ""}
                  styles={{
                    root: { ...r.appearance.type(compact()), color: palette().body },
                    paragraph: { marginBottom: compact() ? 8 : 11 },
                    listItem: { marginBottom: 5 },
                    blockquote: {
                      color: palette().success,
                      backgroundColor: palette().side,
                      borderLeftColor: palette().strongBorder,
                      padding: 10,
                    },
                    codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
                    codeBlockCode: {
                      color: "#eef0fb",
                      ...r.appearance.type(compact(), true),
                    },
                  }}
                />
              )}
              <View style={{pointerEvents:"none",position:"absolute",bottom:0,left:0,right:0,height:22,
                backgroundImage:"linear-gradient(to bottom, "+r.appearance.background()+"00, "+r.appearance.background()+")"}}/>
            </View>
            <View
              style={{
                ...row,
                gap: compact() ? 4 : 6,
                height: compact() ? 36 : 52,
                cursor: "pointer",
                alignSelf: "flex-start",
              }}
              onPress={r.openDetail}
              testID="detail" role="button"
            >
              <Text style={{ color: palette().accent, fontSize: compact() ? 13 : 14, fontWeight: "600" }}>{r.current()?.rss ? tr("查看详情与出处") : tr("阅读全文")}</Text>
              <Icon name="arrow" color={palette().accent} size={compact() ? 14 : 16} />
            </View>
          </View>
          <View
            style={{
              ...row,
              height: compact() ? 48 : 60,
              backgroundColor: palette().surface,
              paddingHorizontal: compact() ? 9 : 25,
              borderTopWidth: 1,
              borderColor: palette().line,
              gap: 3,
            }}
          >
            <Action
              id="favorite" keyHint={r.controls.label("f")}
              icon="bookmark"
              active={!!r.current()?.favorite}
              label={r.current()?.favorite ? tr("已收藏") : tr("收藏")}
              onPress={() => r.toggle("favorite")}
            />
            <Action
              id="later" keyHint={r.controls.label("l")}
              icon="clock"
              active={!!r.current()?.later}
              label={r.current()?.later ? tr("已加入稍后") : tr("稍后")}
              onPress={() => r.toggle("later")}
            />
            {r.mode()!=="smart"?<Action
              id="mastered" keyHint={r.controls.label("m")}
              icon="check"
              active={!!r.current()?.mastered}
              label={r.current()?.mastered ? tr("已掌握") : tr("掌握")}
              onPress={() => r.toggle("mastered")}
            />:null}
            <Action
              id="dismissed" keyHint={r.controls.label("h")}
              icon={r.current()?.dismissed ? "restore" : "hide"}
              active={!!r.current()?.dismissed}
              label={r.current()?.dismissed ? tr("恢复显示") : tr("不感兴趣")}
              onPress={() => r.toggle("dismissed")}
            />
            <View testID="card-memo" role="button" accessibilityLabel={tr("本卡批注")}
              tooltip={<Tip label={tr("本卡批注")}/>} onPress={()=>{r.openDetail();r.study.showDrawer();}}
              hoverStyle={{backgroundColor:palette().hover}} style={{...row,cursor:"pointer",gap:6,padding:7,borderRadius:6}}>
              <Icon name="memo" size={18} color={r.study.count()?palette().accent:palette().body}/>
              <Text style={{fontSize:13,color:palette().body}}>{tr("批注")+(r.study.count()?" "+r.study.count():"")}</Text>
            </View>
            <View style={{flex:1}}/>
            <Text style={{...small(),marginRight:compact()?3:14}}>{(r.index()+1)+" / "+r.visible().length}</Text>
          <View
            onPress={() => r.move(-1)}
            testID="prev" role="button"
            accessibilityLabel={tr("上一张")}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{
              ...box,
              width: compact() ? 36 : 42,
              height: compact() ? 36 : 40,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              borderRadius: 7,
            }}
          >
            <Icon name="back" color={palette().ink} />
          </View>
          <View
            onPress={() => r.move(1)}
            testID="next" role="button"
            accessibilityLabel={tr("下一张")}
            hoverStyle={{ backgroundColor: palette().fillHover }}
            style={{
              ...row,
              ...box,
              gap: compact() ? 6 : 9,
              height: compact() ? 36 : 40,
              width: compact() ? 62 : 110,
              backgroundColor: palette().fill,
              borderRadius: 7,
            }}
          >
            {compact()?null:<Text style={{ color: "#fff", fontWeight: "600", fontSize: compact() ? 13 : 14 }}>{tr("下一张")}</Text>}
            <Icon name="arrow" color="#fff" size={compact() ? 15 : 17} />
          </View>

          </View>
          {r.mode()==="smart"?<View style={{...row,paddingHorizontal:compact()?12:26,paddingBottom:compact()?6:16,backgroundColor:palette().surface}}>
            <ReviewButtons r={r}/>
          </View>:null}
        </View>
      </View>
    </View>
  );
}
