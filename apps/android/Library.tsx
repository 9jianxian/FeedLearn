import {Insights} from "../desktop/features/notes/Insights";
import {Bookshelf} from "../desktop/features/notes/Bookshelf";
import {tr} from "../desktop/features/i18n";
import {computed,List,Scroll,signal,Text,View,type ListRef} from "nsh";
import { Input } from "nsh/base";
import {libraryEntries} from "../desktop/features/LibraryEntries";
import {sourceTree,type Folder} from "../desktop/features/notes/outline";
import {palette as c,feedback,focusRing,small} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {Action,inset,Line,row,Section} from "./MobileUi";
import {t,type Props} from "./reader";

function Management(props:Props){
  const p=props.p;
  const entries=()=>libraryEntries(p.r);
  return <View style={{flex:1}}>{p.r.duplicates()?<Insights s={p.r.study} duplicates close={()=>p.r.duplicates.set(false)}/>:<Scroll style={{flex:1}}>
    <Section title={t("资料来源","Sources")}/>
    {entries().slice(0,4).map(e=><Line id={e.id} icon={e.icon} label={e.title} press={e.go}/>)}
    <View style={{height:1,backgroundColor:c().line,marginTop:8}}/>
    <Line id="manage-duplicates" icon="search" label={t("检查重复内容","Check duplicates")} press={()=>{p.r.study.prepareShelf();p.r.duplicates.set(true);}}/>
    <Section title={t("卡片与标记","Cards and notes")}/>
    {entries().slice(4).map(e=><Line id={e.id} icon={e.icon} label={e.title} press={e.go}/>)}
  </Scroll>}</View>;
}

export function Library(props:Props){
  const p=props.p;
  const r=p.r,folder=p.folder,history=signal(false),timeline=signal(false);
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
  return <View style={{flex:1,paddingHorizontal:inset()}}>
    <View style={{...row,gap:14,borderBottomWidth:1,borderColor:c().line}}>
      {["browse","records","manage"].map((key,i)=>{
        const active=()=>i===2?p.managing():i===1?p.records():!p.managing()&&!p.records();
        return <View role="button" testID={"library-"+key} accessibilityState={{selected:active()}}
          onPress={()=>{history.set(false);timeline.set(false);r.duplicates.set(false);p.managing.set(i===2);p.records.set(i===1);r.bookshelf.set(false);}}
          style={{minHeight:48,justifyContent:"center",borderBottomWidth:3,borderColor:active()?c().accent:"transparent"}}>
          <Text style={{fontSize:16,fontWeight:active()?"600":"400",color:active()?c().accent:c().muted}}>
            {[t("资料","Files"),t("记录","Activity"),t("管理","Manage")][i]}
          </Text>
        </View>;
      })}
      <View style={{flex:1}}/>
      {!p.managing()&&!p.records()?<View testID="bookshelf" role="button" style={{minHeight:44,width:46,alignItems:"center",justifyContent:"center"}}
        onPress={()=>{if(!r.bookshelf())r.study.prepareShelf();r.bookshelf.set(!r.bookshelf());}}>
        <Text style={{fontSize:14,color:c().accent}}>{r.bookshelf()?t("目录","Tree"):t("书架","Shelf")}</Text>
      </View>:null}
      {!p.records()&&!p.managing()?<Action id="locate" label={t("定位当前卡片","Locate card")} icon="locate" disabled={!r.current()}
        press={()=>p.chapters(r.current()!.name)}/>:null}
    </View>
    {p.records()&&!r.bookshelf()?timeline()?<Insights s={r.study} close={()=>timeline.set(false)}/>:<Scroll style={{flex:1}}>
      <Section title={t("阅读记录","Reading")}/>
      <Line id="record-history" icon="history" label={t("阅读历史","History")} press={()=>history.set(!history())}/>
      {history()?<View style={{paddingLeft:18,backgroundColor:c().control,borderRadius:10}}>
        <Line id="history-by-book" icon="folder" label={t("按资料查看","By document")} press={()=>r.openPaths("history")}/>
        <Line id="record-recent" icon="book" label={t("读过全文","Opened")} press={()=>p.choose("history")}/>
        <Line id="record-days" icon="clock" label={t("按日期查看","By day")} press={()=>{r.study.prepareShelf();timeline.set(true);}}/>
      </View>:null}
      <Line id="record-saved" icon="bookmark" label={tr("我的收藏")} press={()=>p.choose("favorite")}/>
      <Line id="record-later" icon="clock" label={tr("稍后再看")} press={()=>p.choose("later")}/>
      <Section title={t("我的标记","My notes")}/>
      <Line id="record-clips" icon="memo" label={t("翻阅摘录","Read excerpts")} press={()=>r.openPaths("marks")}/>
      {libraryEntries(r).slice(6).map(e=><Line id={"record-"+e.id} icon={e.icon} label={e.title} press={e.go}/>)}
    </Scroll>:r.bookshelf()?<Bookshelf r={r}/>:p.managing()?<Management p={p}/>:<View style={{flex:1}}>
      {folder()?<Line id="parent" icon="back" label={folder()} press={()=>folder.set(folder().split("/").slice(0,-1).join("/"))}/>:
        r.current()?<View testID="current-document" role="button" onPress={r.openDetail} pressedStyle={{opacity:0.7}}
          style={{gap:6,paddingVertical:16,marginTop:6,borderBottomWidth:1,borderColor:c().line}}>
          <View style={{...row,gap:8}}><Icon name="book" color={c().accent} size={16}/><Text style={{...small(),color:c().accent}}>{t("继续阅读","Continue reading")}</Text></View>
          <Text style={{fontSize:20,lineHeight:28,fontWeight:"600",color:c().ink,numberOfLines:2}}>{r.readingTitle()}</Text>
          <View style={{...row,gap:10}}><Text style={{...small(),flex:1,numberOfLines:1}}>{r.current()?.name}</Text><Icon name="arrow" color={c().accent} size={18}/></View>
        </View>:null}
      <Section title={t("资料目录","Documents")+"   "+entries().length}/>
      {!entries().length?<Action id="empty-library" primary label={tr("导入文件")} press={()=>p.sheet.set("import")}/>:null}
    <List testID="documents" style={{flex:1}} each={entries()} estimatedItemSize={56}>
      {(item,i)=><Line id={item().path?"tree-"+i():"doc-"+(i()-current().children.size)}
        icon={item().path?"folder":p.docs().get(item().file)?.[0]?.rss?"rss":"file"}
        label={item().title} hint={item().file?String(item().count):undefined}
        active={r.current()?.name===item().file}
        press={()=>item().path?folder.set(item().path):p.chapters(item().file)}/>}
    </List>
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
        style={{...feedback,height:68,paddingHorizontal:12,justifyContent:"center",borderRadius:8,gap:4,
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
    <Line id="to-chapters" label={t("查看目录","Contents")} icon="book" press={()=>p.chapters(r.current()!.name)}/>
    <Line id="manage-current" label={t("管理本卡","Manage card")} icon="edit" press={()=>{p.page.set("");r.study.open("cards",true);}}/>
  </View></Scroll>;
}
