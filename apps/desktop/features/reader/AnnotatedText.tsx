import { Clipboard,computed,effect,platform,signal,Text,View,windowSize } from "nsh";
import { TextView,type TextViewBlock,type TextViewInline,type TextViewCodeBlock,type TextViewDocument,type TextViewRef,type TextViewStyles } from "nsh/base";
import { row,palette,Button,hint } from "../../Ui";
import { tr } from "../i18n";
import type { Mark,Study } from "../study/study";

export function quoteRange(text:string,m:Mark){
  if(!m.quote)return null;
  const start=text.startsWith(m.quote,m.start)?m.start:text.indexOf(m.quote);
  if(start<0 || (start!==m.start && text.indexOf(m.quote,start+1)>=0))return null;
  return {start,end:start+m.quote.length};
}

export function wideCode(code:string){
  return platform.os==="android"&&code.split("\n").some(line=>line.length*9>windowSize().width-80);
}

function Code(p:{block:TextViewCodeBlock;styles:TextViewStyles}){
  const expanded=signal(false),copy=signal("");
  const lines=computed(()=>p.block.code.split("\n"));
  const shown=()=>lines().length>14&&!expanded()?lines().slice(0,8).join("\n"):p.block.code;
  async function copyAll(){
    try{copy.set(await Clipboard.writeText(p.block.code)==="failed"?tr("复制失败"):tr("已复制"));}
    catch{copy.set(tr("复制失败"));}
    setTimeout(()=>copy.set(""),1800);
  }
  return <View style={{gap:6,paddingVertical:6}}>
    <View style={row}>
      <Text style={{...hint(),flex:1,numberOfLines:1}}>{(p.block.language||tr("代码"))+" · "+tr("{0} 行",lines().length)}</Text>
      {lines().length>14?<Button id="code-toggle" label={expanded()?tr("收起代码"):tr("展开代码")} press={()=>expanded.set(!expanded())}/>:null}
      <Button id="code-copy" label={copy()||tr("复制代码")} press={()=>void copyAll()}/>
    </View>
    <View onTouchStart={e=>{
      if(wideCode(shown()))e.stopPropagation();
    }}>
      <TextView selectable document={{blocks:[{type:"codeBlock",code:shown(),language:p.block.language}]}}
        styles={p.styles} codeBlockLanguageLabel={false}/>
    </View>
  </View>;
}
// TextView reports a URL, not a character offset, on a native context-menu click.
// Decorate the actual inline runs without altering the document used for copying,
// offset calculations or storage. Internal targets are never sent to the OS.
type Hit={start:number;end:number;mark:Mark};
function hitDocument(doc:TextViewDocument,plain:string,hits:Hit[]){
  if(!hits.length)return {doc,mixed:false};
  let offset=0,mixed=false;
  function parts(nodes:TextViewInline[],inside=false):TextViewInline[]{
    const out:TextViewInline[]=[];
    for(const n of nodes){
      if(n.type==="link")mixed=true;
      if("content" in n && n.content){
        out.push({...n,content:parts(n.content,inside||n.type==="link")});
        continue;
      }
      const text=n.type==="text"||n.type==="keyboard"?n.text:n.type==="code"?n.code:"";
      const at=text?plain.indexOf(text,offset):-1;
      if(at<0){out.push(n);continue;}
      offset=at+text.length;
      if(inside||n.type!=="text"){out.push(n);continue;}
      let pos=at;
      for(const h of hits){
        if(h.start>=offset)break;
        if(h.end<=pos)continue;
        if(pos<h.start)out.push({type:"text",text:plain.slice(pos,h.start)});
        const end=Math.min(offset,h.end);
        out.push({type:"link",url:"feedlearn-mark:"+h.mark.id,content:[{type:"text",text:plain.slice(Math.max(h.start,pos),end)}]});
        pos=end;
      }
      if(pos<offset)out.push({type:"text",text:plain.slice(pos,offset)});
    }
    return out;
  }
  function walk(blocks:TextViewBlock[]){
    for(const b of blocks){
      if(b.type==="codeBlock"||b.type==="math"){
        const text=TextView.plainText({blocks:[b]}),at=plain.indexOf(text,offset);
        if(at>=0)offset=at+text.length;
        continue;
      }
      if(b.type==="details")b.summary=parts(b.summary);
      if("content" in b && b.content)b.content=parts(b.content);
      if("children" in b && b.children)walk(b.children);
      if(b.type==="list")for(const item of b.items)walk(item.children);
      if(b.type==="table")for(const cells of [b.head,...(b.rows??[])])for(const cell of cells)cell.content=parts(cell.content);
    }
  }
  const copy:TextViewDocument=JSON.parse(JSON.stringify(doc));
  walk(copy.blocks);
  for(const foot of copy.footnotes??[])walk(foot.children);
  return {doc:copy,mixed};
}

export function AnnotatedText(p:{study:Study;block:string;document:TextViewDocument;styles:TextViewStyles;link?:(s:string)=>void}){
  const s=p.study;
  let view:TextViewRef|undefined;
  const plain=computed(()=>TextView.plainText(p.document));
  const hits=computed(()=>s.marks().filter(m=>m.anchor===p.block).flatMap(m=>{
    const r=quoteRange(plain(),m);return r?[{...r,mark:m}]:[];
  }).sort((a,b)=>a.start-b.start));
  const ranges=computed(()=>hits().map(({start,end})=>({start,end})));
  const rendered=computed(()=>hitDocument(p.document,plain(),hits()));
  const target=(url?:string|null)=>hits().find(h=>"feedlearn-mark:"+h.mark.id===url)?.mark;
  const menu=computed(()=>{
    const internal=hits().length&&!rendered().mixed;
    return [
      {id:"copy",label:tr("复制")},
      ...(internal?[{id:"openLink",label:tr("取消高亮")}]:[{id:"openLink"},{id:"copyLink"}]),
      ...(!internal&&hits().length?[{id:"unmark",label:tr("取消高亮")}]:[]),
      ...(!internal||s.selection()?[{id:"highlight",label:tr("高亮")}]:[]),
      {id:"memo",label:tr("添加批注")}
    ];
  });
  effect(()=>{
    const m=s.focus();
    if(!m||m.anchor!==p.block)return;
    const range=quoteRange(plain(),m);
    if(!range)return;
    const timer=setTimeout(()=>view?.revealRange(range),80);
    return ()=>clearTimeout(timer);
  });
  return <TextView ref={node=>{view=node;}} testID={"text-"+p.block} selectable
    document={rendered().doc} styles={{...p.styles,searchMatch:{backgroundColor:"#f5cf5570"}}} links="report"
    onLinkPress={e=>{if(!e.url.startsWith("feedlearn-mark:"))p.link?.(e.url);}}
    renderCodeBlock={block=><Code block={block} styles={p.styles}/>}
    searchMatches={ranges()}
    onSelectionChange={e=>{
      if(!e.dragging && e.text.trim())s.select(e.text,e.start??Math.max(0,plain().indexOf(e.text)),p.block);
    }}
    contextMenu={menu()}
    onContextMenuSelect={e=>{
      const m=target(e.url);
      if(e.id==="openLink" && m && !rendered().mixed)s.unhighlight(m);
      if(e.id==="unmark"){
        const match=m??s.match();
        if(match)s.unhighlight(match);else s.showDrawer();
      }
      if(e.id==="memo"){if(m)s.edit(m);else s.annotate();}
      if(e.id==="highlight"&&!m)s.annotate(true);
    }}/>;
}

export function PlainText(p:{study:Study;block:string;text:string;style:TextViewStyles["root"]}){
  return <AnnotatedText study={p.study} block={p.block} styles={{root:p.style,paragraph:{marginBottom:0}}}
    document={{blocks:[{type:"paragraph",content:[{type:"text",text:p.text}]}]}}/>;
}
