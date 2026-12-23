import {computed,List,Scroll,signal,Text,View,windowSize} from "nsh";
import type {Card,createReader} from "../../reader";
import {Button,small,focusRing,row,palette as c} from "../../Ui";
import {local as t} from "../i18n";
import {Insights} from "./Insights";
import {shelfFolders,FolderPanel} from "./Folders";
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
  const f=shelfFolders(r.prefs,r.transfer.directory),analysis=signal(false),source=signal(0);
  const grid=signal(true),filter=signal(false),selecting=signal(false),selected=signal(new Set<string>());
  const status=signal(0),age=signal(0),tag=signal(0);
  const all=computed(()=>books(r.cards(),new Map(s.data().arrivals)));
  const visible=computed(()=>{
    const date=new Date();
    const since=new Date(date.getFullYear(),date.getMonth(),date.getDate()-age()+1).getTime()/1000;
    return all().filter(b=>f.matches(b.name)&&(!source()||b.last.rss===(source()===2))&&
      [true,!b.read,b.read>0&&b.read<b.cards.length,b.read===b.cards.length,b.known===b.cards.length][status()]&&
      (!age()||(age()===-1?!b.arrival:b.arrival>=since))&&
      (!tag()||b.cards.some(card=>s.selectedLabels().get(card.id)?.has(tag()))));
  });
  const columns=()=>grid()?(windowSize().width>=1200?3:2):1;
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
  const label=(b:Book)=>t("已读 ","Read ")+Math.floor(b.read*100/b.cards.length)+"%   "+t("掌握 ","Known ")+Math.floor(b.known*100/b.cards.length)+"%";
  const tile=(b:Book,i:number)=><View testID={"book-"+i} role="button" accessibilityLabel={b.name+" "+label(b)}
    onLongPress={()=>toggle(b)} onPress={()=>selecting()?toggle(b):r.choose("file",b.name,b.last.id,!b.last.rss)}
    accessibilityState={{selected:selected().has(b.name)}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
    style={{flex:1,padding:grid()?12:8,gap:8,cursor:"pointer",borderRadius:grid()?8:0,borderBottomWidth:1,
      borderLeftWidth:grid()?3:0,borderLeftColor:selected().has(b.name)?c().accent:c().border,borderBottomColor:c().line,
      backgroundColor:selected().has(b.name)?c().tint:grid()?c().raised:c().surface}}>
    <Text style={{...small(),numberOfLines:1}}>{(selecting()?(selected().has(b.name)?"✓  ":"○  "):"")+b.cards.length+t(" 张"," cards")+(b.arrival?"   "+day(new Date(b.arrival*1000)):"")}</Text>
    <Text style={{fontSize:16,lineHeight:23,fontWeight:"600",color:c().ink,numberOfLines:grid()?2:1}}>{(f.map().get(b.name)?f.map().get(b.name)+" / ":"")+b.name}</Text>
    {grid()?<View style={{flex:1}}/>:null}
    <Text style={{...small(),color:c().body,fontSize:12}}>{label(b)}</Text>
    <View style={{height:3,backgroundColor:c().line}}>
      <View style={{height:3,width:`${100*b.read/b.cards.length}%`,backgroundColor:c().accent}}/>
    </View>
  </View>;
  return <View style={{flex:1,gap:10,paddingTop:8}}>
    {analysis()?<Insights s={s} close={()=>analysis.set(false)}/>:<View style={{flex:1,gap:8}}>
    {!selecting()?<View style={{...row,gap:6,flexWrap:"wrap"}}>
      {(["history","favorite","later"] as const).map((mode,i)=><Button id={"shelf-"+mode}
        label={[t("最近阅读","Recent"),t("收藏","Saved"),t("稍后再看","Later")][i]} press={()=>r.choose(mode)}/>)}
      <Button id="shelf-insights" label={t("足迹与查重","History & duplicates")} press={()=>analysis.set(true)}/>
    </View>:null}
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      <Text style={{...small(),flexGrow:1}}>{selecting()?chosen().length+t(" 张卡片"," cards"):visible().length+t(" 份资料"," sources")}</Text>
      {!selecting()||chosen().length?<Button id="shelf-folders" label={selecting()?t("移入","Move"):t("分组","Folders")} selected={f.open()||!!f.path()} press={()=>{filter.set(false);f.open.set(!f.open());}}/>:null}
      {!selecting()?<Button id="shelf-view" label={grid()?t("列表","List"):t("网格","Grid")} press={()=>grid.set(!grid())}/>:null}
      {!selecting()?<Button id="shelf-filter" label={t("筛选","Filter")} selected={filter()||!!(status()||age()||tag()||source())} press={()=>{f.open.set(false);filter.set(!filter());}}/>:null}
      <Button id="shelf-select" label={selecting()?t("取消","Cancel"):t("多选","Select")} press={()=>{if(selecting())clear();else{filter.set(false);f.open.set(false);selecting.set(true);}}}/>
    </View>
    {selecting()&&chosen().length?<View style={{...row,flexWrap:"wrap"}}>
      <Button id="books-fav" label={chosen().every(card=>card.favorite)?t("取消收藏","Unsave"):t("全部收藏","Save all")} press={()=>mark("favorite")}/>
      <Button id="books-later" label={chosen().every(card=>card.later)?t("移出稍后","Remove later"):t("加入稍后","Read later")} press={()=>mark("later")}/>
    </View>:null}
    {f.open()?<Scroll style={{maxHeight:Math.min(320,windowSize().height*0.42)}}><FolderPanel f={f} names={visible().filter(b=>selected().has(b.name)).map(b=>b.name)} done={clear}/></Scroll>:null}
    {filter()?<Scroll style={{maxHeight:Math.min(260,windowSize().height*0.32)}}>
      <View style={{gap:8}}>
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
    <List testID="books" style={{flex:1}} each={rows()} estimatedItemSize={grid()?150:108}>
      {(items,i)=><View style={{...row,gap:10,paddingBottom:10,alignItems:"stretch"}}>
        {items().map((b,j)=>tile(b,i()*columns()+j))}
        {columns()>items().length?<View style={{flex:columns()-items().length}}/>:null}
      </View>}
    </List>
    </View>}
  </View>;
}
