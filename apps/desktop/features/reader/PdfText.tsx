import { pdfCodeSpans, pdfRuns } from "./pdfFlow";
import { colorScheme, Text, View } from "nsh";
import { palette } from "../../Ui";
import { PlainText } from "./AnnotatedText";
import type { Card, createReader } from "../../reader";

export function PdfText(p: { r: ReturnType<typeof createReader>; compact: () => boolean; text: () => string;block?:string;bookCard?:Card }) {
  const type = (code = false) => p.r.appearance.type(p.compact(), code);
  const find=()=>!!p.bookCard||p.r.overlay()==="detail"||p.r.phone||p.r.study.cardMarks().length>0;
  return (
    <View style={{ gap: 12 }}>
      {pdfRuns(p.text(), p.bookCard?.title??p.r.readingTitle(), (p.bookCard??p.r.current())?.trail.includes(" 页 · 章节")).map((run, index) => run.kind === "code" ? (
        <View testID={"pdf-code-" + index} style={{ padding: 14, borderRadius: 8, backgroundColor: palette().control }}>
          {find()?<PlainText bookCard={p.bookCard?.id} study={p.r.study} block={(p.block??"pdf")+"-"+index} text={run.text}
            style={{...type(true),color:palette().ink,fontFamily:"Consolas"}}/>:<Text style={{ ...type(true), userSelect: "text", color: palette().ink, fontFamily: "Consolas" }}>
            {pdfCodeSpans(run.text).map(span=>
              <Text style={{color:span.tone==="quote" ? palette().danger : span.tone==="comment" ?
                (colorScheme()==="dark"?"#f6b76d":"#a44800") : palette().ink}}>{span.text}</Text>)}
          </Text>}
        </View>
      ) : run.kind === "table" ? (
        <View testID={"pdf-table-"+index} style={{borderWidth:1,borderColor:palette().line,borderRadius:6,overflow:"hidden"}}>
          {run.text.trimEnd().split("\n").map((line,i)=>
            <View style={{flexDirection:"row",backgroundColor:i===0?palette().control:palette().surface,
              borderTopWidth:i?1:0,borderColor:palette().line}}>
              {line.split("\t").map((cell,j)=>
                <View style={{flex:1,padding:7,borderLeftWidth:j?1:0,borderColor:palette().line}}>
                  {find()?<PlainText bookCard={p.bookCard?.id} study={p.r.study} block={[p.block??"pdf",index,i,j].join("-")} text={cell.trim()}
                    style={{...type(),fontWeight:i===0?"600":"400",color:palette().ink}}/>:<Text style={{...type(),fontWeight:i===0?"600":"400",userSelect:"text",color:palette().ink}}>{cell.trim()}</Text>}
                </View>)}
            </View>)}
        </View>
      ) : run.kind === "item" ? (
        <View testID={"pdf-item-"+index} style={{flexDirection:"row",gap:10,paddingLeft:8}}>
          <Text style={{...type(),color:palette().accent,fontWeight:"600"}}>{run.bullet}</Text>
          <View style={{flex:1}}><PlainText bookCard={p.bookCard?.id} study={p.r.study} block={(p.block??"pdf")+"-"+index} style={{...type(),color:palette().ink}} text={run.text}/></View>
        </View>
      ) : run.kind === "body" ? (
        find()?<PlainText bookCard={p.bookCard?.id} study={p.r.study} block={(p.block??"pdf")+"-"+index} style={{...type(),color:palette().ink}} text={run.text}/>:
        <Text style={{ ...type(), userSelect: "text", color: palette().ink }}>{run.text}</Text>
      ) : (
        find()?<PlainText bookCard={p.bookCard?.id} study={p.r.study} block={(p.block??"pdf")+"-"+index} text={run.text}
          style={{...type(),fontSize:type().fontSize+(run.kind==="title"?9:4),fontWeight:"700",color:palette().ink}}/>:
        <Text style={{ fontSize: type().fontSize + (run.kind === "title" ? 9 : 4),
          fontWeight: "700", userSelect: "text", marginTop: 6, color: palette().ink }}>{run.text}</Text>
      ))}
    </View>
  );
}
