import {ReadingTable} from "./ReadingTable";
import {Callout,type AlertKind} from "./Callout";
import {FootnoteReturn} from "./Footnotes";
import {InlineLink} from "./NotePanel";
import type {NoteLink} from "./noteContext";
import {codeInk} from "./codeInk";
import {showMenu} from "../ActionMenu";
import {findRanges} from "../search/find";
import {HorizontalBlock,type HorizontalEdges} from "./HorizontalBlock";
import {Formula} from "./Formula";
import type {FormulaSpan} from "./formulas";
import { Clipboard,computed,effect,signal,Text,View,platform,Scroll } from "nsh";
import { TextView,type TextViewProps,type TextViewCustomNode,type TextViewSelectionEvent,type TextViewBlock,type TextViewInline,type TextViewCodeBlock,type TextViewDocument,type TextViewRef,type TextViewStyles } from "nsh/base";
import {Icon} from "../../Art";
import { clickable, row,palette,Button,focusRing,HintView } from "../../Ui";
import { tr,local as t } from "../i18n";
import type { Study } from "../study/study";

import {passageRuns,type PassageRun} from "../study/passageRuns";
import {quoteRange,passageBlock} from "../study/Practice";
export {quoteRange} from "../study/Practice";

const searchColors=()=>({searchMatch:{backgroundColor:palette().match},currentSearchMatch:{backgroundColor:palette().activeMatch}});
const languages:Record<string,string>={js:"JavaScript",javascript:"JavaScript",ts:"TypeScript",typescript:"TypeScript",py:"Python",python:"Python",rs:"Rust",rust:"Rust",ini:"INI",json:"JSON",css:"CSS",html:"HTML",sql:"SQL",sh:"Shell",bash:"Bash",yaml:"YAML",cpp:"C++",cs:"C#",go:"Go",java:"Java",xml:"XML",md:"Markdown"};
// Keep continuation marks outside the selectable document. The layout callback
// includes empty lines but excludes the newline between two source lines.
function codeGutter(source:string[],visual:{text:string}[]){
  let index=0,offset=0;
  const labels:string[]=[],marks:string[]=[];
  for(const line of visual){
    labels.push(offset?"":String(index+1));
    marks.push(offset?"↪︎":"");
    offset+=line.text.replace(/[\r\n]+$/,"").length;
    if(offset>=(source[index]?.length??0)){index++;offset=0;}
  }
  return {labels:labels.join("\n"),marks:marks.join("\n")};
}
// Some text hosts report the whole string as one layout line even when the
// measured height spans several rows. Measure each source line in that case.
function CodeRowProbe(p:{text:string;styles:TextViewStyles;leading:number;report:(labels:string,marks:string)=>void}){
  const source=computed(()=>p.text.split("\n"));
  const byHeight=signal(false);
  const counts=computed(()=>({rows:source().map(()=>0),pending:source().length}));
  function height(i:number,h:number){
    const state=counts(),rows=state.rows;
    const count=Math.max(1,Math.round(h/p.leading));
    if(i>=rows.length||rows[i]===count)return;
    if(!rows[i])state.pending--;
    rows[i]=count;
    if(state.pending)return;
    p.report(rows.map((n,j)=>String(j+1)+"\n".repeat(n-1)).join("\n"),
      rows.map(n=>"\n↪︎".repeat(n-1)).join("\n"));
  }
  return <View accessibilityElementsHidden style={{position:"absolute",left:16,right:16,top:0,opacity:0,pointerEvents:"none"}}>
    {byHeight()?source().map((line,i)=><Text style={[p.styles.codeBlockCode,{userSelect:"none"}]}
      onLayout={e=>height(i,e.bounds.size.height)}>{line||" "}</Text>):
      <Text style={[p.styles.codeBlockCode,{userSelect:"none"}]} onTextLayout={e=>{
        if(e.lines.length===1){byHeight.set(true);return;}
        const result=codeGutter(source(),e.lines);
        p.report(result.labels,result.marks);
      }}>{p.text}</Text>}
  </View>;
}
export function Code(p:{
  select?:(e:TextViewSelectionEvent,node?:TextViewRef)=>void;
  content?:(length:number)=>TextViewInline[]|undefined;
  renderPassage?:TextViewProps["renderCustom"];
  entire?:boolean;preview?:boolean;horizontal?:HorizontalEdges;block:TextViewCodeBlock;styles:TextViewStyles;words:string[];at?:number}){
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
  const mobile=()=>!!p.horizontal||platform.os==="android";
  const language=()=>{
    const name=p.block.language||tr("代码"),key=name.toLowerCase();
    return Object.hasOwn(languages,key)?languages[key]:name;
  };
  const lines=computed(()=>p.block.code.split("\n"));
  const folded=()=>!p.entire&&!p.preview&&!matches().length&&lines().length>14&&!expanded();
  const reflow=()=>wrap()||matches().length>0;
  const labels=signal(""),marks=signal("");
  const shown=()=>folded()?lines().slice(0,8).join("\n"):p.block.code;
  const numbers=computed(()=>reflow()?labels():Array.from({length:folded()?8:lines().length},(_,index)=>index+1).join("\n"));
  const leading=()=>{
    const st=p.styles.codeBlockCode;
    return st&&"lineHeight" in st&&st.lineHeight||24;
  };
  const gutter=()=>(mobile()?24:40)+Math.max(0,String(lines().length).length-2)*7;
  const gutterStyle=()=>({width:gutter(),paddingRight:mobile()?2:4,textAlign:"right",lineHeight:leading(),userSelect:"none",pointerEvents:"none"} as const);
  async function copyAll(){
    try{copy.set(await Clipboard.writeText(p.block.code)==="failed"?tr("复制失败"):tr("已复制"));}
    catch{copy.set(tr("复制失败"));}
    setTimeout(()=>copy.set(""),1800);
  }
  // Measure the unwrapped block with its real font, padding and visible lines.
  // Keep the native code renderer for both modes, including syntax colors.
  const viewport=signal(0),natural=signal(0);
  const overflow=()=>viewport()>0&&natural()>viewport()+2;
  const selectedText=(e:TextViewSelectionEvent)=>p.select?.(e,matched);
  const content=computed(()=>{
    const value=shown(),parts=p.content?.(value.length);
    if(!parts&&!matches().length)return;
    return codeInk(value,parts??[{type:"text",text:value}],p.block.language??"",palette().darkMode);
  });
  const code=()=><TextView ref={v=>{matched=v;}} onSelectionChange={selectedText} selectable={!p.preview}
    renderCustom={p.renderPassage} document={{blocks:[{type:"codeBlock",code:shown(),content:content(),wrap:wrap(),language:p.block.language}]}}
    styles={p.styles} codeBlockLanguageLabel={false}/>;
  const unwrapped=()=><View testID="code-extent" style={{flexShrink:0,minWidth:"100%"}}
    onLayout={e=>natural.set(e.bounds.size.width)}>{code()}</View>;
  const wrapLabel=()=>wrap()?t("横向滚动","Scroll sideways"):t("自动换行","Wrap lines");
  const tool=()=>({width:mobile()?44:32,height:mobile()?44:32,alignItems:"center",justifyContent:"center",
    borderRadius:6,...clickable} as const);
  return <View testID="code-block" style={{marginVertical:8,borderRadius:10,borderWidth:1,borderColor:palette().codeEdge,
    backgroundColor:palette().codePaper,overflow:"hidden",paddingBottom:mobile()?6:0}}>
    <View style={{...row,gap:0,height:mobile()?44:36,paddingHorizontal:mobile()?4:8}}>
      <View style={{...row,flex:1,gap:mobile()?6:8,pointerEvents:"none"}}>
        {[0,1,2].map(i=><View style={{marginLeft:i===0?(mobile()?8:10):0,width:mobile()?8:10,height:mobile()?8:10,borderRadius:5,backgroundColor:palette().codeDot}}/>)}
      </View>
      <View style={{...row,gap:6,maxWidth:"38%",justifyContent:"center"}}>
        {!copy()?<Icon name="code" color={palette().codeHint} size={14}/>:null}
        <Text style={{color:copy()?palette().body:palette().codeHint,fontSize:12,numberOfLines:1,flexShrink:1}}>{copy()||language()}</Text>
      </View>
      <View testID="code-tools" style={{...row,flex:1,gap:0,justifyContent:"flex-end"}}>
        {!matches().length&&(wrap()||overflow())?<HintView role="button" testID="code-wrap" accessibilityLabel={wrapLabel()}
          accessibilityState={{selected:wrap()}} focusVisibleStyle={focusRing()} hint={wrapLabel()}
          style={tool()} hoverStyle={{backgroundColor:palette().control}} pressedStyle={{opacity:0.68}}
          onPress={()=>wrap.set(!wrap())}><Icon name={wrap()?"unwrap":"wrap"} size={16} color={wrap()?palette().accent:palette().codeHint}/></HintView>:null}
        {!p.preview?<HintView role="button" testID="code-copy" accessibilityLabel={copy()||tr("复制代码")} focusVisibleStyle={focusRing()}
          hint={copy()||tr("复制代码")} style={tool()} hoverStyle={{backgroundColor:palette().control}}
          pressedStyle={{opacity:0.68}} onPress={()=>void copyAll()}>
          <Icon name={copy()===tr("已复制")?"tick":"clipboard"} size={16} color={copy()?palette().accent:palette().codeHint}/>
        </HintView>:null}
      </View>
    </View>
    <View style={{flexDirection:"row",alignItems:"center"}}>
      <View accessibilityElementsHidden selectable={false} style={{width:gutter(),pointerEvents:"none"}}>
        <Text testID="line-numbers" style={{...gutterStyle(),fontVariant:"tabular-nums",
          fontFamily:platform.os==="android"?"monospace":"Consolas",fontSize:12,color:palette().codeHint}}>{numbers()}</Text>
        {reflow()&&marks().includes("↪")?<Text testID="code-continuation"
          style={{...gutterStyle(),position:"absolute",top:0,left:0,fontSize:16,color:palette().accent}}>{marks()}</Text>:null}
      </View>
      <View testID="code-viewport" onLayout={e=>viewport.set(e.bounds.size.width)} style={{flex:1,overflow:"hidden"}}>
        {matches().length?<View testID="code-hits" style={{paddingHorizontal:16,paddingVertical:14}}>
          <TextView ref={v=>{matched=v;}} onSelectionChange={selectedText} selectable renderCustom={p.renderPassage}
            document={{blocks:[{type:"paragraph",content:content()??[{type:"text",text:p.block.code}]}]}}
            styles={{...searchColors(),root:[p.styles.root,p.styles.codeBlockCode,{color:palette().ink}],paragraph:{marginBottom:0}}}
            searchMatches={matches()} currentSearchMatch={selected()}/>
        </View>:wrap()?<View testID="wrapped-code">{code()}</View>:
          p.horizontal?<HorizontalBlock edges={p.horizontal} index={0} identity={String(p.block.id??0)}>{unwrapped()}</HorizontalBlock>:
          <Scroll horizontal style={{flexGrow:0}}>{unwrapped()}</Scroll>}
        {/* TextView has no line callback. Match its 16pt code inset and monospace metrics only during reflow. */}
        {reflow()?<CodeRowProbe text={shown()} styles={p.styles} leading={leading()}
          report={(rows,arrows)=>{labels.set(rows);marks.set(arrows);}}/>:null}
      </View>
    </View>
    {!p.entire&&!p.preview&&!matches().length&&lines().length>14?<View style={{alignSelf:"center",marginBottom:8}}>
      <Button quiet id="code-toggle" label={expanded()?tr("收起代码"):tr("展开代码")} press={()=>expanded.set(!expanded())}/>
    </View>:null}
  </View>;
}
// Rendering must preserve the underlying text for copying and selection offsets.
function markedRuns(plain:string,at:number,offset:number,hits:PassageRun[],code=false){
  const out:TextViewInline[]=[];
  let pos=at;
  for(let index=0;index<hits.length;index++){
    const h=hits[index];
    if(h.start>=offset)break;
    if(h.end<=pos)continue;
    if(pos<h.start)out.push({type:"text",text:plain.slice(pos,h.start)});
    const end=Math.min(offset,h.end);
    const value=plain.slice(Math.max(h.start,pos),end);
    out.push({type:"custom",name:"passage",data:index,text:value,attributes:{end:code?"":String(end)}});
    pos=end;
  }
  if(pos<offset)out.push({type:"text",text:plain.slice(pos,offset)});
  return out;
}
function hitDocument(doc:TextViewDocument,plain:string,hits:PassageRun[],searching:boolean,preview:boolean){
  if(!hits.length&&!searching&&!doc.blocks.some(b=>b.type==="codeBlock"||b.type==="list"||"children" in b))return doc;
  let offset=0;
  // The trial drawer floats over the original. Mask the same formula behind
  // it, including its accessible/copy text, until the trial is closed.
  function hide(node:TextViewCustomNode){
    if(!preview||node.name!=="formula")return;
    const f=node.data as FormulaSpan;
    if(!hits.some(h=>h.cover&&h.start<f.start+f.tex.length&&h.end>f.start))return;
    node.name="formula-blank";
    node.data=f.display;
    node.text=" ".repeat(f.tex.length);
  }
  function parts(nodes:TextViewInline[],inside=false):TextViewInline[]{
    const out:TextViewInline[]=[];
    for(const n of nodes){
      if("content" in n && n.content){
        out.push({...n,content:parts(n.content,inside||n.type==="link")});
        continue;
      }
      const text=n.type==="text"||n.type==="keyboard"?n.text:n.type==="code"?n.code:n.type==="custom"?n.text??"":"";
      const at=text?plain.indexOf(text,offset):-1;
      if(at<0){out.push(n);continue;}
      offset=at+text.length;
      if(n.type==="custom")hide(n);
      if(inside||n.type!=="text"){out.push(n);continue;}
      out.push(...markedRuns(plain,at,offset,hits));
    }
    return out;
  }
  function walk(blocks:TextViewBlock[]){
    for(const b of blocks){
      if(b.type==="codeBlock"||b.type==="math"||b.type==="custom"&&b.name==="formula"){
        const text=TextView.plainText({blocks:[b]}),at=plain.indexOf(text,offset);
        if(b.type==="codeBlock")b.id=String(Math.max(0,plain.indexOf(b.code,offset)));
        if(b.type==="custom")hide(b);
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
  return copy;
}

export function AnnotatedText(p:{matches?:{start:number;end:number}[];chosen?:number;query?:string;image?:TextViewProps["renderImage"];diagram?:(code:string)=>ReturnType<typeof View>;readOnly?:boolean;anchor?:(target:string)=>boolean;bookCard?:number;sourceOffset?:number;horizontal?:HorizontalEdges;study:Study;block:string;document:TextViewDocument;styles:TextViewStyles;link?:(s:string)=>void}){
  const s=p.study;
  const views=new Map<number,TextViewRef>();
  const plain=computed(()=>TextView.plainText(p.document));
  const hits=computed(()=>{
    if(p.readOnly)return [];
    const entries=p.bookCard?s.passageMarks(p.bookCard):s.visibleMarks();
    const matches=entries.flatMap(m=>{
      if(passageBlock(m)!==p.block)return [];
      const start=m.start-(p.sourceOffset??0);
      const range=quoteRange(plain(),{...m,start});
      return range?[{...range,mark:m}]:[];
    });
    return passageRuns(matches);
  });
  const found=computed(()=>{
    if(p.readOnly)return p.matches??[];
    if(p.bookCard||!s.find.words().length)return [];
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
  effect(()=>{if(!p.bookCard)return s.find.register(p.block,found());});

  const active=()=>p.readOnly?found()[p.chosen??-1]:!p.bookCard&&s.find.current()?.name===p.block?s.find.current():undefined;
  function activeIndex(base:number,end:number){
    const at=active();
    if(!at||at.start<base||at.end>end)return null;
    return found().filter(r=>r.start>=base&&r.end<=end).findIndex(r=>r.start===at.start);
  }
  const rendered=computed(()=>hitDocument(p.document,plain(),hits(),!!found().length,s.previewAnswer()));
  const menu=computed(()=>[
    {id:"copy",label:tr("复制")},
    ...(s.selection()?[{id:"cite",label:t("复制并附带出处","Copy with source")},{id:"cite-md",label:t("带出处复制为 Markdown","Copy as Markdown with source")},
      ...(s.selection()!.quote.length<=4096?[{id:"verify",label:s.context.find(s.selection()!)?t("已核实","Verified"):t("需要核实","Needs verification")}]:[])]:[]),
    {id:"openLink",label:t("打开链接","Open link")},{id:"copyLink",label:t("复制链接地址","Copy link address")},
    {id:"highlight",label:s.match()?tr("取消高亮"):tr("高亮")},
    {id:"memo",label:tr("添加批注")},{id:"cover",label:s.coverLabel()}
  ]);
  effect(()=>{
    if(p.bookCard&&!p.readOnly)return;
    const m=p.readOnly?null:s.focus();
    const range=active()??(m&&passageBlock(m)===p.block?quoteRange(plain(),{...m,start:m.start-(p.sourceOffset??0)}):null);
    if(!range)return;
    const timer=setTimeout(()=>{
      let base=0;
      for(const offset of views.keys())if(offset<=range.start&&offset>base)base=offset;
      views.get(base)?.revealRange({start:range.start-base,end:range.end-base});
    },80);
    return ()=>clearTimeout(timer);
  });
  let touch:{x:number;y:number}|undefined;
  function nearTouch(){
    const point=touch??{x:270,y:122};
    return {origin:{x:point.x,y:Math.max(0,point.y-12)},size:{width:1,height:24}};
  }
  function choose(e:TextViewSelectionEvent,base:number,node?:TextViewRef){
    if(p.readOnly||s.editing()||s.opened())return;
    if(e.dragging){
      s.tools.dismiss();
      if(e.text.trim())s.select(e.text,base+(e.start??0)+(p.sourceOffset??0),p.block,p.bookCard);
      return;
    }
    // Tapping a toolbar button may clear native selection before its press
    // arrives. The overlay owns dismissal (outside tap, scroll or Back).
    if(!e.text.trim()){if(!s.tools.popup()&&!s.binding())s.selection.set(null);return;}
    const quote=e.text.replace(/\uFFFC/g,"");
    if(!quote.trim()){s.selection.set(null);return;}
    let at=e.start!=null?base+e.start:Math.max(0,plain().indexOf(quote,base));
    // Embedded note icons can contribute one replacement character to
    // a native text selection. Persist offsets only in the plain document.
    if(!plain().startsWith(quote,at)){
      const before=plain().lastIndexOf(quote,at);
      if(before>=base&&at-before<=hits().length)at=before;
    }
    s.select(quote,at+(p.sourceOffset??0),p.block,p.bookCard);
    const m=s.selection();
    if(!m||s.binding())return;
    const clear=()=>node?.node.clearSelection();
    if(e.pageBounds)s.tools.show(m,e.pageBounds,!!p.bookCard,clear);
    else if(node&&e.bounds){
      const {origin,size}=e.bounds;
      void node.node.measure().then(box=>{
        if(s.selection()===m&&(box||s.phone))s.tools.show(m,box?{origin:{x:box.pagePosition.x+origin.x,y:box.pagePosition.y+origin.y},size}:nearTouch(),!!p.bookCard,clear);
      });
    }else if(s.phone)s.tools.show(m,nearTouch(),!!p.bookCard,clear);
  }
  const renderPassage=(node:TextViewCustomNode)=>{
    if(node.name==="footnote-back")return <FootnoteReturn name={String(node.data)} size={Number((p.styles.root as {fontSize?:number})?.fontSize)||16}/>;
    if(node.name==="library-link"){
      if(s.context.card(p.bookCard??s.readingId())?.rss)return <Text>{node.text}</Text>;
      const target=(node.data as NoteLink).target;
      if(p.anchor&&target.startsWith("#"))return <Text style={{color:palette().accent,...clickable}} onPress={()=>p.anchor?.(target)}>{node.text}</Text>;
      return <InlineLink s={s} size={Number((p.styles.root as {fontSize?:number})?.fontSize)||16} id={p.bookCard??s.readingId()} link={node.data as NoteLink} label={node.text??""}/>;
    }
    if(node.name==="formula-blank")return <View testID="formula-masked" style={{alignItems:"center",justifyContent:"center",minHeight:node.data?48:24}}>
      <View style={{backgroundColor:palette().blank,borderRadius:6,width:54,alignItems:"center"}}>
        <Text style={{color:palette().cover,fontWeight:"600",lineHeight:24}}>···</Text>
      </View>
    </View>;
    if(node.name==="formula"){
      const f=node.data as FormulaSpan;
      const card=()=>p.bookCard??s.readingId();
      const hit=()=>hits().find(h=>h.start<=f.start&&h.end>f.start);
      const mark=()=>{
        const existing=hit()?.mark;
        const start=existing?.quote===f.tex&&hit()?.start===f.start?existing.start:f.start+(p.sourceOffset??0);
        return {card:card(),id:0,start,anchor:p.block,quote:f.tex,memo:""};
      };
      return <Formula span={f} edges={p.horizontal} identity={card()+":"+p.block+":"+f.start}
        covered={hit()?.cover} highlight={hit()?.highlight} note={!!hit()?.note}
        open={()=>s.viewFormula({tex:f.tex,display:f.display,mark:p.readOnly||f.start<0?undefined:mark()})}/>;
    }
    const run=hits()[Number(node.data)];
    if(!run)return <Text>{node.text}</Text>;
    const {mark,cover,highlight,note}=run;
    const passage={...mark,id:0,anchor:p.block,memo:""};
    const showNote=note&&run.noteEnd===Number(node.attributes?.end);
    return <Text style={{cursor:"pointer",textDecorationLine:cover||note?"underline":"none",
      textDecorationStyle:cover?"dashed":"solid",textDecorationThickness:1.5,
      textDecorationColor:cover?palette().cover:note?palette().note:palette().marker,
      backgroundColor:highlight?palette().markerBg:cover?palette().coverBg:undefined}}
      hoverStyle={s.phone?undefined:{textDecorationLine:"underline",backgroundColor:note&&!highlight&&!cover?palette().noteBg:undefined}}
      onPress={s.phone?()=>{
        if(s.binding()||s.editing()||s.tools.popup())return;
        s.select(passage.quote,passage.start,p.block,passage.card);
        const selected=s.selection();
        if(selected)s.tools.show(selected,nearTouch(),!!p.bookCard,()=>{});
      }:undefined}
      onMouseEnter={e=>{
        if(!s.phone&&!e.pressedButton&&!s.binding()&&!s.editing())s.tools.hover(passage,e.pagePosition,!!p.bookCard);
      }} onMouseLeave={()=>s.tools.leave(passage)}
      onContextMenu={e=>{
        const m=s.selection()??passage;
        const match=s.matching(m),memo=s.noteAt(m);
        s.dismissPassage();
        showMenu([
          {group:"copy",glyph:"clipboard",label:tr("复制"),onSelect:()=>void Clipboard.writeText(m.quote)},
          {group:"copy",glyph:"clipboard",label:t("复制并附带出处","Copy with source"),submenu:[
            {label:t("纯文本","Plain text"),onSelect:()=>void s.context.copy(m.card,false,m.quote)},
            {label:"Markdown",onSelect:()=>void s.context.copy(m.card,true,m.quote)},
          ]},
          m.quote.length<=4096&&{glyph:"review",label:s.context.find(m)?t("已核实","Verified"):t("需要核实","Needs verification"),onSelect:()=>s.context.check(m)},
          {glyph:match?"eraser":"marker",label:match?tr("取消高亮"):tr("高亮"),onSelect:()=>s.applyPassage(m,"highlight")},
          {glyph:"hide",label:s.covering(m)?t("取消遮挡","Remove cover"):t("遮住答案","Hide answer"),onSelect:()=>s.applyPassage(m,"cover")},
          {glyph:"memo",label:memo?t("编辑批注","Edit note"):tr("添加批注"),onSelect:()=>s.applyPassage(m,"note")},
        ],e.pagePosition);
      }}>{node.text}{showNote?<Icon name="memo" size={12} color={palette().note}/>:null}</Text>;
  };
  const text=(doc:()=>TextViewDocument,base=0,end=Infinity,cell?:TextViewStyles)=><TextView ref={node=>{views.set(base,node);}}
    testID={(p.bookCard?"book-text-"+p.bookCard+"-":"text-")+p.block+(base?"-"+base:"")} selectable document={doc()} styles={{...p.styles,...cell,...searchColors()}} links="report"
    onLinkPress={e=>p.link?.(e.url)}
    renderCustom={renderPassage}
    renderImage={p.image}
    renderCodeBlock={block=>{
      if(p.diagram&&block.language?.trim().toLowerCase()==="mermaid")return p.diagram(block.code);
      const at=block.id==null?Math.max(base,plain().indexOf(block.code,base)):Number(block.id);
      return <Code entire={p.readOnly} horizontal={p.horizontal} block={block} styles={p.styles} words={p.readOnly?(p.query?[p.query]:[]):p.bookCard?[]:s.find.words()} at={active()?.start}
        renderPassage={renderPassage} select={(e,node)=>choose(e,at,node)}
        content={length=>hits().some(h=>h.start<at+length&&h.end>at)?markedRuns(plain(),at,at+length,hits(),true):undefined}/>;
    }}
    currentSearchMatch={activeIndex(base,end)}
    searchMatches={found().filter(r=>r.start>=base&&r.end<=end).map(r=>({start:r.start-base,end:r.end-base}))}
    onSelectionChange={e=>choose(e,base,views.get(base))}
    contextMenu={p.readOnly?undefined:menu()}
    onContextMenuSelect={e=>{
      const selected=s.selection();
      if(selected&&(e.id==="cite"||e.id==="cite-md"||e.id==="verify")){
        s.dismissPassage();
        if(e.id==="verify")s.context.check(selected);
        else void s.context.copy(selected.card,e.id==="cite-md",selected.quote);
        return;
      }
      if(selected&&(e.id==="highlight"||e.id==="cover"||e.id==="memo")){
        s.applyPassage(selected,e.id==="memo"?"note":e.id);
        return;
      }
      if(p.bookCard&&e.id==="memo"){
        s.edit({id:0,card:p.bookCard,quote:"",memo:"",start:0,anchor:""});
        return;
      }
      if(e.id==="cover")s.toggleCover();
      if(e.id==="memo")s.annotate();
      if(e.id==="highlight")s.annotate(true);
    }}/>;

  // Keep selection and highlight offsets relative to the original Markdown
  // block, including the separators TextView inserts between its children.
  const parts=computed(()=>{
    const doc=rendered();
    if(doc.footnotes?.length||!doc.blocks.some(b=>b.type==="table"||b.type==="blockquote"&&b.alert))return null;
    let pos=0,index=0;
    function split(blocks:TextViewBlock[]){
      const groups:TextViewDocument[]=[];
      for(const b of blocks){
        const prev=groups[groups.length-1];
        if(!prev||b.type==="table"||prev.blocks[0].type==="table")groups.push({blocks:[b]});
        else prev.blocks.push(b);
      }
      return groups.map(part=>{
        const chunk=TextView.plainText(part);
        const base=Math.max(pos,plain().indexOf(chunk,pos));
        pos=base+chunk.length;
        return {part,base,end:pos,i:index++};
      });
    }
    const sections:{kind?:AlertKind;parts:ReturnType<typeof split>}[]=[];
    let pending:TextViewBlock[]=[];
    function flush(){if(pending.length)sections.push({parts:split(pending)});pending=[];}
    for(const b of doc.blocks){
      if(b.type!=="blockquote"||!b.alert){pending.push(b);continue;}
      flush();
      const kind=(b.alert[0].toUpperCase()+b.alert.slice(1)) as AlertKind;
      sections.push({kind,parts:split(b.children)});
    }
    flush();
    return sections;
  });
  function renderPart({part,base,end,i}:{part:TextViewDocument;base:number;end:number;i:number}){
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
    if(b.type==="table"&&b.head.length>=2&&b.head.length<=32&&(b.rows?.length??0)*b.head.length<=1000&&
      [b.head,...(b.rows??[])].every(r=>r.length===b.head.length&&r.every(cell=>(cell.colspan??1)===1))){
      return <ReadingTable table={b} base={base} plain={plain()} edges={p.horizontal} column={column} index={i}
        font={Number((p.styles.root as {fontSize?:number})?.fontSize)||16} render={text}/>;
    }
    const node=text(()=>part,base,end);
    return b.type==="table"&&p.horizontal?<HorizontalBlock edges={p.horizontal} table index={i} column={column}>{node}</HorizontalBlock>:node;
  }
  return <View onTouchStart={s.phone?e=>{touch={x:e.pageX,y:e.pageY};}:undefined} style={{gap:8}}>{parts()?parts()!.map(group=>
    group.kind?<Callout kind={group.kind}><View style={{gap:8}}>{group.parts.map(renderPart)}</View></Callout>:
      group.parts.map(renderPart)):text(()=>rendered())}</View>;
}

export function PlainText(p:{bookCard?:number;study:Study;block:string;text:string;style:TextViewStyles["root"]}){
  return <AnnotatedText bookCard={p.bookCard} study={p.study} block={p.block} styles={{root:p.style,paragraph:{marginBottom:0}}}
    document={{blocks:[{type:"paragraph",content:[{type:"text",text:p.text}]}]}}/>;
}
