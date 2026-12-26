import {Menu} from "nsh/desktop";
import {computed,List,Scroll,signal,Text,View,windowSize} from "nsh";
import type {Card,createReader} from "../../reader";
import {Button,small,focusRing,row,palette as c} from "../../Ui";
import {local as t} from "../i18n";
import {Insights} from "./Insights";
import {shelfFolders,FolderPanel} from "./Folders";
import {Icon} from "../../Art";
import {day} from "../study/learning";

type Book={name:string;cards:Card[];last:Card;read:number;known:number;arrival:number};
export function books(cards:Card[],arrivals:Map<string,number>){
  const groups=new Map<string,Book>();
  for(const card of cards){
    if(card.dismissed)continue;
    let b=groups.get(card.name);
    if(!b){
      b={name:card.name,cards:[],last:card,read:0,known:0,arrival:arrivals.get(card.name)??0};
      groups.set(card.name,b);
    }
    b.cards.push(card);
    if(card.lastRead!==null)b.read++;
    if(card.mastered)b.known++;
    if((card.lastRead??0)>(b.last.lastRead??0))b.last=card;
  }
  return [...groups.values()].sort((a,b)=>(b.last.lastRead??0)-(a.last.lastRead??0)||b.arrival-a.arrival);
}
export function Bookshelf(props:{r:ReturnType<typeof createReader>}){
  const r=props.r,s=r.study;
  const f=shelfFolders(r.prefs,r.transfer.directory,{load:r.layout.load,save:r.paths.mergeFolders}),analysis=signal(false),history=signal(false),source=signal(0);
  const shared=r.activity.share()?r.activity.anchor():null;
  const resume=shared?r.cards().find(c=>c.id===shared[0]&&!c.dismissed):undefined;
  const grid=signal(!r.phone),filter=signal(false),selecting=signal(false),selected=signal(new Set<string>());
  const status=signal(0),age=signal(0),tag=signal(0);
  const directory=signal(new Set<string>());
  function toggleDirectory(d:string){
    const next=new Set(directory());
    if(next.has(d))next.delete(d);else next.add(d);
    directory.set(next);selected.set(new Set());
  }
  const all=computed(()=>books(r.cards(),new Map(s.data().arrivals)));
  const visible=computed(()=>{
    const date=new Date();
    const since=new Date(date.getFullYear(),date.getMonth(),date.getDate()-age()+1).getTime()/1000;
    return all().filter(b=>(!directory().size||[...directory()].some(prefix=>b.name.startsWith(prefix)))&&f.matches(b.name)&&(!source()||b.last.rss===(source()===2))&&
      [true,!b.read,b.read>0&&b.read<b.cards.length,b.read===b.cards.length,b.known===b.cards.length][status()]&&
      (!age()||(age()===-1?!b.arrival:b.arrival>=since))&&
      (!tag()||b.cards.some(card=>s.selectedLabels().get(card.id)?.has(tag()))));
  });
  const wide=()=>!r.phone&&windowSize().width>=1120;
  const columns=()=>grid()?(wide()?3:windowSize().width<342?1:2):1;
  const directories=computed(()=>{
    const paths=new Set<string>();
    for(const b of all())if(!b.last.rss){
      const parts=b.name.split("/");parts.pop();
      let parent="";
      for(const part of parts){parent+=part+"/";paths.add(parent);}
    }
    return [...paths].sort();
  });
  const chapters=signal<Book|null>(null);
  const one=()=>selected().size===1?visible().find(b=>selected().has(b.name)):undefined;
  function remove(b:Book){
    if(!r.notes.imports().length)r.notes.open();
    const entry=r.notes.imports().find(n=>n.name===b.name);
    if(entry){r.bookshelf.set(false);r.notes.deleting.set([entry]);}
  }
  const continueBook=(b:Book)=>void r.resumeDocument(b.last);
  function context(b:Book,at:{x:number;y:number}){
    if(r.phone)return;
    const local=!b.last.rss&&!b.last.sample&&!b.name.startsWith("Clips/");
    const text=local&&/\.(md|markdown|txt)$/i.test(b.name);
    void Menu.popup([
      {label:t("继续阅读","Continue"),onSelect:()=>continueBook(b)},
      {label:t("随机读这份资料","Shuffle this book"),onSelect:()=>r.readSet(b.cards,true)},
      {label:t("查看目录","Contents"),onSelect:()=>chapters.set(b)},
      {type:"separator"},
      text&&{label:t("打开原始笔记","Open original"),onSelect:()=>r.openNote(false,b.name)},
      text&&{label:t("打开所在文件夹","Open folder"),onSelect:()=>r.openNote(false,b.name,true)},
      text&&{label:t("重新关联原件…","Relink original…"),onSelect:()=>r.openNote(true,b.name)},
      local&&{label:t("预览更新","Preview update"),onSelect:()=>r.refreshNote(b.name,b.last.id)},
      {label:t("移入分组","Move to group"),onSelect:()=>{clear();toggle(b);f.open.set(true);}},
      local&&{label:t("从知识库移除…","Remove from library…"),onSelect:()=>remove(b)}
    ],at);
  }
  function range(){
    return (selecting()?chosen():visible().flatMap(b=>b.cards)).filter(card=>
      (!tag()||s.selectedLabels().get(card.id)?.has(tag()))&&(!unread()||card.lastRead===null)&&(!fav()||card.favorite));
  }
  const unread=signal(false),fav=signal(false);
  const saveRange=()=><Button id="save-range" label={t("存为常用","Save range")} disabled={!range().length} press={()=>{
        const folders=!selecting()&&!f.path()&&!tag()&&!source()&&!status()&&!age()&&!unread()&&!fav()?[...directory()]:[];
        r.paths.start(folders.length?[]:range().map(c=>c.name),folders);
      }}/>;
  const bulk=()=><View style={{gap:6,paddingVertical:6,borderTopWidth:1,borderColor:c().line,backgroundColor:c().surface}}>
    {one()&&r.phone?<View style={{...row,gap:5,flexWrap:"wrap"}}>
      <Button id="book-contents" label={t("目录","Contents")} press={()=>chapters.set(one()!)}/>
      <Button id="book-continue" label={t("继续阅读","Continue")} press={()=>continueBook(one()!)}/>
      {!one()!.last.rss&&!one()!.last.sample&&!one()!.name.startsWith("Clips/")?<Button id="book-update" label={t("更新","Update")} press={()=>r.refreshNote(one()!.name,one()!.last.id)}/>:null}
      {!one()!.last.rss&&!one()!.last.sample?<Button id="book-remove" label={t("移除…","Remove…")} press={()=>remove(one()!)}/>:null}
    </View>:null}
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      {saveRange()}
      <Button id="books-read" label={t("按序读","Read")} press={()=>r.readSet(range(),false)}/>
      <Button id="books-random" primary label={t("随机读","Shuffle")} press={()=>r.readSet(range(),true)}/>
      <Button id="books-fav" label={chosen().every(card=>card.favorite)?t("取消收藏","Unsave"):t("全部收藏","Save all")} press={()=>mark("favorite")}/>
      <Button id="books-later" label={chosen().every(card=>card.later)?t("移出稍后","Remove later"):t("加入稍后","Read later")} press={()=>mark("later")}/>
    </View>
  </View>;
  const rows=computed(()=>Array.from({length:Math.ceil(visible().length/columns())},(_,i)=>visible().slice(i*columns(),(i+1)*columns())));
  const chosen=computed(()=>visible().flatMap(b=>selected().has(b.name)?b.cards:[]));
  function clear(){f.open.set(false);selected.set(new Set());selecting.set(false);}
  function toggle(b:Book){
    selecting.set(true);filter.set(false);
    const set=new Set(selected());
    if(set.has(b.name))set.delete(b.name);else set.add(b.name);
    selected.set(set);
  }
  function mark(field:"favorite"|"later"){
    s.flagShelf(chosen().map(card=>card.id),field,!chosen().every(card=>card[field]));
    if(!s.error())clear();
  }
  const label=(b:Book)=>b.read===0?t("未读","Unread"):b.read===b.cards.length?t("读完","Finished"):t("已读 ","Read ")+Math.floor(b.read*100/b.cards.length)+"%";
  const tile=(b:Book,i:number)=><View testID={"book-"+i} role="button" accessibilityLabel={b.name+" "+label(b)}
    onContextMenu={e=>context(b,e.pagePosition)} onLongPress={()=>toggle(b)} onPress={()=>selecting()?toggle(b):continueBook(b)}
    accessibilityState={{selected:selected().has(b.name)}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
    style={{flex:1,cursor:"pointer",gap:7,paddingBottom:8,borderBottomWidth:grid()?0:1,borderColor:c().line,
      backgroundColor:selected().has(b.name)?c().tint:c().surface}}>
    <View style={{flexDirection:"row",borderRadius:grid()?9:4,overflow:"hidden",minHeight:grid()?134:72,
      backgroundColor:!grid()?"transparent":b.last.rss?c().warningBg:/\.pdf$/i.test(b.name)?c().blueBg:c().tint}}>
      <View style={{width:grid()?8:4,backgroundColor:b.last.rss?c().warning:/\.pdf$/i.test(b.name)?c().blue:c().accent}}/>
      <View style={{flex:1,padding:grid()?13:9,gap:8,borderLeftWidth:grid()?3:0,borderColor:"#111e2312"}}>
        <View style={{...row,gap:5}}>
          <Icon name={selecting()?selected().has(b.name)?"tick":"stream":b.last.rss?"rss":"book"} size={15}
            color={b.last.rss?c().warning:/\.pdf$/i.test(b.name)?c().blue:c().accent}/>
          <Text style={{...small(),flex:1,numberOfLines:1,color:c().body}}>{b.cards.length+t(" 张"," cards")+(!grid()?"   ·   "+label(b):"")}</Text>
          {selecting()?<Text style={{color:c().accent,fontWeight:"600"}}>{selected().has(b.name)?"✓":"○"}</Text>:null}
        </View>
        <Text style={{fontSize:grid()?17:16,lineHeight:23,fontWeight:"600",color:c().ink,numberOfLines:grid()?3:1}}>{b.last.rss?b.name:b.name.split("/").pop()}</Text>
        {grid()?<View style={{flex:1}}/>:null}
        {!grid()&&b.read>0&&b.cards.length>1?<Text style={{...small(),color:c().body,numberOfLines:1}}>{b.last.title}</Text>:null}
        <Text style={{...small(),fontSize:12,numberOfLines:1}}>{f.map().get(b.name)||(!b.last.rss&&b.name.includes("/")?b.name.slice(0,b.name.lastIndexOf("/")):"")||(b.arrival?day(new Date(b.arrival*1000)):b.last.rss?"RSS":t("本地笔记","Local note"))}</Text>
      </View>
    </View>
    {grid()?<Text style={{...small(),fontVariant:"tabular-nums",fontSize:12}}>{label(b)}</Text>:null}
    <View style={{height:3,backgroundColor:c().line}}>
      <View style={{height:3,width:`${100*b.read/b.cards.length}%`,backgroundColor:c().accent}}/>
    </View>
  </View>;
  return <View style={{flex:1,gap:10,paddingTop:8}}>
    {chapters()?<View style={{flex:1,gap:8}}>
      <View style={row}><Button id="shelf-back" label={t("返回书架","Back")} press={()=>chapters.set(null)}/><Text style={{...small(),flex:1,numberOfLines:1}}>{chapters()!.name}</Text></View>
      <List style={{flex:1}} each={chapters()!.cards} estimatedItemSize={48}>{(card,i)=>
        <View testID={"shelf-chapter-"+i()} role="button" onPress={()=>r.choose("file",card().name,card().id,true)} style={{height:48,justifyContent:"center",cursor:"pointer"}}>
          <Text style={{color:c().ink,numberOfLines:1,fontSize:16}}>{(i()+1)+"   "+card().title}</Text>
        </View>}</List>
    </View>:analysis()?<Insights s={s} close={()=>analysis.set(false)}/>:<View style={{flex:1,gap:8}}>
    {!selecting()&&!r.phone?<View style={{...row,gap:8,paddingBottom:6,borderBottomWidth:1,borderColor:c().line}}>
      <Button id="shelf-ranges" label={t("阅读范围","Read from")} press={()=>r.openPaths("ranges")}/>
      <Button id="shelf-history" label={t("阅读历史","History")} selected={history()} press={()=>history.set(!history())}/>
      {history()?<View style={{...row,flexWrap:"wrap",flex:1}}>
        <Button id="history-by-book" label={t("按资料查看","By document")} press={()=>r.openPaths("history")}/>
        <Button id="shelf-opened" label={t("读过全文","Opened")} press={()=>r.choose("history")}/>
        <Button id="shelf-insights" label={t("按日期查看","By day")} press={()=>analysis.set(true)}/>
      </View>:<View style={{...row,gap:8}}>
        <Button id="shelf-favorite" label={t("我的收藏","Saved")} press={()=>r.choose("favorite")}/>
        <Button id="shelf-later" label={t("稍后再看","Later")} press={()=>r.choose("later")}/>
      </View>}
    </View>:null}
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      <Text style={{...small(),flexGrow:1}}>{selecting()?chosen().length+t(" 张卡片"," cards"):visible().length+t(" 份资料"," sources")}</Text>
      {!selecting()||chosen().length?<Button id="shelf-folders" label={selecting()?t("移入","Move"):t("分组","Folders")} selected={f.open()||!!f.path()} press={()=>{filter.set(false);f.open.set(!f.open());}}/>:null}
      {!selecting()?<Button id="shelf-view" label={grid()?t("列表","List"):t("网格","Grid")} press={()=>grid.set(!grid())}/>:null}
      {!selecting()?<Button id="shelf-filter" label={t("筛选","Filter")} selected={filter()||!!(status()||age()||tag()||source()||directory().size||unread()||fav())} press={()=>{f.open.set(false);filter.set(!filter());}}/>:null}
      <Button id="shelf-select" label={selecting()?t("取消","Cancel"):t("多选","Select")} press={()=>{if(selecting())clear();else{filter.set(false);f.open.set(false);selecting.set(true);}}}/>
    </View>
    {filter()?<View style={{...row,gap:8,flexWrap:"wrap"}}>
      <Button id="share-position" label={r.activity.share()?t("已共享阅读位置","Sharing position"):t("共享阅读位置","Share position")} selected={r.activity.share()} press={r.activity.enable}/>
      <Text style={{...small(),flex:1}}>{t("全文进度随知识库同步，外观和浏览记录保留在本机。","Full-text progress syncs with the library. Visits stay local.")}</Text>
    </View>:null}
    {resume&&!selecting()&&!filter()&&!f.open()?<View role="button" testID="resume-shared" onPress={()=>r.resumeShared(resume)}
      style={{...row,cursor:"pointer",minHeight:42,gap:9,paddingHorizontal:10,backgroundColor:c().tint,borderRadius:7}}>
      <Text style={{...small(),color:c().accent}}>{t("接着读","Resume")}</Text>
      <Text style={{...small(),flex:1,color:c().ink,numberOfLines:1}}>{resume.title}</Text>
      <Text style={small()}>{shared![2]+"%"}</Text>
    </View>:null}
    {f.open()?<Scroll style={{maxHeight:Math.min(320,windowSize().height*0.42)}}><FolderPanel f={f} names={visible().filter(b=>selected().has(b.name)).map(b=>b.name)} done={clear}/></Scroll>:null}
    {filter()?<Scroll style={{maxHeight:Math.min(260,windowSize().height*0.32)}}>
      <View style={{gap:8}}>
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          <Button id="only-unread" label={t("只读未读卡片","Unread cards")} selected={unread()} press={()=>unread.set(!unread())}/>
          <Button id="only-fav" label={t("只读收藏","Saved cards")} selected={fav()} press={()=>fav.set(!fav())}/>
          {saveRange()}
          <Button id="shelf-read" label={t("按序读","Read")} press={()=>r.readSet(range(),false)}/>
          <Button id="shelf-random" label={t("随机读","Shuffle")} primary press={()=>r.readSet(range(),true)}/>
        </View>
        {directories().length?<View style={{...row,flexWrap:"wrap",gap:5}}>
          <Text style={small()}>{t("文件夹可多选","Choose folders")}</Text>
          {directory().size?<Button id="clear-folders" label={t("清除","Clear")} press={()=>directory.set(new Set())}/>:null}
          {directories().map((d,i)=><Button id={"folder-filter-"+i} label={d} selected={directory().has(d)} press={()=>toggleDirectory(d)}/> )}
        </View>:null}
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          {[t("全部","All"),t("未读","Unread"),t("在读","Reading"),t("读完","Read"),t("已掌握","Known")].map((v,i)=><Button id={"shelf-status-"+i} label={v} selected={status()===i} press={()=>status.set(i)}/>)}
        </View>
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          {[0,7,30,-1].map((v,i)=><Button id={"shelf-age-"+i} label={[t("导入时间不限","Any date"),t("近 7 天","7 days"),t("近 30 天","30 days"),t("日期未知","Undated")][i]} selected={age()===v} press={()=>age.set(v)}/>)}
        </View>
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          {[t("所有来源","All sources"),t("本地笔记","Notes"),t("订阅文章","Feeds")].map((label,i)=><Button id={"shelf-source-"+i} label={label} selected={source()===i} press={()=>source.set(i)}/>)}
        </View>
        <View style={{...row,flexWrap:"wrap",gap:5}}>
          {s.data().labels.map(l=><Button id={"shelf-tag-"+l[0]} label={(l[1]==="tag"?"# ":"/ ")+l[2]} selected={tag()===l[0]} press={()=>tag.set(tag()===l[0]?0:l[0])}/>)}
        </View>
      </View>
    </Scroll>:null}
    {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
    {!visible().length?<Text style={small()}>{t("没有符合条件的资料","No matching sources")}</Text>:null}
    <View style={{flex:1,flexDirection:"row",gap:12}}>
    {wide()&&!selecting()?<Scroll style={{width:172,flexGrow:0,backgroundColor:c().side,borderRadius:8}}>
      <View style={{gap:6,padding:10}}>
        <Text style={small()}>{t("书架分组","Folders")}</Text>
        {["",...f.sort().paths].map((path,i)=><Button id={"group-nav-"+i} selected={f.path()===path} label={path||t("所有资料","All books")} press={()=>f.path.set(path)}/>)}
        <Text style={{...small(),marginTop:12}}>{t("最近阅读","Recent")}</Text>
        {all().filter(b=>b.read).slice(0,6).map(b=><View role="button" onPress={()=>continueBook(b)} style={{cursor:"pointer",paddingVertical:7}}>
          <Text style={{color:c().body,fontSize:14,numberOfLines:2}}>{b.last.title}</Text>
        </View>)}
      </View>
    </Scroll>:null}
    <List testID="books" style={{flex:1}} each={rows()} estimatedItemSize={grid()?194:136}>
      {(items,i)=><View style={{...row,gap:10,paddingBottom:10,alignItems:"stretch"}}>
        {items().map((b,j)=>tile(b,i()*columns()+j))}
        {columns()>items().length?<View style={{flex:columns()-items().length}}/>:null}
      </View>}
    </List>
    </View>
    {selecting()&&chosen().length&&!f.open()?bulk():null}
    </View>}
  </View>;
}
