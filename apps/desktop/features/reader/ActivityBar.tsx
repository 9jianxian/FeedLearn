import {ReaderPopup} from "./ReaderPopup";
import {Input} from "nsh/base";
import {computed,keyboardFrame,List,safeArea,signal,Text,View,windowSize} from "nsh";
import type {createReader} from "../../reader";
import {Button,small,palette as c,row} from "../../Ui";
import {local as t} from "../i18n";
type Props={r:ReturnType<typeof createReader>};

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
  const filterLabel=()=>{
    const name=a.filter(),max=r.phone?9:22;
    if(name)return (name.length>max?"…"+name.slice(-max):name)+" ▾";
    if(r.phone&&a.withNotes()&&r.mode()==="favorite")return t("有批注 ▾","With notes ▾");
    return r.phone?t("筛选 ▾","Filter ▾"):t("全部来源 ▾","All sources ▾");
  };
  const inCollection=()=>r.mode()==="favorite"||r.mode()==="later";
  return <View>{r.mode()==="history"?<View style={{...row,paddingHorizontal:12,gap:5,minHeight:44}}>
    <Button id="history-read" label={t("打开过正文","Opened")} selected={!a.browsing()} press={()=>r.selectActivity(false)}/>
    <Button id="history-visits" label={t("最近浏览","Recently viewed")} selected={a.browsing()} press={()=>r.selectActivity(true)}/>
    <View style={{flex:1}}/>
    <Button id="history-more" label={r.phone?t("更多","More"):t("资料与日期","Documents & dates")} press={()=>r.openPaths("history")}/>
    {a.browsing()&&a.visits().length?<Button id="clear-visits" label={t("清空","Clear")} press={a.clear}/>:null}
  </View>:inCollection()?<View style={{...row,paddingHorizontal:12,gap:6,height:44}}>
    {!r.phone&&r.mode()==="favorite"?<Button id="collection-search" label={t("搜索","Search")} press={()=>r.collectionOptions("search")}/>:null}
    <Button id="collection-filter" selected={!!a.filter()||r.phone&&a.withNotes()&&r.mode()==="favorite"} label={filterLabel()} press={()=>{query.set("");open.set(true);}}/>
    {!r.phone&&r.mode()==="favorite"?<FavoriteOptions r={r}/>:null}
    <View style={{flex:1}}/>
    {open()?<ReaderPopup phone={r.phone} label={t("筛选","Filter")} close={()=>open.set(false)}>
      <View testID="collection-panel" style={{width:"100%",maxWidth:480,
        height:Math.min(540,Math.max(196,windowSize().height-inset()-safeArea().top-32),r.phone?260+Math.max(1,names().length)*54:540),
        backgroundColor:c().surface,padding:16,paddingBottom:r.phone?safeArea().bottom+8:16,borderRadius:16,gap:10}}>
        <View style={{...row,gap:6}}>
          <Text style={{color:c().ink,fontSize:17,fontWeight:"600",flex:1}}>{t("筛选","Filter")}</Text>
          <Button id="collection-close" label={t("完成","Done")} press={()=>open.set(false)}/>
        </View>
        {r.phone&&r.mode()==="favorite"&&!inset()?<FavoriteOptions r={r}/>:null}
        <Input testID="collection-query" placeholder={t("搜索资料名称","Find source")} value={query()} onChange={e=>query.set(e.value)}
          style={{height:42,paddingHorizontal:10,backgroundColor:c().control,color:c().ink,borderRadius:8}}/>
        {!query().trim()?<View style={row}><Button id="collection-all" label={t("全部来源","All sources")} selected={!a.filter()} press={()=>select("")}/></View>:null}
        {!matches().length?<Text style={small()}>{t("没有匹配的资料","No sources found")}</Text>:null}
        <List each={matches()} keyExtractor={v=>v.name} estimatedItemSize={54} style={{flex:1}}>
          {(v,i)=><View role="button" testID={"collection-"+i()} accessibilityState={{selected:a.filter()===v().name}}
            onPress={()=>select(v().name)} hoverStyle={{backgroundColor:c().hover}}
            style={{...row,paddingHorizontal:8,height:54,gap:12,cursor:"pointer",backgroundColor:a.filter()===v().name?c().tint:c().surface}}>
            <Text style={{flex:1,fontSize:14,color:a.filter()===v().name?c().accent:c().ink,numberOfLines:2}}>{v().name}</Text>
            <Text style={small()}>{v().count}</Text>
          </View>}
        </List>
      </View>
    </ReaderPopup>:null}
    {r.current()?<Button id="remove-current" label={r.mode()==="later"?t("读完并移出","Done · remove"):t("移出","Remove")} press={()=>r.toggle(r.mode()==="favorite"?"favorite":"later")}/>:null}
  </View>:null}</View>;
}
function FavoriteOptions(p:Props){
  const r=p.r,a=r.activity;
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
