import {BarAction,BarMenu,BarTab} from "../BarControls";
import {Choice,field} from "../notes/ShelfControls";
import {leaf} from "../study/labelTree";
import {ReaderPopup} from "./ReaderPopup";
import {Input} from "nsh/base";
import {computed,fontScale,keyboardFrame,List,Scroll,safeArea,signal,Text,View,windowSize} from "nsh";
import type {createReader} from "../../reader";
import {Button,IconButton,small,palette as c,row,focusRing} from "../../Ui";
import {local as t} from "../i18n";
type Props={r:ReturnType<typeof createReader>};

function FavoriteFolders(p:Props){
  const r=p.r,a=r.activity,open=signal(false),term=signal("");
  const data=r.study.savedFolders;
  const label=()=>a.folder()===-1?t("未分类","Unfiled"):data().labels.find(l=>l[0]===a.folder())?.[2]??t("全部收藏","All favorites");
  const select=(id:number)=>{a.folder.set(id);r.selectActivity(false,a.filter());open.set(false);};
  const change=(value:boolean)=>{term.set("");open.set(value);};
  const content=()=> <View style={{width:r.phone?"100%":302,padding:12,paddingBottom:r.phone?safeArea().bottom+14:12,gap:5,
    height:Math.min(Math.max(178,windowSize().height-(r.phone?keyboardFrame().height+54:148)),500,182+46*data().labels.length+(r.phone?24:0)+(data().labels.length>7?48:0))}}>
    {data().labels.length>7?<Input testID="saved-query" style={field()} placeholder={t("搜索收藏夹","Find folders")} value={term()} onChange={e=>term.set(e.value)}/>:null}
    <Scroll style={{flex:1}}>
      {!term()?<View style={{borderBottomWidth:1,borderColor:c().line}}>
        <Choice id="saved-all" title={t("全部收藏","All favorites")} hint={String(data().count)} active={!a.folder()||!data().members.has(a.folder())} press={()=>select(0)}/>
        <Choice id="saved-unfiled" title={t("未分类","Unfiled")} hint={String(data().members.get(-1)?.size??0)} active={a.folder()===-1} press={()=>select(-1)}/>
      </View>:null}
      {data().rows("folder",term(),new Set()).map(v=><View style={{paddingLeft:Math.min(5,v.depth)*12}}>
        <Choice id={"saved-folder-"+v.label[0]} title={v.title} icon="folder" hint={String(data().members.get(v.label[0])?.size??0)}
          active={a.folder()===v.label[0]} press={()=>select(v.label[0])}/>
      </View>)}
    </Scroll>
    <View style={{borderTopWidth:1,borderColor:c().line}}>
      <Choice id="saved-manage" icon="settings" title={t("管理收藏夹","Manage folders")} press={()=>{open.set(false);r.study.browseLabels("folder");}}/>
    </View>
  </View>;
  const short=()=>{const name=leaf(label()),n=r.phone?5:9;return name.length>n?name.slice(0,n)+"…":name;};
  return r.phone?<View>
    <BarAction touch id="saved-folders" icon="down" label={short()} selected={!!a.folder()} press={()=>change(true)}/>
    {open()?<ReaderPopup phone label={label()} close={()=>change(false)}>{content()}</ReaderPopup>:null}
  </View>:<BarMenu id="saved-folders" icon="down" label={short()} selected={!!a.folder()} open={open()} change={change} content={content}/>;
}

export function ActivityBar(p:Props){
  const r=p.r,a=r.activity;
  const open=signal(false),query=signal("");
  const inset=()=>r.phone?keyboardFrame().height:0;
  const select=(name:string)=>{r.selectActivity(false,name);open.set(false);};
  const names=computed(()=>{
    const mode=r.mode();
    if(mode!=="favorite"&&mode!=="later")return [];
    const counts=new Map<string,number>();
    for(const card of r.cards())if(card[mode]&&!card.dismissed)counts.set(card.name,(counts.get(card.name)??0)+1);
    return [...counts].map(([name,count])=>({name,count}));
  });
  const matches=computed(()=>{
    const term=query().trim().toLowerCase();
    return names().filter(item=>item.name.toLowerCase().includes(term));
  });
  const tight=()=>windowSize().width<980||fontScale()>1.2;
  const showFilter=()=>{query.set("");open.set(true);};
  const filtering=()=>!!a.filter()||r.mode()==="favorite"&&(a.withNotes()||a.bySource()&&!r.shuffled());
  const filterSummary=()=>[a.filter().split("/").pop(),r.mode()==="favorite"&&a.withNotes()?t("有批注","With notes"):"",
    r.mode()==="favorite"&&a.bySource()&&!r.shuffled()?t("按资料","By source"):""].filter(Boolean).join(" · ");
  const filterLabel=()=>{
    const name=a.filter(),max=9;
    if(name)return (name.length>max?"…"+name.slice(-max):name)+" ▾";
    if(a.withNotes()&&r.mode()==="favorite")return t("有批注 ▾","With notes ▾");
    return t("筛选 ▾","Filter ▾");
  };
  const inCollection=()=>r.mode()==="favorite"||r.mode()==="later";
  const filterBody=()=><View testID="collection-panel" style={{width:r.phone?"100%":Math.min(364,windowSize().width-28),maxWidth:480,
        height:Math.min(540,Math.max(196,windowSize().height-inset()-safeArea().top-32),(r.phone?260:r.mode()==="favorite"?228:188)+Math.max(1,names().length)*54),
        backgroundColor:c().surface,padding:16,paddingBottom:r.phone?safeArea().bottom+8:16,borderRadius:16,gap:10}}>
        <View style={{...row,gap:6}}>
          <Text style={{color:c().ink,fontSize:17,fontWeight:"600",flex:1}}>{t("筛选","Filter")}</Text>
          {r.phone?<Button id="collection-close" label={t("完成","Done")} press={()=>open.set(false)}/>:
            <BarAction id="collection-close" icon="close" compact label={t("关闭","Close")} press={()=>open.set(false)}/>}
        </View>
        {r.mode()==="favorite"&&!inset()?<FavoriteOptions r={r}/>:null}
        <Input testID="collection-query" placeholder={t("搜索资料名称","Find source")} value={query()} onChange={e=>query.set(e.value)}
          style={{height:42,paddingHorizontal:10,backgroundColor:c().control,color:c().ink,borderRadius:8}}/>
        {!query().trim()?<View style={row}>{r.phone?<Button id="collection-all" label={t("全部来源","All sources")} selected={!a.filter()} press={()=>select("")}/>:
          <BarAction id="collection-all" icon="library" label={t("全部来源","All sources")} selected={!a.filter()} press={()=>select("")}/>}</View>:null}
        {!matches().length?<Text style={small()}>{t("没有匹配的资料","No sources found")}</Text>:null}
        <List each={matches()} keyExtractor={v=>v.name} estimatedItemSize={54} style={{flex:1}}>
          {(v,i)=><View role="button" testID={"collection-"+i()} accessibilityState={{selected:a.filter()===v().name}}
            onPress={()=>select(v().name)} hoverStyle={{backgroundColor:c().hover}} focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().control}}
            style={{...row,borderRadius:8,paddingHorizontal:10,height:54,gap:12,cursor:"pointer",backgroundColor:a.filter()===v().name?c().tint:c().surface}}>
            <Text style={{flex:1,fontSize:14,color:a.filter()===v().name?c().accent:c().ink,numberOfLines:2}}>{v().name}</Text>
            <Text style={small()}>{v().count}</Text>
          </View>}
        </List>
      </View>;
  return <View style={{flex:r.phone?undefined:1}}>{r.mode()==="history"?!r.phone?
    <View style={{...row,gap:tight()?8:16}}>
      {!tight()?<Text style={{fontSize:16,fontWeight:"600",color:c().ink,marginRight:8}}>{t("阅读历史","History")}</Text>:null}
      <BarTab id="history-read" label={t("打开过正文","Opened")} selected={!a.browsing()} press={()=>r.selectActivity(false)}/>
      <BarTab id="history-visits" label={t("最近浏览","Recent")} selected={a.browsing()} press={()=>r.selectActivity(true)}/>
      <View style={{flex:1}}/>
      {a.browsing()&&a.visits().length?<BarAction id="clear-visits" icon="trash" compact label={t("清空最近浏览","Clear recent visits")} press={a.clear}/>:null}
      <BarAction id="history-more" icon="contents" compact={tight()} label={t("查看记录","Browse history")} press={()=>r.openPaths("history")}/>
    </View>:<View style={{...row,paddingHorizontal:12,gap:5,minHeight:44}}>
    <BarTab stretch id="history-read" label={t("打开过正文","Opened")} selected={!a.browsing()} press={()=>r.selectActivity(false)}/>
    <BarTab stretch id="history-visits" label={t("最近浏览","Recent")} selected={a.browsing()} press={()=>r.selectActivity(true)}/>
    {a.browsing()&&a.visits().length?<IconButton id="clear-visits" icon="trash" label={t("清空最近浏览","Clear recent visits")} press={a.clear}/>:null}
    <IconButton id="history-more" icon="contents" label={t("查看记录","Browse history")} press={()=>r.openPaths("history")}/>
  </View>:inCollection()?<View style={{...row,paddingHorizontal:r.phone?12:0,gap:6,height:44}}>
    {r.mode()==="favorite"?<FavoriteFolders r={r}/>:null}
    {r.phone?r.mode()==="favorite"?<BarAction id="collection-filter" compact touch icon="filter" label={t("筛选","Filter")} selected={filtering()} press={showFilter}/>:<Button id="collection-filter" selected={filtering()} label={filterLabel()} press={showFilter}/>:<View style={{...row,flex:1,gap:6}}>
      {r.mode()==="later"?<Text style={{fontSize:16,fontWeight:"600",color:c().ink}}>{t("稍后再看","Read later")}</Text>:null}
      <Text style={{...small(),marginLeft:6,flex:1,numberOfLines:1}}>{filterSummary()}</Text>
      <BarMenu id="collection-filter" icon="filter" label={t("筛选","Filter")} selected={filtering()} open={open()} change={next=>next?showFilter():open.set(false)} content={filterBody}/>
      <View style={{width:1,height:16,backgroundColor:c().line}}/>
      <BarAction id="collection-search" icon="search" compact={tight()} label={r.mode()==="favorite"?t("搜索收藏","Search favorites"):t("搜索稍后再看","Search saved")}
        press={()=>r.collectionOptions("search")}/>
    </View>}
    {r.phone?<View style={{flex:1}}/>:null}
    {r.phone&&open()?<ReaderPopup phone={r.phone} label={t("筛选","Filter")} close={()=>open.set(false)}>
      {filterBody()}
    </ReaderPopup>:null}
    {r.phone&&r.current()?<Button id="remove-current" label={r.mode()==="later"?t("读完并移出","Done · remove"):t("移出","Remove")} press={()=>r.toggle(r.mode()==="favorite"?"favorite":"later")}/>:null}
  </View>:null}</View>;
}
function FavoriteOptions(p:Props){
  const r=p.r,a=r.activity;
  if(!r.phone)return <View style={{...row,gap:6}}>
    <BarAction id="collection-notes" icon="memo" label={t("有批注","With notes")} selected={a.withNotes()} press={()=>r.collectionOptions("notes")}/>
    <BarAction id="collection-sort" icon={a.bySource()&&!r.shuffled()?"clock":"folder"}
      label={a.bySource()&&!r.shuffled()?t("按收藏时间","By date"):t("按资料","By source")} press={()=>r.collectionOptions("source")}/>
  </View>;
  return <View style={{...row,gap:4}}>
    <Button id="collection-notes" label={t("有批注","With notes")} selected={a.withNotes()} press={()=>r.collectionOptions("notes")}/>
    <Button id="collection-sort" label={a.bySource()&&!r.shuffled()?t("按收藏时间","By date"):t("按资料","By source")} press={()=>r.collectionOptions("source")}/>
  </View>;
}
export function Feedback(p:Props){
  const r=p.r;
  return <View testID="flag-feedback" style={{pointerEvents:r.reversal()||r.paths.recent()||r.coverFeedback()?"auto":"none",...row,alignSelf:"center",gap:12,position:"absolute",bottom:r.phone?(r.reversal()?.key==="rating"?198:146):72,zIndex:40,
    paddingLeft:16,paddingRight:r.reversal()?6:16,minHeight:46,maxWidth:"90%",backgroundColor:c().ink,borderRadius:10}}>
    <Text style={{...small(),color:c().surface,flexShrink:1,numberOfLines:2}}>{r.notice()}</Text>
    {r.coverFeedback()?<Button id="try-answer" label={t("立即试试","Try it")} press={()=>{
      r.notice.set("");r.study.showDrawer();r.study.previewAnswer.set(!!r.prompts().count);
    }}/>:null}
    {r.paths.recent()?<Button id="read-changes" label={t("阅读更新","Read changes")} press={()=>{r.notice.set("");r.readSet(r.paths.current().list,false);}}/>:null}
    {r.reversal()?<View role="button" testID={r.reversal()?.key==="rating"?"undo-rating":"undo-flag"} onPress={r.undoFlag}
      style={{...row,cursor:"pointer",minHeight:44,paddingHorizontal:10}}>
      <Text style={{color:c().surface,fontSize:15,fontWeight:"700"}}>{r.reversal()?.key==="rating"?t("撤销评分","Undo grade"):t("撤销","Undo")}</Text>
    </View>:null}
  </View>;
}
