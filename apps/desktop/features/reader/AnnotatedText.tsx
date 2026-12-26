import {findRanges} from "../search/find";
import {HorizontalBlock,type HorizontalEdges} from "./HorizontalBlock";
import { Clipboard,computed,effect,signal,Text,View } from "nsh";
import { TextView,type TextViewBlock,type TextViewInline,type TextViewCodeBlock,type TextViewDocument,type TextViewRef,type TextViewStyles } from "nsh/base";
import { row,palette,Button,hint } from "../../Ui";
import { tr,local as t } from "../i18n";
import type { Mark,Study } from "../study/study";

import {quoteRange} from "../study/Practice";
export {quoteRange} from "../study/Practice";

const searchColors=()=>({searchMatch:{backgroundColor:palette().match},currentSearchMatch:{backgroundColor:palette().activeMatch}});
export function Code(p:{horizontal?:HorizontalEdges;block:TextViewCodeBlock;styles:TextViewStyles;words:string[];at?:number}){
  const matches=computed(()=>findRanges(p.block.code,p.words));
  const selected=()=>{
    if(p.at===undefined)return null;
    const offset=p.at-Number(p.block.id);
    const i=matches().findIndex(m=>m.start===offset);
    return i<0?null:i;
  };
  let matched:TextViewRef|undefined;
  effect(()=>{
    const i=selected(),range=i===null?null:matches()[i];
    if(!range)return;
    const timer=setTimeout(()=>matched?.revealRange(range),120);
    return ()=>clearTimeout(timer);
  });
  const wrap=signal(false),expanded=signal(false),copy=signal("");
  const lines=computed(()=>p.block.code.split("\n"));
  const shown=()=>lines().length>14&&!expanded()?lines().slice(0,8).join("\n"):p.block.code;
  async function copyAll(){
    try{copy.set(await Clipboard.writeText(p.block.code)==="failed"?tr("复制失败"):tr("已复制"));}
    catch{copy.set(tr("复制失败"));}
    setTimeout(()=>copy.set(""),1800);
  }
  const code=()=><TextView selectable document={{blocks:[{type:"codeBlock",code:shown(),language:p.block.language}]}}
    styles={p.styles} codeBlockLanguageLabel={false}/>;
  return <View style={{gap:8,paddingVertical:8}}>
    <View style={{...row,flexWrap:"wrap",gap:4}}>
      <Text style={{...hint(),flexGrow:1,numberOfLines:1}}>{(p.block.language||tr("代码"))+" · "+tr("{0} 行",lines().length)}</Text>
      {!matches().length&&lines().length>14?<Button id="code-toggle" label={expanded()?tr("收起代码"):tr("展开代码")} press={()=>expanded.set(!expanded())}/>:null}
      {!matches().length&&lines().some(s=>s.length>30)?<Button id="code-wrap" label={wrap()?t("横向滚动","Scroll"):t("换行","Wrap")} selected={wrap()} press={()=>wrap.set(!wrap())}/>:null}
      <Button id="code-copy" label={copy()||tr("复制代码")} press={()=>void copyAll()}/>
    </View>
    {matches().length?<View testID="code-hits" style={{padding:12,backgroundColor:palette().control,borderRadius:6}}>
      <TextView ref={v=>{matched=v;}} selectable document={{blocks:[{type:"paragraph",content:[{type:"text",text:p.block.code}]}]}}
        styles={{...searchColors(),root:{...p.styles.root,fontFamily:"Consolas",color:palette().ink},paragraph:{marginBottom:0}}}
        searchMatches={matches()} currentSearchMatch={selected()}/>
    </View>:wrap()?<View style={{padding:12,backgroundColor:palette().control,borderRadius:7}}>
      <TextView selectable document={{blocks:[{type:"paragraph",content:[{type:"text",text:shown()}]}]}} styles={{root:{...p.styles.root,fontFamily:"Consolas",lineHeight:24,color:palette().ink},paragraph:{marginBottom:0}}}/>
    </View>:p.horizontal?<HorizontalBlock edges={p.horizontal} index={0} identity={String(p.block.id??0)}>{code()}</HorizontalBlock>:code()}
  </View>;
}
// TextView reports a URL, not a character offset, on a native context-menu click.
// Decorate the actual inline runs without altering the document used for copying,
// offset calculations or storage. Internal targets are never sent to the OS.
type Hit={start:number;end:number;mark:Mark};
function hitDocument(doc:TextViewDocument,plain:string,hits:Hit[],searching:boolean){
  if(!hits.length&&!searching)return {doc,mixed:false};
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
        if(searching&&b.type==="codeBlock")b.id=String(plain.indexOf(b.code,offset));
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

export function AnnotatedText(p:{horizontal?:HorizontalEdges;study:Study;block:string;document:TextViewDocument;styles:TextViewStyles;link?:(s:string)=>void}){
  const s=p.study;
  const views=new Map<number,TextViewRef>();
  const plain=computed(()=>TextView.plainText(p.document));
  const hits=computed(()=>s.marks().filter(m=>m.anchor===p.block).flatMap(m=>{
    const r=quoteRange(plain(),m);return r?[{...r,mark:m}]:[];
  }).sort((a,b)=>a.start-b.start));
  const found=computed(()=>{
    if(!s.find.words().length)return [];
    if(!s.find.codeOnly())return findRanges(plain(),s.find.words());
    const results:{start:number;end:number}[]=[];
    let offset=0;
    function collect(blocks:TextViewBlock[]){
      for(const b of blocks){
        if(b.type==="codeBlock"){
          const start=plain().indexOf(b.code,offset);
          if(start<0)continue;
          for(const range of findRanges(b.code,s.find.words()))results.push({start:start+range.start,end:start+range.end});
          offset=start+b.code.length;
        }else if(b.type==="list"){for(const item of b.items)collect(item.children);}
        else if("children" in b&&b.children)collect(b.children);
        else{
          const chunk=TextView.plainText({blocks:[b]});
          const start=plain().indexOf(chunk,offset);
          if(start>=0)offset=start+chunk.length;
        }
      }
    }
    collect(p.document.blocks);
    return results;
  });
  effect(()=>s.find.register(p.block,found()));
  const ranges=computed(()=>[...found(),...hits().map(({start,end})=>({start,end}))]);
  const active=()=>s.find.current()?.name===p.block?s.find.current():undefined;
  function activeIndex(base:number,end:number){
    const at=active();
    if(!at||at.start<base||at.end>end)return null;
    return found().filter(r=>r.start>=base&&r.end<=end).findIndex(r=>r.start===at.start);
  }
  const rendered=computed(()=>hitDocument(p.document,plain(),hits(),!!found().length));
  const target=(url?:string|null)=>hits().find(h=>"feedlearn-mark:"+h.mark.id===url)?.mark;
  const menu=computed(()=>{
    const internal=hits().length&&!rendered().mixed;
    return [
      {id:"copy",label:tr("复制")},
      ...(internal?[{id:"openLink",label:tr("取消高亮")}]:[{id:"openLink"},{id:"copyLink"}]),
      ...(!internal&&hits().length?[{id:"unmark",label:tr("取消高亮")}]:[]),
      ...(!internal||s.selection()?[{id:"highlight",label:tr("高亮")}]:[]),
      {id:"memo",label:tr("添加批注")},
      {id:"cover",label:s.coverLabel()}
    ];
  });
  effect(()=>{
    const m=s.focus();
    const range=active()??(m?.anchor===p.block?quoteRange(plain(),m):null);
    if(!range)return;
    const timer=setTimeout(()=>{
      let base=0;
      for(const offset of views.keys())if(offset<=range.start&&offset>base)base=offset;
      views.get(base)?.revealRange({start:range.start-base,end:range.end-base});
    },80);
    return ()=>clearTimeout(timer);
  });
  const text=(doc:()=>TextViewDocument,base=0,end=Infinity)=><TextView ref={node=>{views.set(base,node);}}
    testID={"text-"+p.block+(base?"-"+base:"")} selectable document={doc()} styles={{...p.styles,...searchColors()}} links="report"
    onLinkPress={e=>{
      if(!e.url.startsWith("feedlearn-mark:")){p.link?.(e.url);return;}
      const m=target(e.url);
      if(s.phone&&m&&!s.binding()){s.selection.set(null);s.focus.set(m);s.showDrawer();}
    }}
    renderCodeBlock={block=><Code horizontal={p.horizontal} block={block} styles={p.styles} words={s.find.words()} at={active()?.start}/>}
    currentSearchMatch={activeIndex(base,end)}
    searchMatches={ranges().filter(r=>r.start>=base&&r.end<=end).map(r=>({start:r.start-base,end:r.end-base}))}
    onSelectionChange={e=>{
      if(!e.dragging && e.text.trim())s.select(e.text,e.start!=null?base+e.start:Math.max(0,plain().indexOf(e.text,base)),p.block);
    }}
    contextMenu={menu()}
    onContextMenuSelect={e=>{
      const m=target(e.url);
      if(e.id==="openLink" && m && !rendered().mixed)s.unhighlight(m);
      if(e.id==="unmark"){
        const match=m??s.match();
        if(match)s.unhighlight(match);else s.showDrawer();
      }
      if(e.id==="cover")s.toggleCover(m);
      if(e.id==="memo"){if(m)s.edit(m);else s.annotate();}
      if(e.id==="highlight"&&!m)s.annotate(true);
    }}/>;

  // Keep selection and highlight offsets relative to the original Markdown
  // block, including the separators TextView inserts between its children.
  const parts=computed(()=>{
    const doc=rendered().doc;
    if(doc.footnotes?.length||!doc.blocks.some(b=>b.type==="table"))return null;
    const groups:TextViewDocument[]=[];
    for(const b of doc.blocks){
      const prev=groups[groups.length-1];
      if(!prev||b.type==="table"||prev.blocks[0].type==="table")groups.push({blocks:[b]});
      else prev.blocks.push(b);
    }
    let pos=0;
    return groups.map(part=>{
      const chunk=TextView.plainText(part);
      const base=Math.max(pos,plain().indexOf(chunk,pos));
      pos=base+chunk.length;
      return {part,base,end:pos};
    });
  });
  return <View style={{gap:12}}>{parts()?parts()!.map(({part,base,end},i)=>{
    const node=text(()=>part,base,end);
    const b=part.blocks[0];
    const column=()=>{
      const match=active();
      if(b.type!=="table"||!match||match.start<base||match.start>=end)return null;
      const rows=[b.head,...(b.rows??[])];
      let offset=base;
      for(const cells of rows){
        for(let j=0;j<cells.length;j++){
          const value=TextView.plainText({blocks:[{type:"paragraph",content:cells[j].content}]});
          if(!value.length)continue;
          const start=plain().indexOf(value,offset);
          if(start<0)continue;
          if(match.start>=start&&match.start<start+value.length)return (j+0.5)/cells.length;
          offset=start+value.length;
        }
      }
      return null;
    };
    return b.type==="table"&&p.horizontal?<HorizontalBlock edges={p.horizontal} table index={i} column={column}>{node}</HorizontalBlock>:node;
  }):text(()=>rendered().doc)}</View>;
}

export function PlainText(p:{study:Study;block:string;text:string;style:TextViewStyles["root"]}){
  return <AnnotatedText study={p.study} block={p.block} styles={{root:p.style,paragraph:{marginBottom:0}}}
    document={{blocks:[{type:"paragraph",content:[{type:"text",text:p.text}]}]}}/>;
}
