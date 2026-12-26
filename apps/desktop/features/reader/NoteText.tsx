import {paperScheme} from "../settings/theme";
import { colorScheme,computed,signal,Text,View } from "nsh";
import { TextView, type TextViewInline, type TextViewBlock, type TextViewStyles } from "nsh/base";
import { palette, small } from "../../Ui";
import { tr } from "../i18n";
import { HorizontalBlock,type HorizontalEdges } from "./HorizontalBlock";
import { Code,AnnotatedText } from "./AnnotatedText";
import type { Study } from "../study/study";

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
  const tableHeaderCell={color:c.ink,backgroundColor:c.control,fontWeight:"600" as const,paddingVertical:9,paddingHorizontal:12};
  const tableCell={color:c.body,borderColor:c.border,paddingVertical:8,paddingHorizontal:12};
  if(colorScheme()!=="dark"&&paperScheme()<3)return {...base,
    codeBlock:[base.codeBlock,{backgroundColor:c.side,borderColor:c.line}],
    codeBlockCode:[base.codeBlockCode,{color:c.ink}],
    tableGrid:{borderColor:c.border},tableHeaderCell,tableCell,
  };
  return {...base,
    heading:{color:c.ink},strong:{color:c.ink},listMarker:{color:c.muted},
    link:{color:c.accent},highlight:{color:c.highlightInk,backgroundColor:c.highlight},
    code:{color:"#b5f3d7",backgroundColor:c.control},keyboard:{color:c.ink,backgroundColor:c.control},
    codeBlock:[base.codeBlock,{backgroundColor:c.side,borderColor:c.border}],
    codeBlockCode:[base.codeBlockCode,{color:c.body,filter:"brightness(1.5)"}],
    blockquote:[base.blockquote,{color:c.body,borderLeftColor:c.accent,backgroundColor:c.side}],
    tableGrid:{borderColor:c.border},tableCell:{...tableCell,backgroundColor:c.side},
    tableHeaderCell,
  };
}

export function NoteText(p:{horizontal?:HorizontalEdges;markdown:string; selectable?:boolean; styles:TextViewStyles; openWeb:(url:string)=>Promise<boolean>;study?:Study;block?:string}) {
  const failed=signal("");
  async function follow(raw:string) {
    const url=webTarget(raw)??(raw.startsWith("#")||/\.(?:md|txt|markdown|pdf)(?:#|$)/i.test(raw)?raw:"");
    if(!url) return;
    failed.set(await p.openWeb(url)?"":url);
  }
  const renderCode=(block:import("nsh/base").TextViewCodeBlock)=><Code block={block} styles={styles()} words={[]}/>;
  const extended=()=>/[<^~]|==/.test(p.markdown);
  const styles=computed(()=>readingStyles(p.styles));
  // Keep the original document intact when selection offsets or footnotes span blocks.
  const parts=computed(()=>{
    if(p.study||!/[|`~]/.test(p.markdown))return null;
    const doc=noteDocument(p.markdown);
    if(doc.footnotes?.length)return null;
    const groups:{scroll:boolean;blocks:TextViewBlock[]}[]=[];
    for(const block of doc.blocks){
      const scroll=block.type==="table"||!!p.horizontal&&block.type==="codeBlock";
      if(scroll||!groups.length||groups[groups.length-1].scroll!==scroll)groups.push({scroll,blocks:[]});
      groups[groups.length-1].blocks.push(block);
    }
    return groups.some(g=>g.scroll)?groups:null;
  });
  return <View style={{gap:8}}>
    {p.study?<AnnotatedText horizontal={p.horizontal} study={p.study} block={p.block??"md"} styles={styles()} document={noteDocument(p.markdown)} link={url=>void follow(url)}/>:
    parts()?parts()!.map((part,i)=>{
      const text=<TextView renderCodeBlock={p.selectable?renderCode:undefined} selectable={p.selectable} document={{blocks:part.blocks}} styles={styles()}
        links="report" onLinkPress={event=>void follow(event.url)}/>;
      const block=part.blocks[0];
      const view=part.scroll&&p.horizontal?<HorizontalBlock edges={p.horizontal} table={block.type==="table"} index={i}>{text}</HorizontalBlock>:text;
      return view;
    }):
    <TextView renderCodeBlock={p.selectable?renderCode:undefined} selectable={p.selectable} document={extended()?noteDocument(p.markdown):undefined}
      markdown={extended()?undefined:p.markdown} options={options} styles={styles()}
      links="report" onLinkPress={event=>void follow(event.url)} />}
    {failed()?<Text style={{...small(),color:palette().warning,userSelect:"text"}}>{tr("无法打开链接")+" · "+failed()}</Text>:null}
  </View>;
}
