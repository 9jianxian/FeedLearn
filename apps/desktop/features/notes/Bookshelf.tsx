import {computed,effect,List,Scroll,signal,Text,View,windowSize,type ListRef} from "nsh";
import {Input} from "nsh/base";
import {Icon,type Glyph} from "../../Art";
import {distinguishingParents,readDate as whenRead,shortPath} from "../presentation";
import {clickable,Button,IconButton,HintView,focusRing,palette as c,row,small} from "../../Ui";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {BarAction,BarMenu} from "../BarControls";
import {showMenu} from "../ActionMenu";
import {matchingSources} from "../reader/paths";
import {Chapters} from "../reader/Chapters";
import {Collections} from "./Folders";
import {Choice,filterNames,ShelfDialog,ShelfFilters,type Reader} from "./ShelfControls";

type Book={name:string;cards:Card[];last:Card;read:number;arrival:number};
function books(cards:Card[],arrivals:Map<string,number>){
  const groups=new Map<string,Book>();
  for(const card of cards){
    if(card.dismissed)continue;
    let b=groups.get(card.name);
    if(!b){
      b={name:card.name,cards:[],last:card,read:0,arrival:arrivals.get(card.name)??0};
      groups.set(card.name,b);
    }
    b.cards.push(card);
    if(card.lastRead!==null)b.read++;
    if((card.lastRead??0)>(b.last.lastRead??0))b.last=card;
  }
  return [...groups.values()].sort((a,b)=>(b.last.lastRead??0)-(a.last.lastRead??0)||b.arrival-a.arrival);
}

const fileTitle=(b:Book)=>b.last.rss?b.name:b.name.split("/").pop()!;
const progress=(b:Book)=>b.read===b.cards.length?t("读完","Finished"):b.read?
  t("已读 ","Read ")+b.read+" / "+b.cards.length:b.cards.length+t(" 张"," cards");
function BookRow(p:{b:Book;parent?:string;i:number;r:Reader;press:()=>void;menu:(at?:{x:number;y:number})=>void}){
  const v=p.r.shelf,phone=p.r.phone,over=signal(false);
  const ext=()=>p.b.last.rss?"":fileTitle(p.b).match(/\.(md|markdown|txt|pdf|html?|epub)$/i)?.[0]??"";
  const title=()=>fileTitle(p.b).slice(0,fileTitle(p.b).length-ext().length)||fileTitle(p.b);
  const selected=()=>v.selected().has(p.b.name);
  const path=()=>!p.b.last.rss&&p.b.name.includes("/")?p.b.name.slice(0,p.b.name.lastIndexOf("/")):"";
  const chapter=()=>p.b.read>0&&p.b.cards.length>1?p.b.last.title:"";
  const type=()=>p.b.last.rss?"rss":/\.pdf$/i.test(p.b.name)?"book":"file";
  const subtitle=()=>[p.parent?shortPath(p.parent,phone?20:36):"",whenRead(p.b.last.lastRead),phone&&p.parent?"":chapter(),!p.parent&&!chapter()?shortPath(path(),phone?20:36):""].filter(Boolean).join("   ·   ");
  const label=()=>p.b.name+" "+progress(p.b);
  return <View onMouseEnter={()=>over.set(true)} onMouseLeave={()=>over.set(false)} style={{paddingTop:2,paddingBottom:1,borderBottomWidth:1,borderColor:c().line}}>
    <View style={{...row,gap:0,borderRadius:10,paddingHorizontal:phone?2:10,backgroundColor:selected()||!v.selecting()&&p.r.study.byId().get(p.r.recentlyOpened())?.name===p.b.name?c().tint:"transparent"}}
      hoverStyle={{backgroundColor:selected()?c().tint:c().hover}}>
      <HintView testID={"book-"+p.i} role="button" hint={phone?undefined:(p.b.name)} accessibilityLabel={label()} accessibilityState={{selected:selected()}}
        onContextMenu={e=>{if(!phone&&!v.selecting())p.menu(e.pagePosition);}}
        onLongPress={()=>{if(phone&&!v.selecting())p.menu();}} onPress={p.press}
        focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().tint}}
        style={{...row,...clickable,borderRadius:9,flex:1,height:phone?70:68,gap:phone?10:16,paddingHorizontal:phone?2:8}}>
        {v.selecting()?<View style={{width:18,height:18,borderWidth:1,borderColor:selected()?c().accent:c().strongBorder,borderRadius:5,alignItems:"center",justifyContent:"center"}}>
          {selected()?<Icon name="tick" color={c().accent} size={15}/>:null}
        </View>:<Icon name={type()} color={type()==="rss"?c().warning:type()==="book"?c().blue:c().muted} size={phone?18:20}/>}
        <View style={{flex:1,gap:4}}>
          <View style={{...row,gap:2}}>
            <Text style={{fontSize:16,fontWeight:"500",color:c().ink,numberOfLines:1,lineHeight:23,flexShrink:1}}>{title()}</Text>
            {ext()&&title()!==fileTitle(p.b)?<Text style={{fontSize:12,color:c().muted}}>{ext()}</Text>:null}
          </View>
          {phone||subtitle()?<Text style={{...small(),numberOfLines:1}}>{[phone?progress(p.b):"",subtitle()].filter(Boolean).join("   ·   ")}</Text>:null}
        </View>
        {p.b.read===p.b.cards.length?!phone?<Icon name="tick" size={15} color={c().muted}/>:null:
          !phone?<Text style={{...small(),fontVariant:"tabular-nums",color:p.b.read?c().accent:c().muted}}>{progress(p.b)}</Text>:null}
      </HintView>
      {!v.selecting()?<IconButton reveal={phone||over()} id={"book-more-"+p.i} icon="more" label={t("更多操作","More actions")} press={()=>p.menu()}/>:null}
    </View>
  </View>;
}

export function Bookshelf(props:{r:Reader;importNotes?:()=>void}){
  const r=props.r,v=r.shelf,s=r.study,phone=r.phone,paths=r.paths;
  const {panel,query,selecting,selected,collection}=v;
  const menuBook=signal<Book|null>(null),unread=signal(false),favorite=signal(false);
  const add=signal<string[]>([]),directories=signal<string[]>([]);
  const shared=computed(()=>r.activity.differentAnchor());
  const resume=computed(()=>shared()?r.cards().find(c=>c.id===shared()![0]&&!c.dismissed):undefined);
  const local=computed(()=>{
    const id=r.activity.localId()||(!shared()&&r.activity.share()?r.activity.anchor()?.[0]:0);
    return id?r.cards().find(c=>c.id===id&&!c.dismissed):undefined;
  });
  function continueHere(){
    const card=local();
    if(!card)return;
    freeze();
    if(card.id===r.activity.localId())void r.resumeDocument(card,true);
    else r.resumeShared(card);
  }
  const arrivals=computed(()=>new Map(s.data().arrivals));
  const all=computed(()=>books(r.cards(),arrivals()));
  const parents=computed(()=>distinguishingParents(all().filter(b=>!b.last.rss).map(b=>b.name)));
  const localHint=signal<string|undefined>(undefined);
  effect(()=>{
    localHint.set(undefined);
    const card=local(),first=card&&r.documents().get(card.name)?.[0];
    if(!resume()||!card||!first)return;
    let cancelled=false;
    void r.activity.lastBook(first.id,true).then(point=>{
      if(cancelled||point?.[0]!==card.id)return;
      localHint.set(point[3]?t("第 ","Page ")+point[3]+t(" 页",""):point[2]+"%");
    });
    return ()=>{cancelled=true;};
  });
  const sourceBooks=computed(()=>v.special()?books(v.special()==="updates"?paths.current().list:paths.collected(),arrivals()):all());
  const dirs=computed(()=>{
    const result=new Set<string>();
    for(const b of all())if(!b.last.rss){
      let prefix="";
      for(const part of b.name.split("/").slice(0,-1)){prefix+=part+"/";result.add(prefix);}
    }
    return [...result].sort();
  });
  const rule=computed(()=>paths.rules().find(item=>item.name===collection()));
  const byCollection=computed(()=>{
    const current=rule();
    return current?matchingSources(current,sourceBooks()):sourceBooks();
  });
  const visible=computed(()=>{
    const term=query().trim().toLowerCase(),folders=[...v.folders()];
    const today=new Date();
    const since=new Date(today.getFullYear(),today.getMonth(),today.getDate()-(v.age()===1?6:29)).getTime()/1000;
    const result=byCollection().filter(b=>
      (!term||b.name.toLowerCase().includes(term))&&(!folders.length||folders.some(d=>b.name.startsWith(d)))&&
      (!v.source()||b.last.rss===(v.source()===2))&&(!v.age()||b.arrival>=since)&&
      [true,!b.read,b.read>0&&b.read<b.cards.length,b.read===b.cards.length][v.status()]&&
      (!v.tag()||b.cards.some(card=>s.selectedLabels().get(card.id)?.has(v.tag()))));
    if(v.sort()==="name")result.sort((a,b)=>fileTitle(a).localeCompare(fileTitle(b))||a.name.localeCompare(b.name));
    if(v.sort()==="arrival")result.sort((a,b)=>b.arrival-a.arrival);
    if(v.frozen.size)result.sort((a,b)=>(v.frozen.get(a.name)??Infinity)-(v.frozen.get(b.name)??Infinity));
    return result;
  });
  const chosen=computed(()=>visible().filter(b=>selected().has(b.name)));
  const total=computed(()=>chosen().reduce((n,b)=>n+b.cards.length,0));
  const eligible=computed(()=>chosen().flatMap(b=>b.cards).filter(card=>!r.delays().has(card.id)&&
    (!unread()||card.lastRead===null)&&(!favorite()||card.favorite)));
  const active=computed(()=>{
    const labels=filterNames();
    return [v.special()==="updates"?t("最近更新","Recent changes"):v.special()==="clips"?t("随手收集","Clips"):"",v.status()?labels.status[v.status()]:"",v.source()?labels.source[v.source()]:"",
      v.age()?labels.age[v.age()]:"",s.data().labels.find(item=>item[0]===v.tag())?.[2],...v.folders()].filter(Boolean).join(" · ");
  });
  const orderNames=()=>({recent:t("最近阅读","Recent"),arrival:t("最近导入","Imported"),name:t("名称","Name")});
  const compact=()=>phone||windowSize().width<870;
  let list:ListRef|undefined;
  function reset(){
    v.frozen.clear();v.scroll.reset();list?.scrollToIndex({index:0,animated:false});
  }
  function clear(){query.set("");v.reset();collection.set("");reset();}
  function toggle(b:Book){
    const next=new Set(selected());
    if(!next.delete(b.name))next.add(b.name);
    selected.set(next);
  }
  function select(b?:Book){
    panel.set("");selecting.set(true);selected.set(new Set(b?[b.name]:[]));
  }
  function collections(names:string[]=[],folders:string[]=[]){
    add.set(names);directories.set(folders);paths.refresh();
    panel.set("collections");
  }
  function freeze(){v.frozen.clear();visible().forEach((b,i)=>v.frozen.set(b.name,i));}
  function open(b:Book){freeze();if(v.special())r.visitShelf(b.last);else void r.resumeDocument(b.last);}
  function manage(b:Book){
    if(!phone)r.close();
    else v.cancel();
    r.notes.resetFilters();r.notes.open();
    const note=r.notes.imports().find(item=>item.name===b.name);
    if(note)r.notes.inspect(note);else r.notes.query.set(b.name);
  }
  function actions(b:Book){
    const local=!b.last.rss&&!b.last.sample&&!b.name.startsWith("Clips/");
    const text=local&&!phone&&/\.(md|markdown|txt)$/i.test(b.name);
    type Action={id:string;group:string;glyph:Glyph;label:string;run:()=>void};
    const items:Action[]=[
      {id:"book-continue",group:"read",glyph:"book",label:b.read?t("继续阅读","Resume"):t("开始阅读","Start reading"),run:()=>open(b)},
      {id:"book-contents",group:"read",glyph:"contents",label:t("查看目录","Contents"),run:()=>panel.set("chapters")},
      {id:"book-random",group:"read",glyph:"shuffle",label:t("随机阅读","Shuffle"),run:()=>r.readSet(b.cards,true)}
    ];
    if(text){
      if(r.missingNote()===b.name)items.push({id:"book-relink",group:"source",glyph:"restore",label:t("重新关联原件…","Relink original…"),run:()=>r.openNote(true,b.name)});
      else items.push({id:"book-original",group:"source",glyph:"external",label:t("打开原始笔记","Open original"),run:()=>r.openNote(false,b.name)},
        {id:"book-folder",group:"source",glyph:"folder",label:t("打开所在文件夹","Open folder"),run:()=>r.openNote(false,b.name,true)});
    }
    items.push({id:"book-collect",group:"organize",glyph:"library",label:t("加入常用组合","Add to collection"),run:()=>collections([b.name])});
    items.push({id:"book-cards",group:"organize",glyph:"stream",label:t("管理卡片","Manage cards"),run:()=>{
      freeze();v.cancel();r.manageBook(b.name);
    }});
    if(local)items.push({id:"book-manage",group:"organize",glyph:"settings",label:t("管理这份笔记","Manage note"),run:()=>manage(b)});
    if(phone)items.push({id:"book-select",group:"organize",glyph:"check",label:t("多选","Select"),run:()=>select(b)});
    return items;
  }
  function menu(b:Book,at?:{x:number;y:number}){
    menuBook.set(b);
    if(phone)panel.set("actions");
    else showMenu(actions(b).map(item=>({label:item.label,glyph:item.glyph,group:item.group,onSelect:item.run})),at);
  }
  const sortMenu=()=><ShelfDialog r={r} title={t("排序","Sort by")} menuWidth={176} height={phone?224:154}>
      <Scroll style={{flex:1}}>{(["recent","arrival","name"] as const).map(key=><Choice id={"sort-"+key} title={orderNames()[key]} active={v.sort()===key}
        press={()=>{v.order(key);reset();panel.set("");}}/>)}</Scroll>
    </ShelfDialog>;
  const filters=()=><ShelfFilters r={r} count={()=>visible().length} dirs={dirs()} reset={reset} saveFolders={()=>collections([],[...v.folders()])}/>;
  const groups=()=><Collections r={r} library={all().map(b=>b.name)} add={add()} directories={directories()} reset={reset}/>;
  function change(kind:"filter"|"sort"|"collections",open:boolean){
    if(open)panel.set(kind);
    else if(panel()===kind)panel.set("");
  }
  const widePhone=()=>phone&&windowSize().width>=520;
  const iconsOnly=()=>widePhone()&&windowSize().width<680;
  const tools=()=><View style={{...row,gap:phone?1:4}}>
    {phone?<BarAction touch={phone} compact={iconsOnly()} id="shelf-sort" label={orderNames()[v.sort()]} icon="sort" press={()=>panel.set("sort")}/>:
      <BarMenu id="shelf-sort" label={orderNames()[v.sort()]} icon="sort" open={panel()==="sort"} change={open=>change("sort",open)} content={sortMenu}/>}
    {phone&&!widePhone()?<View style={{flex:1}}/>:null}
    {phone?<BarAction touch={phone} compact={iconsOnly()} id="shelf-folders" icon="library" label={t("组合","Collections")} selected={!!rule()} press={()=>collections()}/>:
      <BarMenu id="shelf-folders" label={t("组合","Collections")} icon="library" compact={compact()} selected={!!rule()}
        open={panel()==="collections"} change={open=>open?collections():change("collections",false)} content={groups}/>}
    <BarAction touch={phone} id="shelf-select" icon="check" label={t("多选","Select")} compact={iconsOnly()||!phone&&compact()} press={()=>select()}/>
  </View>;
  const scopeCards=computed(()=>visible().flatMap(b=>b.cards));
  function exportClips(){
    const paragraphs=["# "+t("随手收集","Clips")];
    let length=0;
    for(const card of scopeCards()){
      const body=r.sectionText(card.id);
      length+=body.length;
      if(length>3500000){paths.error.set(t("内容过长，请使用完整备份","Too much text. Use a full backup."));return;}
      paragraphs.push("## "+card.title.replace(/[\\`*_[\]<>]/g,"\\  function readSelected")+"\n\n"+body.split("\n").map(v=>"    "+v).join("\n"));
    }
    r.transfer.dav.exportMarks(paragraphs.join("\n\n"));
  }
  const scopeLabel=()=>[rule()?.name,active()].filter(Boolean).join(" · ")+"  ·  "+visible().length+t(" 份笔记"," notes");
  const readScope=()=>!!rule()||!!v.special();
  const clearScope=()=>{collection.set("");v.reset();reset();};
  const scopeTitle=()=><View style={{...row,flex:1,gap:2}}>
    <Text style={{flex:1,fontSize:13,color:c().accent,numberOfLines:1}}>{scopeLabel()}</Text>
    {phone?<IconButton id="clear-criteria" icon="close" label={t("清除筛选","Clear filters")} press={clearScope}/>:null}
  </View>;
  function readSelected(random:boolean){
    if(!eligible().length)return;
    r.readSet(eligible(),random);
  }
  const addSelected=()=>collections(chosen().map(b=>b.name));
  return <View style={{flex:1,gap:phone?4:8,paddingTop:widePhone()?4:phone?10:0}}>
    {selecting()?<View style={{...row,minHeight:44}}>
      <Text style={{flex:1,fontSize:14,fontWeight:"500",color:c().ink}}>{t("已选 ","Selected ")+chosen().length+t(" 份，"," notes, ")+total()+t(" 张卡片"," cards")}</Text>
      <Button quiet id="shelf-select" label={t("取消","Cancel")} press={v.cancel}/>
    </View>:<View style={{gap:3}}>
      <View style={{...row,gap:phone?4:8}}>
        <View focusWithinStyle={{outlineWidth:1,outlineColor:c().strongBorder}} style={{...row,height:42,backgroundColor:c().raised,borderRadius:10,flex:1,paddingLeft:12,paddingRight:4}}>
          <Icon name="search" color={c().muted} size={17}/>
          <Input testID="shelf-query" value={query()} placeholder={t("搜索笔记名称或路径","Find a note or path")}
            onChange={e=>{query.set(e.value);reset();}} style={{flex:1,height:42,fontSize:15,color:c().ink,placeholderColor:c().muted,backgroundColor:"transparent"}}/>
          {query()?<IconButton id="shelf-clear" icon="close" label={t("清空搜索","Clear search")} press={()=>{query.set("");reset();}}/>:null}
        </View>
        {phone?<BarAction touch={phone} id="shelf-filter" icon="filter" label={t("筛选","Filter")} selected={!!active()} press={()=>panel.set("filter")}/>:
          <BarMenu id="shelf-filter" label={t("筛选","Filter")} icon="filter" compact={compact()} selected={!!active()}
            open={panel()==="filter"} change={open=>change("filter",open)} content={filters}/>}
        {!phone||widePhone()?tools():null}
      </View>
      {phone&&!widePhone()?tools():null}
      {active()||rule()?<View style={{paddingLeft:6}}>
        {phone&&!widePhone()?scopeTitle():null}
        <View style={{...row,gap:3,justifyContent:"flex-end"}}>
          {!phone||widePhone()?scopeTitle():null}
          {v.special()==="clips"&&visible().length?<BarAction touch={phone} id="clip-export" icon="external" label={t("导出 MD","Export MD")} press={()=>{if(!r.transfer.busy())exportClips();}}/>:null}
          {readScope()&&visible().length?<BarAction touch={phone} id="group-random" icon="shuffle" label={t("随机读","Shuffle")} press={()=>r.readSet(scopeCards(),true)}/>:null}
          {readScope()&&visible().length?<BarAction touch={phone} id="group-read" icon="book" label={t("按序读","Read in order")} press={()=>r.readSet(scopeCards(),false)}/>:null}
          {!phone?<IconButton id="clear-criteria" icon="close" label={t("清除筛选","Clear filters")} press={clearScope}/>:null}
        </View>
      </View>:null}
      {(local()||resume())&&!rule()&&!active()&&!query()?<View style={{flexDirection:widePhone()?"row":"column"}}>
        {local()?<View style={{flex:widePhone()?1:undefined}}><Choice id="continue-local" icon="book" title={(resume()?t("本机位置 · ","This device · "):t("继续阅读 · ","Continue · "))+local()!.title} hint={localHint()} press={continueHere}/></View>:null}
        {resume()?<View style={{flex:widePhone()?1:undefined}}><Choice id="resume-shared" icon="restore" title={t("共享位置 · ","Shared · ")+resume()!.title} hint={shared()![2]+"%"} press={()=>{freeze();r.resumeShared(resume()!);}}/></View>:null}
      </View>:null}
    </View>}
    {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
    {paths.error()&&!panel()?<Text style={{...small(),color:c().danger}}>{paths.error()}</Text>:null}
    {!visible().length?<View style={{flex:1,alignItems:"center",justifyContent:"center",gap:12}}>
      <Icon name={all().length?"search":"library"} color={c().muted} size={24}/>
      <Text style={small()}>{all().length?t("没有符合条件的笔记","No matching notes"):t("书架暂无可读笔记","No readable notes yet")}</Text>
      {all().length?<Button id="shelf-reset" label={t("显示全部笔记","Show all notes")} press={()=>{v.cancel();clear();}}/>:
        <Button id="shelf-import" primary label={t("导入笔记","Import notes")} press={props.importNotes??(()=>{r.close();void r.pick();})}/>}
    </View>:<List testID="books" ref={node=>{list=node;}} contentOffset={v.scroll.start()} onScroll={v.scroll.scroll}
      style={{flex:1}} each={visible()} keyExtractor={b=>b.name} estimatedItemSize={phone?74:72}>
      {(item,i)=><BookRow b={item()} parent={parents().get(item().name)} i={i()} r={r} press={()=>{if(!panel()){if(selecting())toggle(item());else open(item());}}} menu={at=>menu(item(),at)}/>}
    </List>}
    {selecting()?<View style={{...row,borderTopWidth:1,borderColor:c().line,paddingVertical:6,gap:phone?3:8}}>
      {phone||!total()?<Button id="save-range" quiet label={t("加入组合","Collect")} disabled={!total()} press={addSelected}/>:
        <BarMenu above id="save-range" label={t("加入组合","Collect")} icon="library" open={panel()==="collections"}
          change={open=>open?addSelected():change("collections",false)} content={groups}/>}
      <IconButton id="selection-more" label={t("更多","More")} icon="more" press={()=>panel.set("more")}/>
      <View style={{flex:1}}/>
      <Button primary id="start-reading" label={t("开始阅读","Read")} disabled={!total()} press={()=>{favorite.set(false);unread.set(false);panel.set("read");}}/>
    </View>:null}
    {phone&&panel()==="sort"?sortMenu():null}
    {phone&&panel()==="filter"?filters():null}
    {phone&&panel()==="collections"?groups():null}
    {panel()==="chapters"&&menuBook()?<Chapters r={r} shelf={{cards:menuBook()!.cards,close:()=>panel.set("")}}
      selected={()=>{const b=menuBook()!;const current=b.cards.findIndex(card=>card.id===r.current()?.id);return current>=0?current:b.cards.indexOf(b.last);}} jump={i=>{freeze();r.visitShelf(menuBook()!.cards[i]);}}/>:null}
    {panel()==="actions"&&menuBook()?<ShelfDialog r={r} title={fileTitle(menuBook()!)} height={122+actions(menuBook()!).length*46}>
      <Scroll style={{flex:1}}>
        <Text style={{...small(),paddingLeft:10,marginBottom:6,numberOfLines:1}}>{progress(menuBook()!)}</Text>
        {actions(menuBook()!).map((item,i)=><View style={{borderTopWidth:i===3?1:0,borderColor:c().line}}>
          <Choice id={item.id} icon={item.glyph} title={item.label} press={()=>{panel.set("");item.run();}}/>
        </View>)}
      </Scroll>
    </ShelfDialog>:null}
    {panel()==="more"?<ShelfDialog r={r} title={t("选择笔记","Select notes")} height={182}>
      <View>
        <Choice id="select-all" icon="check" title={t("全选当前列表","Select all in view")} hint={String(visible().length)} press={()=>{selected.set(new Set(visible().map(b=>b.name)));panel.set("");}}/>
        <Choice id="selection-reset" icon="close" title={t("取消全部选择","Clear selection")} press={()=>select()}/>
      </View>
    </ShelfDialog>:null}
    {panel()==="read"?<ShelfDialog r={r} title={t("选读 ","Read ")+eligible().length+t(" 张卡片"," cards")} height={250}>
      <Scroll style={{flex:1}}>
        <Choice id="only-unread" title={t("只读未读卡片","Unread cards only")} active={unread()} press={()=>unread.set(!unread())}/>
        <Choice id="only-fav" title={t("只读收藏","Favorites only")} active={favorite()} press={()=>favorite.set(!favorite())}/>
        <View style={{...row,justifyContent:"flex-end",marginTop:12}}>
          <Button id="books-random" label={t("随机读","Shuffle")} disabled={!eligible().length} press={()=>readSelected(true)}/>
          <Button id="books-read" primary label={t("按序读","Read in order")} disabled={!eligible().length} press={()=>readSelected(false)}/>
        </View>
      </Scroll>
    </ShelfDialog>:null}
  </View>;
}
