import {linkedSignal,Scroll,Text,View} from "nsh";
import {TextView,type TextViewInline} from "nsh/base";
import type {Notebook} from "feedlearn-native";
import type {Card,createReader} from "../../reader";
import {palette as c,small} from "../../Ui";
import {local as t} from "../i18n";
import {read} from "../native";
import {noteDocument} from "../reader/NoteText";
import {textBlocks} from "../reader/pictures";
import {pdfSection,pdfRuns} from "../reader/pdfFlow";
import {isCover,questions,type Part} from "./Practice";
import type {Mark} from "./study";

// Rebuild only the selected blocks from today's text. The library stores the
// original selection, never a second copy of the surrounding paragraphs.
export function prompts(db:Notebook,cards:Card[],card:Card,title:string,marks:Mark[]){
  if(!marks.some(isCover))return questions(marks,()=>"");
  return questions(marks,selectionBlocks(db,cards,card,title));
}

export function selectionBlocks(db:Notebook,cards:Card[],card:Card,title:string){
  const detail=(id:number)=>read<string>(db.detail(id));
  const body=detail(card.id);
  const rich=textBlocks(db,card.id,card.name,body,card.rss);
  const blocks=rich??[{text:body}];
  return (key:string)=>{
    if(key==="plain")return body;
    const [kind,...indices]=key.split("-");
    const path=indices.map(Number);
    if(kind==="md"||kind==="rss"){
      const text=blocks[path[0]]?.text;
      return text?TextView.plainText(noteDocument(text)):"";
    }
    if(kind!=="pdf"&&kind!=="continued")return "";
    const joined=()=>pdfSection(cards,card,body,detail)?.text??body;
    const source=kind==="continued"?joined().slice(body.length):
      rich?blocks[path.shift()!]?.text:joined();
    if(!source)return "";
    const run=pdfRuns(source,title,card.trail.includes(" 页 · 章节"))[path[0]];
    if(!run)return "";
    if(run.kind==="table")return run.text.trimEnd().split("\n")[path[1]]?.split("\t")[path[2]]?.trim()??"";
    return run.text;
  };
}

export function Answers(p:{r:ReturnType<typeof createReader>;shown:()=>boolean;reveal:()=>void}){
  const r=p.r;
  const opened=linkedSignal(()=>{r.prompts();return new Set<number>();});
  const filled=(part:Part)=>part.answer===undefined||p.shown()||opened().has(part.answer);
  // Never mount the hidden answer, even in accessibility labels or copied text.
  const span=(part:Part):TextViewInline=>part.answer===undefined?{type:"text",text:part.text}:
    filled(part)?{type:"custom",name:"solution",text:part.text}:
    {type:"custom",name:"blank",data:part.answer,text:"　　"};
  function reveal(n:number){
    if(!Number.isInteger(n)||n<0||n>=r.prompts().count)return;
    const set=new Set(opened());set.add(n);opened.set(set);
    if(set.size===r.prompts().count)p.reveal();
  }
  const type=()=>({...r.appearance.type(false),color:c().ink});
  return <Scroll testID="review-answers" style={{flex:1}}>
    <View style={{gap:16,paddingVertical:12}}>
      {r.prompts().rows.map((row,i)=><View style={{gap:8}}>
        <TextView testID={(p.shown()?"answer-text-":"answer-line-")+i} selectable={false}
          document={{blocks:[{type:"paragraph",content:row.map(span)}]}} styles={{root:type()}}
          renderCustom={node=>node.name==="solution"?<Text style={{backgroundColor:c().coverBg,color:c().ink}}>{node.text}</Text>:
            <View testID={"answer-blank-"+node.data} role="button" accessibilityLabel={t("揭晓答案","Reveal answer")}
              onPress={()=>reveal(Number(node.data))} hoverStyle={{backgroundColor:c().coverBg}}
              style={{cursor:"pointer",alignItems:"center",justifyContent:"center",width:54,height:Math.max(24,type().fontSize+7),backgroundColor:c().blank,borderRadius:6}}>
              <Text style={{color:c().cover,fontWeight:"600",fontSize:16}}>···</Text>
            </View>}/>
      </View>)}
      {r.prompts().missing.size?<Text style={small()}>{t("部分遮挡已失效，可在本卡批注中查看","Some answers no longer match. Check the card notes.")}</Text>:null}
      <Text style={small()}>{p.shown()?t("按整张卡片回顾","Rate the whole card"):t("点遮挡处查看答案","Tap a blank to reveal its answer")}</Text>
    </View>
  </Scroll>;
}
