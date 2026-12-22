import { Clipboard,computed,effect,signal,Text,View } from "nsh";
import { TextView,type TextViewCodeBlock,type TextViewDocument,type TextViewRef,type TextViewStyles } from "nsh/base";
import { row,palette,Button,hint } from "../../Ui";
import { tr } from "../i18n";
import type { Mark,Study } from "../study/study";

export function quoteRange(text:string,m:Mark){
  if(!m.quote)return null;
  const start=text.startsWith(m.quote,m.start)?m.start:text.indexOf(m.quote);
  if(start<0 || (start!==m.start && text.indexOf(m.quote,start+1)>=0))return null;
  return {start,end:start+m.quote.length};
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
    <TextView selectable document={{blocks:[{type:"codeBlock",code:shown(),language:p.block.language}]}}
      styles={p.styles} codeBlockLanguageLabel={false}/>
  </View>;
}
export function AnnotatedText(p:{study:Study;block:string;document:TextViewDocument;styles:TextViewStyles;link?:(s:string)=>void}){
  const s=p.study;
  let view:TextViewRef|undefined;
  const plain=computed(()=>TextView.plainText(p.document));
  const ranges=computed(()=>s.marks().filter(m=>m.anchor===p.block).flatMap(m=>{
    const r=quoteRange(plain(),m);return r?[r]:[];
  }));
  effect(()=>{
    const m=s.focus();
    if(!m||m.anchor!==p.block)return;
    const range=quoteRange(plain(),m);
    if(!range)return;
    const timer=setTimeout(()=>view?.revealRange(range),80);
    return ()=>clearTimeout(timer);
  });
  return <TextView ref={node=>{view=node;}} testID={"text-"+p.block} selectable
    document={p.document} styles={p.styles} links="report" onLinkPress={e=>p.link?.(e.url)}
    renderCodeBlock={block=><Code block={block} styles={p.styles}/>}
    searchMatches={ranges()}
    onSelectionChange={e=>{
      if(!e.dragging && e.text.trim())s.select(e.text,e.start??Math.max(0,plain().indexOf(e.text)),p.block);
    }}
    contextMenu={[{id:"openLink"},{id:"copyLink"},{id:"copy"},{id:"highlight",label:tr("高亮")},{id:"memo",label:tr("批注")}]}
    onContextMenuSelect={e=>{if(e.id==="memo"||e.id==="highlight")s.annotate(e.id==="highlight");}}/>;
}

export function PlainText(p:{study:Study;block:string;text:string;style:TextViewStyles["root"]}){
  return <AnnotatedText study={p.study} block={p.block} styles={{root:p.style,paragraph:{marginBottom:0}}}
    document={{blocks:[{type:"paragraph",content:[{type:"text",text:p.text}]}]}}/>;
}
