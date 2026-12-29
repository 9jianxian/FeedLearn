import {noteAddress,type Metadata,type NoteLink} from "./noteContext";
import {paperScheme} from "../settings/theme";
import { colorScheme,computed,platform,signal,Text,View } from "nsh";
import { TextView, type TextViewInline, type TextViewBlock, type TextViewStyles } from "nsh/base";
import { palette, small } from "../../Ui";
import { tr } from "../i18n";
import { HorizontalBlock,type HorizontalEdges } from "./HorizontalBlock";
import { Code,AnnotatedText } from "./AnnotatedText";
import {indexFormulas,mathMarkdown,type FormulaSpan} from "./formulas";
import type { Study } from "../study/study";
import type { createReader } from "../../reader";

export function noteStyles(r:ReturnType<typeof createReader>,compact=false):TextViewStyles{
  const c=palette();
  return {root:{...r.appearance.type(compact),color:c.body},paragraph:r.appearance.paragraph(compact?8:Math.round(r.appearance.type(false).fontSize*.6)),
    blockquote:{borderLeftColor:c.strongBorder,paddingLeft:12,marginVertical:8,color:c.body},
    codeBlockCode:{color:c.body,...r.appearance.type(compact,true)}};
}

// TextView reads static HTML into native text nodes. Images are always
// resolved separately by card and index. No WebView or automatic URL opens.
const options = { images:false, links:true, html:true, math:true };

export function webTarget(raw:string) {
  if (raw.length>4096 || !/^https?:\/\//i.test(raw) || /[\x00-\x1f\\]/.test(raw)) return;
  try {
    const url=new URL(raw);
    if (url.hostname && !url.username && !url.password) return url.toString();
  } catch {}
}

// Apply Typora shortcuts only to literal text nodes. Math, code blocks,
// link targets and HTML attributes are already separate at this point.
function libraryLink(text:string,data:NoteLink):TextViewInline{
  return {type:"custom",name:"library-link",text,data};
}
function decorate(nodes:TextViewInline[], depth:number,meta?:Metadata):TextViewInline[] {
  if(depth>32) return nodes;
  const out:TextViewInline[]=[];
  const runs:TextViewInline[]=[];
  for(const node of nodes){
    const prev=runs[runs.length-1];
    if(prev?.type==="text"&&node.type==="text")prev.text+=node.text;
    else runs.push(node);
  }
  for(const node of runs) {
    if(node.type==="image") {
      out.push(node);
    } else if(node.type==="footnoteReference"&&meta===sourceMeta){
      out.push(libraryLink(String(node.index),{kind:"footnote",target:node.label}));
    } else if(node.type==="text") {
      const pattern=/(?<!!)\[\[([^\]\n|]{1,2048})(?:\|([^\]\n]+))?\]\]|\[\^([^\]\n]+)\]|==([^\s=\n](?:[^=\n]*[^\s=\n])?)==|\^([^\s^]+)\^|(?<!~)~([^\s~]+)~(?!~)/g;
      let at=0, m:RegExpExecArray|null;
      while((m=pattern.exec(node.text))) {
        if(m.index>at) out.push({type:"text",text:node.text.slice(at,m.index)});
        if(m[1])out.push(libraryLink(m[2]||m[1],{kind:"wiki",target:m[1]}));
        else if(m[3])out.push(typeof meta?.footnotes?.[m[3].toLowerCase()]==="string"?
          libraryLink(m[0],{kind:"footnote",target:m[3]}):{type:"text",text:m[0]});
        else out.push({type:m[4]?"highlight":m[5]?"superscript":"subscript",
          content:[{type:"text",text:m[4]||m[5]||m[6]}]});
        at=pattern.lastIndex;
      }
      if(at<node.text.length) out.push({type:"text",text:node.text.slice(at)});
    } else {
      if(node.type==="link"){
        if(node.content.some(c=>c.type==="image"))out.push(...node.content);
        else if(webTarget(node.url))out.push(node);
        else if(noteAddress(node.url)){
          const text=TextView.plainText({blocks:[{type:"paragraph",content:node.content}]});
          out.push(libraryLink(text,{kind:"relative",target:node.url}));
        }else out.push(...node.content);
      }else{
        if("content" in node && node.content)node.content=decorate(node.content,depth+1,meta);
        out.push(node);
      }
    }
  }
  return out;
}

function format(blocks:TextViewBlock[],meta?:Metadata,depth=0) {
  if(depth>32) return;
  for(const b of blocks) {
    if(b.type==="codeBlock" || b.type==="math") continue;
    if("content" in b && b.content) b.content=decorate(b.content,0,meta);
    if("children" in b && b.children) format(b.children,meta,depth+1);
    if(b.type==="list") for(const item of b.items) format(item.children,meta,depth+1);
    if(b.type==="details") b.summary=decorate(b.summary,0,meta);
    if(b.type==="table") for(const row of [b.head,...(b.rows??[])]) {
      for(const cell of row) cell.content=decorate(cell.content,0,meta);
    }
  }
}

const sourceMeta:Metadata={};
export function parseSource(text:string){
  // Parse the entire file before dividing its rendered tree into viewport items.
  const doc=TextView.parse(mathMarkdown(text),{...options,images:true,frontmatter:true,alerts:true});
  format(doc.blocks,sourceMeta);
  for(const note of doc.footnotes??[])format(note.children,sourceMeta);
  return doc;
}

export function noteDocument(text:string,formulas?:FormulaSpan[],meta?:Metadata) {
  const definitions=meta?.refs&&text.includes("[")&&!text.includes("]:")?"\n\n"+meta.refs:"";
  const doc=TextView.parse(mathMarkdown(text)+definitions,options);
  format(doc.blocks,meta);
  for(const footnote of doc.footnotes??[]) format(footnote.children);
  if(formulas&&/[$\\]|(?:\x60{3,}|~{3,})\s*math|<math/i.test(text))indexFormulas(doc,formulas);
  return doc;
}

// Native Markdown defaults do not all inherit the Android paper and text colors.
export function readingStyles(base:TextViewStyles,phone:boolean):TextViewStyles{
  const c=palette();
  const source=base.codeBlockCode;
  const font=source&&"fontSize" in source?source:{};
  const size=typeof font.fontSize==="number"?font.fontSize:14;
  const lineHeight=Math.max(Math.ceil(size*1.5),font.lineHeight??24);
  const dark=colorScheme()==="dark"||paperScheme()>=3;
  return {...base,
    heading:{color:c.ink,marginTop:12,marginBottom:6},strong:{color:c.ink},listMarker:{color:c.muted},listItem:{paddingLeft:phone?14:20},
    taskMarker:{color:c.muted},taskMarkerChecked:{color:c.accent},strikethrough:{color:c.muted,textDecorationLine:"line-through"},
    link:{color:c.accent,cursor:"pointer"},highlight:{color:c.highlightInk,backgroundColor:c.highlight},
    code:{color:dark?"#a1dfca":"#145d4e",backgroundColor:c.control},keyboard:{color:c.ink,backgroundColor:c.control},
    codeBlock:{backgroundColor:c.codePaper,borderWidth:0,borderRadius:0,margin:0,marginVertical:0,paddingHorizontal:0,paddingVertical:0},
    codeBlockCode:{...font,fontFamily:platform.os==="android"?"monospace":"Consolas",fontSize:size,lineHeight,color:c.body,...(dark?{filter:"brightness(1.18)"}:{})},
    blockquote:[base.blockquote,{color:c.body,borderLeftWidth:3,borderLeftColor:c.strongBorder,backgroundColor:c.raised,paddingHorizontal:16,paddingVertical:12}],
    tableHead:{backgroundColor:c.control},tableGrid:{borderColor:c.line},tableCell:{color:c.body,borderColor:c.line,paddingVertical:10,paddingHorizontal:12},
    tableHeaderCell:{color:c.ink,backgroundColor:c.control,fontWeight:"600",paddingVertical:10,paddingHorizontal:12},
  };
}

export function NoteText(p:{readOnly?:boolean;anchor?:(target:string)=>boolean;horizontal?:HorizontalEdges;markdown:string; selectable?:boolean; styles:TextViewStyles; openWeb:(url:string)=>Promise<boolean>;study?:Study;block?:string;bookCard?:number;sourceOffset?:number}) {
  const failed=signal("");
  async function follow(raw:string) {
    const url=webTarget(raw)??(noteAddress(raw)?raw:"");
    if(!url) return;
    failed.set(await p.openWeb(url)?"":url);
  }
  const renderCode=(block:import("nsh/base").TextViewCodeBlock)=><Code preview={!p.selectable} horizontal={p.horizontal} block={block} styles={styles()} words={[]}/>;
  const extended=()=>/[<^~]|==|\$\$|\\begin\{/.test(p.markdown);
  const styles=computed(()=>readingStyles(p.styles,p.study?.phone??platform.os==="android"));
  // One parsed document per mounted block, independent of typography and selection.
  const parsed=computed(()=>p.study?
    noteDocument(p.markdown,[],p.study.context.info(p.bookCard??p.study.readingId()).meta):
    extended()||/[|`~]/.test(p.markdown)?noteDocument(p.markdown):undefined);
  // Keep the original document intact when selection offsets or footnotes span blocks.
  const parts=computed(()=>{
    if(p.study||!/[|`~]/.test(p.markdown))return null;
    const doc=parsed();
    if(!doc||doc.footnotes?.length)return null;
    const groups:{scroll:boolean;blocks:TextViewBlock[]}[]=[];
    for(const block of doc.blocks){
      const scroll=block.type==="table";
      if(scroll||!groups.length||groups[groups.length-1].scroll!==scroll)groups.push({scroll,blocks:[]});
      groups[groups.length-1].blocks.push(block);
    }
    return groups.some(g=>g.scroll)?groups:null;
  });
  return <View style={{gap:8}}>
    {p.study?<AnnotatedText readOnly={p.readOnly} anchor={p.anchor} bookCard={p.bookCard} sourceOffset={p.sourceOffset} horizontal={p.horizontal} study={p.study} block={p.block??"md"} styles={styles()} document={parsed()!} link={url=>void follow(url)}/>:
    parts()?parts()!.map((part,i)=>{
      const text=<TextView renderCodeBlock={renderCode} selectable={p.selectable} document={{blocks:part.blocks}} styles={styles()}
        links="report" onLinkPress={event=>void follow(event.url)}/>;
      const block=part.blocks[0];
      const view=part.scroll&&p.horizontal?<HorizontalBlock edges={p.horizontal} table={block.type==="table"} index={i}>{text}</HorizontalBlock>:text;
      return view;
    }):
    <TextView renderCodeBlock={renderCode} selectable={p.selectable} document={extended()?parsed():undefined}
      markdown={extended()?undefined:p.markdown} options={options} styles={styles()}
      links="report" onLinkPress={event=>void follow(event.url)} />}
    {failed()?<Text style={{...small(),color:palette().warning,userSelect:"text"}}>{tr("无法打开链接")+" · "+failed()}</Text>:null}
  </View>;
}
