import {computed,List,Scroll,signal,Text,View,type ListRef} from "nsh";
import { Input } from "nsh/base";
import {libraryEntries} from "../desktop/features/LibraryEntries";
import {sourceTree,type Folder} from "../desktop/features/notes/outline";
import {palette as c,feedback,focusRing,small} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {Action,row} from "./Reading";
import {t,type Props} from "./reader";

export function Line(a:{id:string;icon:Glyph;label:string;press:()=>void;hint?:string;active?:boolean}){
  return <View testID={a.id} role="button" accessibilityLabel={a.label} onPress={a.press}
    accessibilityState={{selected:a.active}} focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().hover}}
    style={{...row,...feedback,minHeight:56,gap:12,paddingHorizontal:12,borderRadius:8,backgroundColor:a.active?c().control:c().surface}}>
    {a.active?<View style={{position:"absolute",left:0,width:2,height:24,borderRadius:1,backgroundColor:c().accent}}/>:null}
    <Icon name={a.icon} color={a.active?c().accent:c().muted} size={20}/>
    <Text style={{flex:1,color:c().ink,fontSize:16,lineHeight:24,fontWeight:a.active?"600":"400",numberOfLines:2}}>{a.label}</Text>
    {a.hint?<Text style={{...small(),fontVariant:"tabular-nums"}}>{a.hint}</Text>:null}
    <Icon name="right" color={c().muted} size={14}/>
  </View>;
}

export function Library(props:Props){
  const p=props.p;
  const r=p.r,folder=p.folder;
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
  return <View style={{flex:1,paddingHorizontal:12}}>
    {!folder()?<View style={{...row,flexWrap:"wrap",paddingVertical:8,gap:4,justifyContent:"space-between",borderBottomWidth:1,borderColor:c().line}}>
      {libraryEntries(r).map(e=><View role="button" testID={e.id} accessibilityLabel={e.title} onPress={e.go}
        focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().hover}}
        style={{...row,...feedback,gap:8,width:"48%",paddingHorizontal:12,minHeight:48,borderRadius:8}}>
        <Icon name={e.icon} color={c().muted} size={20}/>
        <Text style={{fontSize:14,color:c().ink,numberOfLines:2,flex:1}}>{e.title}</Text>
      </View>)}
    </View>:<Line id="parent" icon="back" label={folder()} press={()=>folder.set(folder().split("/").slice(0,-1).join("/"))}/>}
    <View style={{...row,paddingLeft:12}}>
      <Text style={{...small(),flex:1}}>{t("按来源阅读","Read by source")}</Text>
      <Action id="locate" label={t("定位当前卡片","Locate card")} icon="locate" disabled={!r.current()}
        press={()=>p.chapters(r.current()!.name)}/>
    </View>
    <List testID="documents" style={{flex:1}} each={entries()} estimatedItemSize={56}>
      {(item,i)=><Line id={item().path?"tree-"+i():"doc-"+(i()-current().children.size)}
        icon={item().path?"folder":p.docs().get(item().file)?.[0]?.rss?"rss":"file"}
        label={item().title} hint={item().file?String(item().count):undefined}
        active={r.current()?.name===item().file}
        press={()=>item().path?folder.set(item().path):p.chapters(item().file)}/>}
    </List>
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
  return <View style={{flex:1,paddingHorizontal:16,gap:8}}>
    <View style={row}>
      <Input testID="chapter-query" value={query()} onChange={e=>query.set(e.value)} placeholder={t("查找章节","Find a chapter")}
        style={{flex:1,height:40,color:c().ink,backgroundColor:c().control,borderRadius:8,paddingHorizontal:12}}/>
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
  return <Scroll style={{flex:1}}><View style={{padding:16,gap:16}}>
    <Text style={{fontSize:20,fontWeight:"600",color:c().ink,userSelect:"text"}}>{r.current()?.name}</Text>
    <Text style={small()}>{r.current()?.trail}</Text>
    <Text style={{color:c().body,fontSize:16}}>{r.current()?.title}</Text>
    <Line id="to-chapters" label={t("查看目录","Contents")} icon="book" press={()=>p.chapters(r.current()!.name)}/>
    <Line id="manage-current" label={t("管理本卡","Manage card")} icon="edit" press={()=>{p.page.set("");r.study.open("cards",true);}}/>
  </View></Scroll>;
}
