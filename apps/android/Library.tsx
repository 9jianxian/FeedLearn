import {SourceFacts} from "../desktop/features/reader/NotePanel";
import {Insights} from "../desktop/features/notes/Insights";
import {Bookshelf} from "../desktop/features/notes/Bookshelf";
import {tr} from "../desktop/features/i18n";
import {batch,computed,List,Scroll,signal,Text,View,windowSize,type ListRef} from "nsh";
import { Input } from "nsh/base";
import {libraryActions,type Entry} from "../desktop/features/LibraryEntries";
import {sourceTree,type Folder} from "../desktop/features/notes/outline";
import {palette as c,feedback,focusRing,small} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {Action,inset,Line,row,lowWindow} from "./MobileUi";
import {t,type Props} from "./reader";
import {libraryGesture} from "./Gestures";

type Destination=Pick<Entry,"id"|"title"|"icon"|"go">&{hint?:string};
function LibraryRow(a:{id:string;label:string;icon:Glyph;press:()=>void;hint?:string;current?:boolean;last?:boolean}){
  const height=()=>windowSize().height<700?48:56;
  return <View role="button" testID={a.id} accessibilityLabel={a.label} onPress={a.press}
    accessibilityState={{selected:a.current}} pressedStyle={{backgroundColor:c().hover}} focusVisibleStyle={focusRing()}
    style={{...row,...feedback,gap:12,minHeight:height(),paddingHorizontal:4}}>
    <Icon name={a.icon} size={20} color={a.current?c().accent:c().muted}/>
    <View style={{...row,flex:1,minHeight:height(),gap:8,paddingVertical:8,borderBottomWidth:a.last?0:1,borderColor:c().line}}>
      <Text style={{flex:1,color:c().ink,fontSize:16,lineHeight:24,numberOfLines:2}}>{a.label}</Text>
      {a.hint?<Text style={{...small(),fontVariant:"tabular-nums",numberOfLines:1}}>{a.hint}</Text>:null}
      <Icon name="right" size={16} color={c().faint}/>
    </View>
  </View>;
}
function LibraryGroup(a:{label:string;items:Destination[]}){
  return <View style={{marginTop:16,gap:4}}>
    <Text style={{...small(),fontWeight:"600",lineHeight:20}}>{a.label}</Text>
    <View style={{backgroundColor:c().raised,borderRadius:12,paddingHorizontal:12}}>
      {a.items.map((e,i)=><LibraryRow id={e.id} icon={e.icon} label={e.title} press={e.go} hint={e.hint} last={i===a.items.length-1}/>)}
    </View>
  </View>;
}
const cardCount=(n=0)=>n?n+t(" 张"," cards"):"";
function Records(props:Props){
  const p=props.p,r=p.r;
  const actions=computed(()=>libraryActions(r));
  const counts=r.counts;
  return <Scroll style={{flex:1}}>
    <LibraryGroup label={t("阅读足迹","Reading")} items={[
      {id:"record-history",icon:"history",title:t("阅读历史","History"),go:()=>r.openPaths("history")},
      actions().stats,
    ]}/>
    <LibraryGroup label={t("收藏与摘录","Saved items")} items={[
      {id:"record-later",icon:"clock",title:tr("稍后再看"),hint:cardCount(counts().later),go:()=>p.choose("later")},
      {id:"record-saved",icon:"bookmark",title:tr("我的收藏"),hint:cardCount(counts().favorite),go:()=>p.choose("favorite")},
      actions().marks,
    ]}/>
  </Scroll>;
}
function Management(props:Props){
  const r=props.p.r;
  const actions=computed(()=>libraryActions(r));
  return <View style={{flex:1}}>{r.duplicates()?<Insights s={r.study} duplicates phone/>:<Scroll style={{flex:1}}>
    <LibraryGroup label={t("资料来源","Sources")} items={[
      actions().notes,actions().feeds,
    ]}/>
    <LibraryGroup label={t("内容整理","Organize")} items={[
      actions().cards,{...actions().labels,icon:"tag"},actions().archive,
      {id:"manage-duplicates",icon:"search",title:t("内容查重","Duplicates"),go:()=>{r.study.prepareShelf();r.duplicates.set(true);}},
    ]}/>
  </Scroll>}</View>;
}

export function Library(props:Props){
  const p=props.p;
  const r=p.r,folder=p.folder;
  const tab=()=>p.managing()?2:p.records()?1:0;
  function select(i:number){
    if(i<0||i>2)return;
    batch(()=>{
      r.duplicates.set(false);
      p.managing.set(i===2);
      p.records.set(i===1);
      r.shelf.cancel();
      if(i===0&&r.shelf.preferShelf())r.openShelf();else r.bookshelf.set(false);
    });
  }
  const swipe=libraryGesture(()=>p.tab()==="library"&&!r.shelf.panel()&&!r.shelf.selecting()&&!p.sheet()&&!p.tasks.opened()&&!r.overlay()&&
    !r.study.opened()&&!r.study.tagging()&&!r.pictures.viewer.photo(),step=>select(tab()+step));
  const tree=computed(()=>sourceTree(Array.from(p.docs(),([name,list])=>({name,count:list.length}))));
  const current=computed(()=>{
    let f:Folder=tree();
    for(const part of folder().split("/"))if(part)f=f.children.get(part)??tree();
    return f;
  });
  const entries=computed(()=>[
    ...Array.from(current().children.values(),f=>({title:f.title,path:f.path,file:"",count:0})),
    ...current().files.map(f=>({title:f.name.split("/").pop()!,path:"",file:f.name,count:f.count})),
  ]);
  function switchView(shelf:boolean){
    r.shelf.setView(shelf);
    if(r.bookshelf()===shelf)return;
    r.shelf.cancel();
    if(shelf)r.openShelf();else r.bookshelf.set(false);
  }
  const switcher=()=>
      <View style={{...row,gap:4,backgroundColor:c().raised,borderRadius:10,padding:3,marginTop:lowWindow()?0:12,width:lowWindow()?"40%":"100%"}}>
        {[false,true].map(shelf=><View testID={shelf?"bookshelf":"library-directory"} role="tab" accessibilityState={{selected:r.bookshelf()===shelf}}
          accessibilityLabel={shelf?t("书架","Bookshelf"):t("目录","Files")} onPress={()=>switchView(shelf)} focusVisibleStyle={focusRing()}
          style={{...row,flex:1,justifyContent:"center",height:38,borderRadius:8,backgroundColor:r.bookshelf()===shelf?c().surface:"transparent"}}>
          <Text style={{fontSize:14,color:r.bookshelf()===shelf?c().ink:c().muted,fontWeight:r.bookshelf()===shelf?"600":"400"}}>{shelf?t("书架","Bookshelf"):t("目录","Files")}</Text>
        </View>)}
      </View>;
  return <View {...swipe} testID="library-pages" style={{flex:1,paddingHorizontal:inset()}}>
    <View role="tablist" style={{...row,borderBottomWidth:1,borderColor:c().line}}>
      {["browse","records","manage"].map((key,i)=>{
        const active=()=>i===tab();
        const label=()=>[t("资料","Files"),t("记录","Activity"),t("管理","Manage")][i];
        return <View role="tab" testID={"library-"+key} accessibilityLabel={label()} accessibilityState={{selected:active()}}
          focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.65}} onPress={()=>select(i)}
          style={{flex:1,minHeight:48,alignItems:"center",justifyContent:"center"}}>
          <Text style={{fontSize:16,fontWeight:active()?"600":"400",color:active()?c().accent:c().muted}}>{label()}</Text>
          {active()?<View style={{position:"absolute",bottom:0,height:2,width:32,backgroundColor:c().accent}}/>:null}
        </View>;
      })}
      {lowWindow()&&!tab()?switcher():null}
    </View>
    {p.records()?<Records p={p}/>:p.managing()?<Management p={p}/>:<View style={{flex:1}}>
      {!lowWindow()?switcher():null}
      {!r.bookshelf()&&!folder()&&r.current()?<View style={{...row,marginTop:lowWindow()?4:16,backgroundColor:c().raised,borderRadius:12,paddingRight:4}}>
        <View testID="current-document" role="button" onPress={r.openDetail} pressedStyle={{opacity:0.65}} focusVisibleStyle={focusRing()}
          style={{flex:1,gap:4,paddingHorizontal:16,paddingVertical:lowWindow()?4:12}}>
          <View style={{...row,gap:8}}>
            <Text style={{...small(),color:c().accent,fontWeight:"600"}}>{t("继续阅读","Continue")}</Text>
            <Text style={{...small(),flex:1,numberOfLines:1}}>{r.current()?.name.split("/").pop()}</Text>
          </View>
          <Text style={{fontSize:17,lineHeight:24,fontWeight:"600",color:c().ink,numberOfLines:lowWindow()?1:2}}>{r.readingTitle()}</Text>
        </View>
        <View style={{width:1,height:24,backgroundColor:c().border}}/>
        <Action id="locate" label={t("定位当前卡片","Locate card")} icon="locate" press={()=>p.chapters(r.current()!.name)}/>
      </View>:null}
      {!r.bookshelf()&&(!lowWindow()||folder())?<View style={{...row,minHeight:lowWindow()?44:52,gap:8,marginTop:4}}>
        {folder()?<View role="button" testID="parent" onPress={()=>folder.set(folder().split("/").slice(0,-1).join("/"))}
          accessibilityLabel={t("返回上一级","Up one folder")} pressedStyle={{opacity:0.65}} style={{...row,gap:8,flex:1,minHeight:48}}>
          <Icon name="back" size={20} color={c().body}/>
          <Text style={{flex:1,fontSize:16,fontWeight:"600",numberOfLines:1,color:c().ink}}>{current().title}</Text>
        </View>:<Text style={{flex:1,fontSize:16,fontWeight:"600",color:c().ink}}>
          {t("全部资料","All files")}
        </Text>}
      </View>:null}
      {r.bookshelf()?<Bookshelf r={r} importNotes={()=>p.sheet.set("import")}/>:<View style={{flex:1}}>
        {!entries().length?<Text style={{...small(),paddingVertical:16}}>{t("导入笔记后，资料会显示在这里","Imported notes will appear here")}</Text>:null}
        <List testID="documents" style={{flex:1}} each={entries()} estimatedItemSize={56}>
          {(item,i)=><LibraryRow id={item().path?"tree-"+i():"doc-"+(i()-current().children.size)}
            icon={item().path?"folder":p.docs().get(item().file)?.[0]?.rss?"rss":"file"}
            label={item().title} hint={cardCount(item().count)} last={i()===entries().length-1}
            current={r.current()?.name===item().file}
            press={()=>item().path?folder.set(item().path):p.chapters(item().file)}/>}
        </List>
      </View>}
    </View>}
  </View>;
}

export function Chapters(props:Props){
  const p=props.p;
  const query=signal("");
  const cards=computed(()=>(p.docs().get(p.document())??[]).filter(card=>
    !query()||(card.title+" "+card.trail).toLowerCase().includes(query().trim().toLowerCase())));
  let list:ListRef|undefined;
  function locate(){
    query.set("");
    const at=cards().findIndex(card=>card.id===p.r.current()?.id);
    if(at>=0)list?.scrollToIndex({index:at});
  }
  return <View style={{flex:1,paddingHorizontal:inset(),gap:8}}>
    <View style={row}>
      <Input testID="chapter-query" value={query()} onChange={e=>query.set(e.value)} placeholder={t("查找章节","Find a chapter")}
        style={{flex:1,height:48,color:c().ink,backgroundColor:c().control,borderRadius:8,paddingHorizontal:12}}/>
      <Action id="jump-current" label={t("定位当前卡片","Locate card")} icon="locate" press={locate}/>
    </View>
    <List ref={v=>{list=v;}} style={{flex:1}} each={cards()} estimatedItemSize={68}
      initialScrollIndex={Math.max(0,cards().findIndex(card=>card.id===p.r.current()?.id)-2)}>
      {(card,i)=><View testID={"chapter-"+i()} role="button" onPress={()=>p.jump(card())}
        accessibilityState={{selected:card().id===p.r.current()?.id}} focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().hover}}
        style={{...feedback,height:68,paddingHorizontal:12,justifyContent:"center",borderRadius:6,gap:6,
          backgroundColor:card().id===p.r.current()?.id?c().control:c().surface}}>
        {card().id===p.r.current()?.id?<View testID="chapter-current" style={{position:"absolute",left:0,width:2,height:24,borderRadius:1,backgroundColor:c().accent}}/>:null}
        {card().trail?<Text style={{...small(),numberOfLines:1}}>{card().trail}</Text>:null}
        <Text style={{fontSize:16,color:c().ink,numberOfLines:1}}>{card().title}</Text>
      </View>}
    </List>
  </View>;
}

export function Source(props:Props){
  const p=props.p;
  const r=p.r;
  return <Scroll style={{flex:1}}><View style={{padding:inset(),gap:16}}>
    <View style={{...row,gap:8}}><Icon name="book" color={c().accent} size={16}/><Text style={small()}>{t("当前来源","Current source")}</Text></View>
    <Text style={{fontSize:20,fontWeight:"600",color:c().ink,userSelect:"text"}}>{r.current()?.name}</Text>
    <Text style={small()}>{r.current()?.trail}</Text>
    <Text style={{color:c().body,fontSize:16}}>{r.current()?.title}</Text>
    <SourceFacts ctx={r.study.context} id={r.study.readingId()}/>
    <Line id="to-chapters" label={t("查看目录","Contents")} icon="book" press={()=>p.chapters(r.current()!.name)}/>
    <Line id="manage-current" label={t("管理本卡","Manage card")} icon="edit" press={()=>{p.page.set("");r.study.organize();}}/>
  </View></Scroll>;
}
