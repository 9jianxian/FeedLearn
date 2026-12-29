import {TextView,type TextViewBlock,type TextViewCustomNode,type TextViewDocument,type TextViewInline} from "nsh/base";
import type {Mark} from "../study/study";

export type FormulaSpan={tex:string;start:number;display:boolean};
export type FormulaTarget={tex:string;display:boolean;mark?:Mark};

// Treat a standalone environment as a display, but leave fenced examples,
// existing math and ordinary prose to Markdown. Never rewrite the source file.
export function mathMarkdown(source:string){
  if(!source.includes("\\begin{")&&!source.includes("$$"))return source;
  const lines=source.split("\n");
  let fence="",math="";
  for(let i=0;i<lines.length;i++){
    const line=lines[i],value=line.trim();
    if(fence){
      if(value.startsWith(fence)&&!value.split(fence[0]).join(""))fence="";
      continue;
    }
    if(math){
      if(value===math)math="";
      continue;
    }
    if(/^(?: {4}|\t)/.test(line))continue;
    const ticks=value.match(/^(\x60{3,}|~{3,})/);
    if(ticks){fence=ticks[0];continue;}
    if(value==="$$"||value==="\\["){math=value==="$$"?"$$":"\\]";continue;}
    const single=value.match(/^\$\$([^\n$]+)\$\$$/);
    if(single&&single[1].trim()){lines[i]="$$\n"+single[1].trim()+"\n$$";continue;}
    const env=value.match(/^\\begin\{((?:align|equation|gather)\*?|aligned|gathered|split|[pbBvV]?matrix|cases)\}/);
    if(!env)continue;
    const close="\\end{"+env[1]+"}";
    let end=i;
    while(end<lines.length&&!lines[end].trimEnd().endsWith(close)){
      if(!lines[end].trim()||/^(?:\x60{3,}|~{3,}|\$\$|\\\[)/.test(lines[end].trim())
        ||end>i&&lines[end].trim().startsWith(env[0]))break;
      end++;
    }
    if(end<lines.length&&lines[end].trimEnd().endsWith(close)){
      lines[i]="$$\n"+line;
      lines[end]+="\n$$";
      i=end;
    }
  }
  return lines.join("\n");
}

// Locate native math nodes using TextView's own separators (lists, tables,
// footnotes, etc.). Searching for the TeX itself confuses repeated equations
// with one another or with a literal mention in the preceding text.
export function indexFormulas(doc:TextViewDocument,spans:FormulaSpan[]){
  type Slot=TextViewCustomNode&{type:"custom";data:FormulaSpan};
  const slots:Slot[]=[];
  function walk(nodes:(TextViewBlock|TextViewInline)[],display:boolean){
    for(let i=0;i<nodes.length;i++){
      const n=nodes[i];
      if(n.type==="math"&&n.tex.trim()){
        const slot:Slot={type:"custom",name:"formula",text:n.tex,data:{tex:n.tex,start:-1,display}};
        slots.push(slot);
        nodes[i]=slot;
        continue;
      }
      if(n.type==="details")walk(n.summary,false);
      if("content" in n&&n.content)walk(n.content,false);
      if("children" in n&&n.children)walk(n.children,true);
      if(n.type==="list")for(const item of n.items)walk(item.children,true);
      if(n.type==="table")for(const row of [n.head,...(n.rows??[])])for(const cell of row)walk(cell.content,false);
    }
  }
  walk(doc.blocks,true);
  for(const foot of doc.footnotes??[])walk(foot.children,true);
  if(!slots.length)return;
  const plain=TextView.plainText(doc);
  let token="\uE000";
  while(plain.includes(token))token+=token;
  token+="\uE001";
  for(const slot of slots)slot.text=token;
  const tagged=TextView.plainText(doc);
  let from=0,delta=0;
  for(const slot of slots){
    const at=tagged.indexOf(token,from);
    slot.text=slot.data.tex;
    if(at<0)continue;
    const start=at+delta;
    if(plain.startsWith(slot.text,start)){
      slot.data.start=start;
      spans.push(slot.data);
    }
    from=at+token.length;
    delta+=slot.text.length-token.length;
  }
}
