import {filterExcerpts} from "../study/study";
import {Clipboard,computed,keyboardFrame,safeArea,Scroll,signal,Text,View,windowSize} from "nsh";
import {HistoryPanel} from "./HistoryPanel";
import {MarkFilters,markStyle} from "../study/MarkStyle";
import {displayMemo,markdown,markKind} from "../study/Practice";
import {NoteText} from "./NoteText";
import {displayExcerpt} from "./rounds";
import {Dialog,Input,Sheet} from "nsh/base";
import {Button,small,row,palette as c} from "../../Ui";
import {local as t} from "../i18n";
import type {Card,createReader} from "../../reader";
type Props={r:ReturnType<typeof createReader>};

export function Lead(p:Props){
  const r=p.r;
  return r.lead()?<View testID="previous-lead" role="button" onPress={r.context}
    style={{borderLeftWidth:2,borderColor:c().accent,paddingLeft:10,paddingVertical:5,marginBottom:12,cursor:"pointer"}}>
    <Text style={{fontSize:14,lineHeight:21,color:c().body,numberOfLines:2}}>{r.lead().startsWith(t("所属章节 · ","Chapter · "))?r.lead():t("上节 · ","Previous · ")+r.lead()}</Text>
  </View>:null;
}

export function Continuation(p:Props){
  const r=p.r;
  return r.continuation()?<View testID="next-hint" role="button" onPress={r.context}
    style={{cursor:"pointer",paddingVertical:10,marginTop:8,borderTopWidth:1,borderColor:c().line}}>
    <Text style={{fontSize:14,lineHeight:21,color:c().body,numberOfLines:2}}>{t("下节 · ","Next · ")+r.continuation()}</Text>
  </View>:null;
}

export function Context(p:Props){
  const r=p.r;
  return <View testID="nearby" style={{gap:14,paddingVertical:10}}>
    {[-1,0,1].map(delta=>{
      const card=()=>r.chapterList()[r.chapterIndex()+delta];
      const expanded=signal(false);
      const full=computed(()=>card()?r.sectionText(card().id):"");
      const short=computed(()=>delta&&(full().length>480||full().split("\n",14).length>12)?r.sectionSummary(card().id):full());
      const body=()=>expanded()?full():short();
      const type=()=>({...r.appearance.type(false),color:delta?c().body:c().ink});
      return card()?<View style={{gap:6,paddingHorizontal:14,paddingVertical:8,borderLeftWidth:delta?1:3,borderColor:delta?c().line:c().accent}}>
        <Text style={{...small(),color:delta?c().muted:c().accent,numberOfLines:2}}>{(delta<0?t("上文","Before"):delta?t("下文","After"):t("正在阅读","Current"))+"   "+card().title}</Text>
        {/\.(md|markdown)$/i.test(card().name)?
          <NoteText horizontal={r.horizontal} openWeb={r.openWeb} markdown={displayExcerpt(body(),card().title)}
            styles={{root:type(),paragraph:r.appearance.paragraph(6)}}/>:
          <Text style={{userSelect:"text",...type()}}>{body()}</Text>}
        {short()!==full()?<Button id={"context-expand-"+delta} label={expanded()?t("收起","Collapse"):t("展开本节","Expand section")} press={()=>expanded.set(!expanded())}/>:null}
      </View>:null;
    })}
    <Button id="close-context" label={t("收起上下文","Hide context")} press={r.context}/>
  </View>;
}

export function ReadingPaths(p:Props){
  const r=p.r,x=r.paths;
  return <View style={{position:"absolute"}}>{x.screen()?[x.screen()].map(mode=>mode==="history"?<HistoryPanel r={r}/>:<PathPanel r={r}/>):null}</View>;
}
function PathPanel(p:Props){
  const r=p.r,x=r.paths,mode=x.screen();
  const close=()=>x.open("");
  const name=mode==="collect"?t("随手收集","Save text"):t("我的摘录","My excerpts");
  const field=()=>({borderRadius:8,borderWidth:1,borderColor:c().line,backgroundColor:c().surface,color:c().ink,fontSize:16,padding:12});
  const muted=()=>({...small(),numberOfLines:2});
  const byId=computed(()=>new Map(r.cards().map(v=>[v.id,v])));
  const line=(id:string,label:string,hint:string,press:()=>void)=><View role="button" testID={id} accessibilityLabel={label}
      onPress={press} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{opacity:0.7}}
      style={{paddingVertical:12,paddingHorizontal:8,cursor:"pointer",gap:5,borderRadius:8}}>
    <Text style={{color:c().ink,fontSize:16,fontWeight:"500",numberOfLines:2}}>{label}</Text>
    {hint?<Text style={muted()}>{hint}</Text>:null}
  </View>;
  const state=x.state();
  const {limit,at,shuffle,filter,listView,excerptKind,source,order,scroll,passage}=state;
  function reset(){
    limit.set(8);at.set(0);shuffle.set(false);
    scroll.reset();passage.reset();
  }
  const notes=computed(()=>filterExcerpts(r.study.allExcerpts(),byId(),filter(),excerptKind(),source()));
  function manageNotes(){
    close();r.study.open("marks");r.study.resetQuery(filter(),excerptKind(),source());
  }
  function exportNotes(){
    const selected=notes();
    if(!selected.length)return;
    if(selected.reduce((n,m)=>n+m.memo.length+m.quote.length,0)>3500000){
      x.error.set(t("内容过长，请先按资料筛选","Filter by source before exporting."));return;
    }
    const output=markdown(selected,byId());
    close();r.transfer.dav.exportMarks(output);
  }
  const mark=()=>notes()[shuffle()?order()[at()]:at()]??notes()[0];
  function seek(i:number){passage.reset();at.set(i);}
  function mix(){
    const ids=notes().map((_,i)=>i);
    for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
    order.set(ids);seek(0);shuffle.set(!shuffle());
  }
  const jump=(card:Card)=>r.openFromTools(card,"marks");
  async function paste(){
    try{const s=await Clipboard.readText();if(x.screen()==="collect"&&!x.text())x.text.set(s);}
    catch{x.error.set(t("请在输入框中粘贴","Paste into the field"));}
  }
  const inset=()=>Math.max(safeArea().bottom,keyboardFrame().height);
  const space=()=>r.phone?Math.max(210,windowSize().height-safeArea().top-inset()-24):windowSize().height*0.87;
  const content=
    <View testID="reading-tools" style={{width:Math.min(548,windowSize().width-(r.phone?8:40)),maxHeight:space(),
      padding:18,gap:12,backgroundColor:c().surface,borderRadius:14}}>
      <View style={{...row,gap:8}}>
        <Text style={{flex:1,fontSize:19,fontWeight:"600",color:c().ink}}>{name}</Text>
        <Button id="paths-close" label={t("关闭","Close")} press={close}/>
      </View>
      {mode==="marks"?<View style={{gap:8}}>
        <Input testID="path-filter" value={filter()} onChange={e=>{if(e.value!==filter()){filter.set(e.value);reset();}}}
          placeholder={t("搜索摘录、批注或资料名","Search excerpts, notes or sources")}
          style={{...field(),fontSize:15,height:42,paddingVertical:8}}/>
        <MarkFilters prefix="excerpt" value={excerptKind()} change={kind=>{excerptKind.set(kind);reset();}}/>
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          <Button id="excerpt-list" label={listView()?t("逐条看","Reader"):t("列表","List")} selected={listView()} press={()=>{listView.set(!listView());shuffle.set(false);}}/>
          <Button id="manage-excerpts" label={t("管理","Manage")} press={manageNotes}/>
          <Button id="export-excerpts" label={t("导出 MD","Export MD")} disabled={!notes().length||r.transfer.busy()} press={exportNotes}/>
        </View>
        {source()?<Button id="clear-excerpt-source" label={t("清除资料筛选","Clear source filter")} press={()=>{source.set("");reset();}}/>:null}
      </View>:null}
      {mode==="collect"?<View style={{gap:12}}>
        <Input testID="clip-text" multiline value={x.text()} onChange={e=>x.text.set(e.value)}
          placeholder={t("输入或粘贴文字，保留换行和缩进","Type or paste text")} style={{...field(),height:Math.min(246,windowSize().height*0.25,Math.max(48,space()-174))}}/>
        <View style={{...row,gap:8}}>
          {!x.text()?<Button id="paste-text" label={t("粘贴","Paste")} press={()=>void paste()}/>:null}
          <Text style={{...small(),flex:1}}>{x.text().length+" / 32768"}</Text>
          <Button id="save-clip" primary label={t("存为一张卡片","Save card")} disabled={!x.text().trim()||x.text().length>32768} press={r.collectText}/>
        </View>
      </View>:mode==="marks"?<View style={{gap:12}}>
        {listView()&&notes().length?<Scroll contentOffset={scroll.start()} onScroll={scroll.scroll} style={{maxHeight:Math.min(space()*0.48,Math.max(124,space()-268))}}>
          {notes().slice(0,limit()).map((m,i)=>line("excerpt-entry-"+i,
            displayMemo(m.memo)||m.quote,[markStyle(markKind(m)).title,byId().get(m.card)?.title,byId().get(m.card)?.name].join(" · "),
            ()=>{seek(i);listView.set(false);}))}
          {notes().length>limit()?<Button id="more-excerpts" label={t("展开更多","More")} press={()=>limit.set(limit()+12)}/>:null}
        </Scroll>:mark()?<View style={{gap:10}}>
          <View style={{...row,gap:8}}>
            <Text style={{...muted(),flex:1}}>{byId().get(mark().card)?.title}</Text>
            <Button id="excerpt-shuffle" selected={shuffle()} label={t("随机","Shuffle")} press={mix}/>
          </View>
          <View role="button" testID="excerpt-filter-source" onPress={()=>{source.set(source()?"":byId().get(mark().card)!.name);reset();}} style={{cursor:"pointer",paddingVertical:6}}>
            <Text style={{...muted(),color:c().accent}}>{(source()?t("来自 · ","From · "):t("只看这份资料 · ","Only this source · "))+byId().get(mark().card)?.name}</Text>
          </View>
          {[mark().id].map(()=> <Scroll contentOffset={passage.start()} onScroll={passage.scroll} style={{maxHeight:Math.max(80,space()-340)}}>
            {mark().quote?<Text style={{userSelect:"text",...r.appearance.type(false),color:c().ink,padding:12,borderLeftWidth:3,borderColor:markStyle(markKind(mark())).ink,backgroundColor:markStyle(markKind(mark())).bg}}>{mark().quote}</Text>:null}
            {mark().memo?<Text style={{userSelect:"text",...r.appearance.type(false),color:c().body,marginTop:14}}>{displayMemo(mark().memo)}</Text>:null}
          </Scroll>)}
          <View style={{...row,gap:6,flexWrap:"wrap"}}>
            <Button id="excerpt-prev" label={t("上一条","Previous")} disabled={!at()} press={()=>seek(at()-1)}/>
            <Text style={small()}>{(at()+1)+" / "+notes().length}</Text>
            <Button id="excerpt-next" label={t("下一条","Next")} disabled={notes().length===1} press={()=>seek((at()+1)%notes().length)}/>
            <Button id="excerpt-source" label={t("看原文","Source")} press={()=>{const m=mark();jump(byId().get(m.card)!);if(m.anchor)r.study.focus.set(m);}}/>
          </View>
        </View>:<Text style={small()}>{filter()||excerptKind()||source()?t("没有匹配的摘录","No matching excerpts"):t("在正文中高亮或写批注后，可以在这里翻阅。","Highlight passages or add notes to read them here.")}</Text>}
      </View>:null}
      {x.error()?<Text style={{...small(),color:c().danger}}>{x.error()}</Text>:null}
    </View>;
  const dismiss=(e:{open:boolean})=>{if(!e.open&&x.screen()===mode)close();};
  return r.phone?<Sheet open closeOnSwipe onOpenChange={dismiss} accessibilityLabel={name}
    backdropStyle={{backgroundColor:c().dim}} popupStyle={{backgroundColor:c().surface,alignItems:"center",
      borderTopLeftRadius:20,borderTopRightRadius:20,paddingTop:8,paddingBottom:inset()+8}}>
    <View style={{width:36,height:4,backgroundColor:c().border,borderRadius:2}}/>
    {content}
  </Sheet>:<Dialog open onOpenChange={dismiss} style={{justifyContent:"center",alignItems:"center"}} backdropStyle={{backgroundColor:c().dim}}>{content}</Dialog>;
}
