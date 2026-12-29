import {TextView,type TextViewInline,type TextViewBlock,type TextViewDocument} from "nsh/base";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {parseSource} from "./NoteText";
import {indexFormulas} from "./formulas";
import {appendReturn,references,type FootnoteEntry} from "./Footnotes";

export type SourceText={text:string;anchors:[number,string][];revision:string;offline:boolean;changed:boolean};
type SourcePart={text:string;owner:number;document:TextViewDocument;nav:number;anchor?:string;footnote?:FootnoteEntry};
export type SourceView={parts:SourcePart[];outline:{index:number;title:string;trail:string}[];initial:number;pct:number;plain:boolean;revision:string;footnotes:Map<string,FootnoteEntry>};

const normalize=(s:string)=>s.replace(/[\s*_~\x60#>[\]()|!\\-]+/g,"").toLowerCase();
const literal=(text:string):TextViewBlock=>({type:"paragraph",content:[{type:"text",text}]});

function hasImage(nodes:(TextViewBlock|TextViewInline)[]):boolean{
  for(const n of nodes){
    if(n.type==="image")return true;
    if("content" in n&&n.content&&hasImage(n.content))return true;
    if("children" in n&&n.children&&hasImage(n.children))return true;
    if(n.type==="details"&&hasImage(n.summary))return true;
    if(n.type==="list"&&n.items.some(item=>hasImage(item.children)))return true;
  }
  return false;
}

// Bound layout work, never reparse a substring as an independent Markdown file.
export function sourceView(raw:SourceText,cards:Card[],index:number):SourceView{
  const plain=/\.txt$/i.test(cards[0].name);
  const {text}=raw;
  const footnotes=new Map<string,FootnoteEntry>();
  const parts:SourcePart[]=[],outline:SourceView["outline"]=[],path:string[]=[];
  function add(blocks:TextViewBlock[],title?:string,level=1,anchor?:string,exact?:string){
    const document={blocks};
    if(!plain)indexFormulas(document,[]);
    const value=exact??TextView.plainText(document);
    if(title||!outline.length){
      path.length=Math.max(0,level-1);
      outline.push({index:parts.length,title:title||t("开头","Start"),trail:path.filter(Boolean).join(" / ")});
      if(title)path[level-1]=title;
    }
    parts.push({text:value,owner:0,nav:outline.length-1,document,anchor});
  }
  if(plain){
    for(let start=0;start<text.length;){
      let end=Math.min(start+2800,text.length);
      if(end<text.length){
        const line=text.lastIndexOf("\n",end-1);
        if(line>start+900)end=line+1;
        else if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;
      }
      const chunk=text.slice(start,end);
      add([literal(chunk)],chunk.trim().split("\n",1)[0].slice(0,48)||String(parts.length+1),1,undefined,chunk);
      start=end;
    }
  }else{
    const doc=parseSource(text);
    let group:TextViewBlock[]=[],length=0,title="",level=1,anchor:string|undefined;
    function flush(){
      if(group.length)add(group,title,level,anchor);
      group=[];length=0;title="";anchor=undefined;
    }
    for(let b of doc.blocks){
      if(b.type==="custom"&&b.name==="frontmatter")b={type:"codeBlock",language:"yaml",code:b.text??""};
      const body=TextView.plainText({blocks:[b]});
      if(b.type==="heading"){
        flush();title=body;level=b.level;anchor=b.anchor;
      }else if(length>1200||length>120&&length+body.length>2400)flush();
      group.push(b);length+=body.length;
      if(b.type==="codeBlock"||b.type==="table"||hasImage([b]))flush();
    }
    flush();
    if(doc.footnotes?.length){
      const origins=new Map<string,number>();
      parts.forEach((part,i)=>{
        for(const key of references(part.document))if(!origins.has(key))origins.set(key,i);
      });
      for(const foot of doc.footnotes){
        const key=foot.label.toLowerCase();
        const entry={key,number:foot.index,from:origins.get(key)??0,to:parts.length};
        footnotes.set(key,entry);
        appendReturn(foot.children,key);
        add(foot.children,undefined,1,"footnote-"+foot.index);
        parts[entry.to].footnote=entry;
      }
    }
  }
  if(!parts.length)throw new Error(t("原文件没有可显示的内容","The source file has no visible content"));

  // Locate repeated headings and continuations by body in document order.
  const hints=new Map(raw.anchors),ends:number[]=[];
  let offset=0;
  const stream=parts.map(p=>{const s=normalize(p.text);offset+=s.length;ends.push(offset);return s;}).join("");
  const starts=new Map<number,number>(),locations:number[]=[];
  const headings=outline.map(v=>normalize(v.title)),byHeading=new Map<string,number[]>();
  headings.forEach((title,i)=>{
    const ids=byHeading.get(title);
    if(ids)ids.push(i);else byHeading.set(title,[i]);
  });
  function headingAt(title:string,from:number){
    const list=byHeading.get(title);
    if(!list)return -1;
    let lo=0,hi=list.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(list[mid]<from)lo=mid+1;else hi=mid;
    }
    return list[lo]??-1;
  }
  let cursor=0,part=0,nav=0;
  for(let i=0;i<cards.length;i++){
    const c=cards[i],title=normalize(c.title.replace(/ · \d+$/,""));
    const body=normalize(hints.get(c.id)??"");
    let hit=-1;
    for(const n of [64,22,9]){
      const needle=body.slice(0,n);
      if(needle&&(hit=stream.indexOf(needle,cursor))>=0)break;
      if(body.length<=9)break;
    }
    if(hit>=0){
      while(part+1<parts.length&&ends[part]<=hit)part++;
      cursor=hit+Math.min(9,body.length);
      nav=parts[part].nav;
    }else{
      const match=headingAt(title,nav);
      if(match<0){locations.push(part);continue;}
      nav=match;part=outline[match].index;
    }
    const head=outline[nav];
    const start=headings[nav]===title&&!starts.has(head.index)?head.index:part;
    locations.push(start);
    if(!starts.has(start)||i===index)starts.set(start,i);
  }
  let owner=0;
  parts.forEach((p,i)=>{owner=starts.get(i)??owner;p.owner=owner;});
  return {parts,outline,initial:locations[index]??0,pct:0,plain,revision:raw.revision,footnotes};
}

export function sourceMatches(parts:{text:string}[],query:string){
  const q=query.trim().toLowerCase();
  const rows:{index:number;local:number}[]=[];
  const ranges=new Map<number,{start:number;end:number}[]>();
  if(q)parts.forEach((p,index)=>{
    const text=p.text.toLowerCase(),matches:{start:number;end:number}[]=[];
    for(let start=text.indexOf(q);start>=0;start=text.indexOf(q,start+q.length)){
      rows.push({index,local:matches.length});
      matches.push({start,end:start+q.length});
    }
    if(matches.length)ranges.set(index,matches);
  });
  return {ranges,rows};
}
