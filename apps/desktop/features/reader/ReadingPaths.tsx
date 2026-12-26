import {filterExcerpts} from "../study/study";
import {Clipboard,computed,keyboardFrame,safeArea,Scroll,signal,Text,View,windowSize} from "nsh";
import {Insights} from "../notes/Insights";
import {displayMemo,markdown} from "../study/Practice";
import {NoteText} from "./NoteText";
import {displayExcerpt} from "./rounds";
import {Dialog,Input,Sheet} from "nsh/base";
import {Button,small,row,palette as c} from "../../Ui";
import {local as t} from "../i18n";
import {matchingCards} from "./paths";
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
  return <View style={{position:"absolute"}}>{x.screen()?[x.screen()].map(()=> <PathPanel r={r}/>):null}</View>;
}
function PathPanel(p:Props){
  const r=p.r,x=r.paths,mode=x.screen();
  const close=()=>x.open("");
  const name=mode==="save"?t("存为常用范围","Save range"):mode==="collect"?t("随手收集","Save text"):mode==="history"?t("阅读历史","History"):mode==="marks"?t("我的摘录","My excerpts"):t("阅读范围","Read from");
  const field=()=>({borderRadius:8,borderWidth:1,borderColor:c().line,backgroundColor:c().surface,color:c().ink,fontSize:16,padding:12});
  const muted=()=>({...small(),numberOfLines:2});
  const byId=computed(()=>new Map(r.cards().map(v=>[v.id,v])));
  const recent=()=>x.current();
  const play=(list:Card[],random=false)=>{if(!list.length)return;close();r.readSet(list,random);};
  const anchor=computed(()=>r.activity.share()?r.activity.anchor():null);
  const last=()=>anchor()?byId().get(anchor()![0]):undefined;
  const device=()=>byId().get(r.activity.localId());
  function exportClips(){
    const paragraphs=["# "+t("随手收集","Clips")];
    let length=0;
    for(const card of x.collected()){
      const body=r.sectionText(card.id);
      length+=body.length;
      if(length>3500000){x.error.set(t("内容过长，请使用完整备份","Too much text. Use a full backup."));return;}
      paragraphs.push("## "+card.title.replace(/[\\`*_[\]<>]/g,"\\$&")+"\n\n"+body.split("\n").map(v=>"    "+v).join("\n"));
    }
    close();r.transfer.dav.exportMarks(paragraphs.join("\n\n"));
  }
  const line=(id:string,label:string,hint:string,press:()=>void)=><View role="button" testID={id} accessibilityLabel={label}
      onPress={press} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{opacity:0.7}}
      style={{paddingVertical:12,paddingHorizontal:4,cursor:"pointer",gap:5,borderBottomWidth:1,borderColor:c().line}}>
    <Text style={{color:c().ink,fontSize:16,fontWeight:"500",numberOfLines:2}}>{label}</Text>
    {hint?<Text style={muted()}>{hint}</Text>:null}
  </View>;
  const state=x.state();
  const {historyDays,limit,page,expanded,at,shuffle,recentOnly,filter,listView,written,source,order,scroll,passage}=state;
  const match=(text:string)=>text.toLowerCase().includes(filter().trim().toLowerCase());
  function reset(){
    limit.set(8);expanded.set("");page.set(0);at.set(0);shuffle.set(false);
    state.datePage.set(0);state.dates.reset();scroll.reset();passage.reset();
  }
  const history=computed(()=>{
    const cards=recentOnly()?r.activity.visits().map(id=>byId().get(id)).filter((v):v is Card=>!!v):
      r.cards().filter(c=>c.lastRead!==null&&!c.dismissed).sort((a,b)=>(b.lastRead??0)-(a.lastRead??0));
    return filter().trim()?cards.filter(v=>match(v.title+" "+v.name+" "+v.trail)):cards;
  });
  const groups=computed(()=>{
    const map=new Map<string,Card[]>();
    for(const v of history()){
      const list=map.get(v.name)??[];list.push(v);map.set(v.name,list);
    }
    return [...map.entries()];
  });
  const notes=computed(()=>filterExcerpts(r.study.data().marks,byId(),filter(),written(),source()));
  function manageNotes(){
    close();r.study.open("marks");r.study.resetQuery(filter(),written(),source());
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
  const jump=(card:Card)=>{r.openFromTools(card,mode==="marks"?"marks":"history");};
  const historyPage=()=>groups().slice(page()*15,page()*15+15);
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
      {mode==="history"||mode==="marks"?<View style={{gap:8}}>
        <Input testID="path-filter" value={filter()} onChange={e=>{if(e.value!==filter()){filter.set(e.value);reset();}}}
          placeholder={mode==="history"?t("搜索标题、章节或资料名","Search titles, sections or sources"):t("搜索摘录、批注或资料名","Search excerpts, notes or sources")}
          style={{...field(),fontSize:15,height:42,paddingVertical:8}}/>
        {mode==="history"?<View style={{gap:6}}>
          <View style={{...row,flexWrap:"wrap",gap:6}}>
            <Button id="shelf-opened" label={t("打开过正文","Opened")} selected={!recentOnly()} press={()=>{recentOnly.set(false);reset();}}/>
            <Button id="shelf-visits" label={t("最近浏览","Recent")} selected={recentOnly()} press={()=>{recentOnly.set(true);historyDays.set(false);reset();}}/>
            <View style={{flex:1}}/>
            {history().length?<Button id="history-play" label={t("翻看","Read")} press={()=>{if(filter().trim())play(history());else{close();r.choose("history");r.selectActivity(recentOnly());}}}/>:null}
          </View>
          {!recentOnly()?<View style={{...row,gap:8}}>
            <Button id="history-by-book" label={t("按资料","By document")} selected={!historyDays()} press={()=>{historyDays.set(false);reset();}}/>
            <Button id="shelf-insights" label={t("按日期","By day")} selected={historyDays()} press={()=>{historyDays.set(true);reset();}}/>
          </View>:null}
        </View>:<View style={{...row,flexWrap:"wrap",gap:5}}>
          <Button id="excerpt-list" label={listView()?t("逐条看","Reader"):t("列表","List")} selected={listView()} press={()=>{listView.set(!listView());shuffle.set(false);}}/>
          <Button id="excerpt-memo" label={t("仅批注","Notes only")} selected={written()} press={()=>{written.set(!written());reset();}}/>
          <Button id="manage-excerpts" label={t("管理","Manage")} press={manageNotes}/>
          <Button id="export-excerpts" label={t("导出 MD","Export MD")} disabled={!notes().length||r.transfer.busy()} press={exportNotes}/>
        </View>}
        {mode==="marks"&&source()?<Button id="clear-excerpt-source" label={t("清除资料筛选","Clear source filter")} press={()=>{source.set("");reset();}}/>:null}
      </View>:null}
      {mode==="collect"?<View style={{gap:12}}>
        <Input testID="clip-text" multiline value={x.text()} onChange={e=>x.text.set(e.value)}
          placeholder={t("输入或粘贴文字，保留换行和缩进","Type or paste text")} style={{...field(),height:Math.min(246,windowSize().height*0.25,Math.max(48,space()-174))}}/>
        <View style={{...row,gap:8}}>
          {!x.text()?<Button id="paste-text" label={t("粘贴","Paste")} press={()=>void paste()}/>:null}
          <Text style={{...small(),flex:1}}>{x.text().length+" / 32768"}</Text>
          <Button id="save-clip" primary label={t("存为一张卡片","Save card")} disabled={!x.text().trim()||x.text().length>32768} press={r.collectText}/>
        </View>
      </View>:mode==="save"?<View style={{gap:14}}>
        <Text style={small()}>{x.pending().folders.length?t("包括所选文件夹今后新增的笔记","Includes future notes in these folders"):t("记住所选资料，包含以后新增的章节","Includes new chapters in selected documents")}</Text>
        <Input testID="range-name" autoFocus value={x.text()} onChange={e=>x.text.set(e.value)} placeholder={t("范围名称","Name")} style={{...field(),height:46}}/>
        <Button primary id="range-save" label={t("保存","Save")} disabled={!x.text().trim()} press={x.save}/>
      </View>:mode==="marks"?<View style={{gap:12}}>
        {listView()&&notes().length?<Scroll contentOffset={scroll.start()} onScroll={scroll.scroll} style={{maxHeight:Math.min(space()*0.48,Math.max(124,space()-268))}}>
          {notes().slice(0,limit()).map((m,i)=>line("excerpt-entry-"+i,
            displayMemo(m.memo)||m.quote,[byId().get(m.card)?.title,byId().get(m.card)?.name].join(" · "),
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
            {mark().quote?<Text style={{userSelect:"text",...r.appearance.type(false),color:c().ink,padding:12,backgroundColor:c().control}}>{mark().quote}</Text>:null}
            {mark().memo?<Text style={{userSelect:"text",...r.appearance.type(false),color:c().body,marginTop:14}}>{displayMemo(mark().memo)}</Text>:null}
          </Scroll>)}
          <View style={{...row,gap:6,flexWrap:"wrap"}}>
            <Button id="excerpt-prev" label={t("上一条","Previous")} disabled={!at()} press={()=>seek(at()-1)}/>
            <Text style={small()}>{(at()+1)+" / "+notes().length}</Text>
            <Button id="excerpt-next" label={t("下一条","Next")} disabled={notes().length===1} press={()=>seek((at()+1)%notes().length)}/>
            <Button id="excerpt-source" label={t("看原文","Source")} press={()=>{const m=mark();jump(byId().get(m.card)!);if(m.anchor)r.study.focus.set(m);}}/>
          </View>
        </View>:<Text style={small()}>{filter()||written()||source()?t("没有匹配的摘录","No matching excerpts"):t("在正文中高亮或写批注后，可以在这里翻阅。","Highlight passages or add notes to read them here.")}</Text>}
      </View>:mode==="history"&&(recentOnly()||historyDays()&&!!filter().trim())?
      <Scroll contentOffset={scroll.start()} onScroll={scroll.scroll} style={{maxHeight:Math.max(120,space()-248)}}>
        {!history().length?<Text style={small()}>{t("没有匹配记录","No matching history")}</Text>:null}
        {history().slice(0,limit()).map((v,i)=>line("visit-"+i,v.title,
          (!recentOnly()&&v.lastRead?new Date(v.lastRead*1000).toLocaleDateString()+" · ":"")+v.name,()=>jump(v)))}
        {history().length>limit()?<Button id="more-visits" label={t("展开更多","More")} press={()=>limit.set(limit()+16)}/>:null}
      </Scroll>:mode==="history"&&historyDays()?<View style={{height:Math.max(120,space()-244)}}>
        <Insights s={r.study} position={state.dates} savedPage={state.datePage} visit={id=>{const card=byId().get(id);if(card)jump(card);}} close={close}/>
      </View>:mode==="history"?<Scroll contentOffset={scroll.start()} onScroll={scroll.scroll} style={{maxHeight:Math.max(120,space()-244)}}>
        {!groups().length?<Text style={small()}>{filter()?t("没有匹配记录","No matching history"):t("还没有打开过正文","No reading history yet")}</Text>:null}
        {historyPage().map(([key,list],i)=><View>
          {line("history-group-"+i,key,list.length+t(" 张 · "," cards · ")+list[0].title,()=>{limit.set(8);expanded.set(expanded()===key?"":key);})}
          {expanded()===key?<View style={{paddingLeft:14}}>
            {list.slice(0,limit()).map((card,j)=>line("history-entry-"+j,card.title,card.trail,()=>jump(card)))}
            {list.length>limit()?<Button id="more-history" label={t("展开更多","Show more")} press={()=>limit.set(limit()+20)}/>:null}
            {list.length>1?<Button id="all-read" label={t("按最近阅读顺序翻看","Read in recent order")} press={()=>play(list)}/>:null}
          </View>:null}
        </View>)}
        <View style={row}>
          {page()?<Button id="history-prev" label={t("上一页","Previous")} press={()=>page.set(page()-1)}/>:null}
          {(page()+1)*15<groups().length?<Button id="history-next" label={t("下一页","Next")} press={()=>page.set(page()+1)}/>:null}
        </View>
      </Scroll>:<Scroll style={{maxHeight:windowSize().height*0.65}}>
        {!r.phone?<View style={{...row,gap:8,paddingVertical:6}}>
          <Button id="nav-mastered" label={t("已掌握","Mastered")} selected={r.mode()==="mastered"} press={()=>{close();r.choose("mastered");}}/>
          <Button id="nav-dismissed" label={t("已隐藏","Hidden")} selected={r.mode()==="dismissed"} press={()=>{close();r.choose("dismissed");}}/>
        </View>:null}
        {device()&&!device()?.dismissed?line("continue-local",t("本机续读 · ","On this device · ")+device()!.title,device()!.name,()=>{close();void r.resumeDocument(device()!,true);}):null}
        {last()&&!last()!.dismissed?line("continue-shared",t("共享位置 · ","Shared · ")+last()!.title,last()!.name+" · "+anchor()![2]+"%",()=>{const card=last()!;close();r.resumeShared(card);}):null}
        {recent().list.length?line("latest-changes",t("最近更新","Recent changes"),t("新增 ","New ")+recent().added+t(" 张，修改 ",", changed ")+recent().edited+t(" 张",""),()=>play(recent().list)) :null}
        {x.collected().length?<View style={{...row,gap:8}}>
          <View style={{flex:1}}>{line("clip-list",t("随手收集","Clips"),x.collected().length+t(" 张卡片"," cards"),()=>play(x.collected()))}</View>
          <Button id="clip-export" label={t("导出 MD","Export MD")} disabled={r.transfer.busy()} press={exportClips}/>
        </View>:null}
        {r.referenceOnly().size?line("reference-only",t("不参与随机阅读","Excluded from shuffle"),r.referenceOnly().size+t(" 张 · 点此查看或恢复"," cards · review or restore"),r.showReferences):null}
        {line("read-excerpts",t("我的摘录","My excerpts"),t("高亮与批注","Highlights & notes"),()=>r.openPaths("marks"))}
        {!r.phone?line("history-groups",t("阅读历史","Reading history"),t("按资料查看","By document"),()=>r.openPaths("history")):null}
        <View style={{...row,gap:12,paddingVertical:12}}>
          <Text style={{...small(),flex:1}}>{t("同步阅读位置 · 书架优先从本机续读","Sync positions · shelf prefers local progress")}</Text>
          <Button id="paths-share" selected={r.activity.share()} label={r.activity.share()?t("已开启","On"):t("开启","Enable")} press={r.activity.enable}/>
        </View>
        {x.rules().length?<Text style={{...small(),marginTop:16}}>{t("常用范围","Saved ranges")}</Text>:<Text style={{...small(),marginTop:12}}>{t("在书架选择资料或筛选文件夹，可存为常用范围。","Save a selection or folder from the bookshelf to read it here.")}</Text>}
        {x.rules().map((rule,i)=><View style={{...row,gap:8}}>
          <View style={{flex:1}}>{line("saved-range-"+i,rule.name,"",()=>{
            const list=matchingCards(rule,r.cards());
            if(!list.length)x.error.set(t("这些资料已不在当前库","Documents are unavailable"));
            else play(list,!!r.shuffled());
          })}</View>
          <Button id={"forget-range-"+i} label={x.deleting()===rule.name?t("确认移除","Confirm"):t("移除","Remove")}
            press={()=>{if(x.deleting()===rule.name)x.change(rule,true);else x.deleting.set(rule.name);}}/>
        </View>)}
      </Scroll>}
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
