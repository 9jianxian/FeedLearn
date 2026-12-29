import {paperScheme} from "../settings/theme";
import { colorScheme,computed,platform,signal,Text,View } from "nsh";
import { TextView, type TextViewInline, type TextViewBlock, type TextViewStyles } from "nsh/base";
import { palette, small } from "../../Ui";
import { tr } from "../i18n";
import { HorizontalBlock,type HorizontalEdges } from "./HorizontalBlock";
import { Code,AnnotatedText } from "./AnnotatedText";
import type { Study } from "../study/study";
import type { createReader } from "../../reader";

export function noteStyles(r:ReturnType<typeof createReader>,compact=false):TextViewStyles{
  const c=palette();
  return {root:{...r.appearance.type(compact),color:c.body},paragraph:r.appearance.paragraph(10),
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
function decorate(nodes:TextViewInline[], depth:number):TextViewInline[] {
  if(depth>32) return nodes;
  const out:TextViewInline[]=[];
  for(const node of nodes) {
    if(node.type==="image") {
      if(node.alt) out.push({type:"text",text:node.alt});
    } else if(node.type==="text") {
      const pattern=/==([^\s=\n](?:[^=\n]*[^\s=\n])?)==|\^([^\s^]+)\^|(?<!~)~([^\s~]+)~(?!~)/g;
      let at=0, m:RegExpExecArray|null;
      while((m=pattern.exec(node.text))) {
        if(m.index>at) out.push({type:"text",text:node.text.slice(at,m.index)});
        out.push({type:m[1]?"highlight":m[2]?"superscript":"subscript",
          content:[{type:"text",text:m[1]||m[2]||m[3]}]});
        at=pattern.lastIndex;
      }
      if(at<node.text.length) out.push({type:"text",text:node.text.slice(at)});
    } else {
      if("content" in node && node.content) node.content=decorate(node.content,depth+1);
      if(node.type==="link" && !webTarget(node.url)) out.push(...node.content);
      else out.push(node);
    }
  }
  return out;
}

function format(blocks:TextViewBlock[],depth=0) {
  if(depth>32) return;
  for(const b of blocks) {
    if(b.type==="codeBlock" || b.type==="math") continue;
    if("content" in b && b.content) b.content=decorate(b.content,0);
    if("children" in b && b.children) format(b.children,depth+1);
    if(b.type==="list") for(const item of b.items) format(item.children,depth+1);
    if(b.type==="details") b.summary=decorate(b.summary,0);
    if(b.type==="table") for(const row of [b.head,...(b.rows??[])]) {
      for(const cell of row) cell.content=decorate(cell.content,0);
    }
  }
}

export function noteDocument(text:string) {
  const doc=TextView.parse(text,options);
  format(doc.blocks);
  for(const footnote of doc.footnotes??[]) format(footnote.children);
  return doc;
}

// Native Markdown defaults do not all inherit the Android paper and text colors.
function readingStyles(base:TextViewStyles):TextViewStyles{
  const c=palette();
  const source=base.codeBlockCode;
  const font=source&&"fontSize" in source?source:{};
  const size=typeof font.fontSize==="number"?font.fontSize:14;
  const lineHeight=Math.max(Math.ceil(size*1.5),font.lineHeight??24);
  const dark=colorScheme()==="dark"||paperScheme()>=3;
  return {...base,
    heading:{color:c.ink},strong:{color:c.ink},listMarker:{color:c.muted},
    link:{color:c.accent},highlight:{color:c.highlightInk,backgroundColor:c.highlight},
    code:{color:dark?"#a1dfca":"#145d4e",backgroundColor:c.control},keyboard:{color:c.ink,backgroundColor:c.control},
    codeBlock:{backgroundColor:c.codePaper,borderWidth:0,borderRadius:0,margin:0,marginVertical:0,paddingHorizontal:0,paddingVertical:0},
    codeBlockCode:{...font,fontFamily:platform.os==="android"?"monospace":"Consolas",fontSize:size,lineHeight,color:c.body,...(dark?{filter:"brightness(1.18)"}:{})},
    blockquote:[base.blockquote,{color:c.body,borderLeftWidth:3,borderLeftColor:c.strongBorder,backgroundColor:c.raised,paddingHorizontal:16,paddingVertical:12}],
    tableGrid:{borderColor:c.line},tableCell:{color:c.body,borderColor:c.line,paddingVertical:10,paddingHorizontal:12},
    tableHeaderCell:{color:c.ink,backgroundColor:c.control,fontWeight:"600",paddingVertical:10,paddingHorizontal:12},
  };
}

export function NoteText(p:{horizontal?:HorizontalEdges;markdown:string; selectable?:boolean; styles:TextViewStyles; openWeb:(url:string)=>Promise<boolean>;study?:Study;block?:string;bookCard?:number;sourceOffset?:number}) {
  const failed=signal("");
  async function follow(raw:string) {
    const url=webTarget(raw)??(raw.startsWith("#")||/\.(?:md|txt|markdown|pdf)(?:#|$)/i.test(raw)?raw:"");
    if(!url) return;
    failed.set(await p.openWeb(url)?"":url);
  }
  const renderCode=(block:import("nsh/base").TextViewCodeBlock)=><Code preview={!p.selectable} horizontal={p.horizontal} block={block} styles={styles()} words={[]}/>;
  const extended=()=>/[<^~]|==/.test(p.markdown);
  const styles=computed(()=>readingStyles(p.styles));
  // Keep the original document intact when selection offsets or footnotes span blocks.
  const parts=computed(()=>{
    if(p.study||!/[|`~]/.test(p.markdown))return null;
    const doc=noteDocument(p.markdown);
    if(doc.footnotes?.length)return null;
    const groups:{scroll:boolean;blocks:TextViewBlock[]}[]=[];
    for(const block of doc.blocks){
      const scroll=block.type==="table";
      if(scroll||!groups.length||groups[groups.length-1].scroll!==scroll)groups.push({scroll,blocks:[]});
      groups[groups.length-1].blocks.push(block);
    }
    return groups.some(g=>g.scroll)?groups:null;
  });
  return <View style={{gap:8}}>
    {p.study?<AnnotatedText bookCard={p.bookCard} sourceOffset={p.sourceOffset} horizontal={p.horizontal} study={p.study} block={p.block??"md"} styles={styles()} document={noteDocument(p.markdown)} link={url=>void follow(url)}/>:
    parts()?parts()!.map((part,i)=>{
      const text=<TextView renderCodeBlock={renderCode} selectable={p.selectable} document={{blocks:part.blocks}} styles={styles()}
        links="report" onLinkPress={event=>void follow(event.url)}/>;
      const block=part.blocks[0];
      const view=part.scroll&&p.horizontal?<HorizontalBlock edges={p.horizontal} table={block.type==="table"} index={i}>{text}</HorizontalBlock>:text;
      return view;
    }):
    <TextView renderCodeBlock={renderCode} selectable={p.selectable} document={extended()?noteDocument(p.markdown):undefined}
      markdown={extended()?undefined:p.markdown} options={options} styles={styles()}
      links="report" onLinkPress={event=>void follow(event.url)} />}
    {failed()?<Text style={{...small(),color:palette().warning,userSelect:"text"}}>{tr("无法打开链接")+" · "+failed()}</Text>:null}
  </View>;
}
