import {searchScopes,searchSummary} from "./search";
import {HitSource,Match} from "./Matches";
import { tr,local as t } from "../i18n";
import { computed,signal,Text, View, List,Scroll,windowSize } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { clickable, Button, IconButton,focusRing,HintView,inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";


export function Results(p:{r:ReturnType<typeof createReader>}){
  const r=p.r;
  return <List style={{flex:1}} contentOffset={r.searchScroll.start()} onScroll={r.searchScroll.scroll} each={r.results()} estimatedItemSize={108}>
    {item=><View role="button" testID={"preview-"+item().id} onPress={()=>r.openHit(item())}
      style={{height:108,gap:6,marginHorizontal:6,borderRadius:9,paddingHorizontal:12,justifyContent:"center",...clickable,
        backgroundColor:r.current()?.id===item().id?palette().tint:palette().surface}} hoverStyle={{backgroundColor:palette().control}}>
      <Match text={item().title} term={r.query().trim()} multi={r.allWords()} titleSize={15}/>
      <Match text={item().summary} term={r.query().trim()} multi={r.allWords()}/>
      <HitSource item={item()} r={r}/>
    </View>}
  </List>;
}

type Reader=ReturnType<typeof createReader>;

function SearchHistory(p:{r:Reader}){
  const r=p.r,over=signal(-1);
  return <View testID="search-history" style={{paddingHorizontal:10,paddingTop:6,paddingBottom:12,gap:10}}>
    <View style={row}>
      <Text style={{flex:1,fontSize:14,fontWeight:"600",color:palette().ink}}>{t("搜索历史","Recent searches")}</Text>
      <View testID="forget-search" role="button" accessibilityLabel={t("清空搜索历史","Clear search history")}
        focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}}
        style={{...box,userSelect:"none",paddingHorizontal:8,height:28,borderRadius:6}} onPress={()=>{over.set(-1);r.historySearch("");}}>
        <Text style={small()}>{t("清空","Clear")}</Text>
      </View>
    </View>
    <View style={{...row,flexWrap:"wrap",gap:10}}>
      {r.recentQueries().map((q,i)=><View onMouseEnter={()=>over.set(i)} onMouseLeave={()=>over.set(-1)}
        onFocusIn={()=>over.set(i)} onFocusOut={()=>over.set(-1)}
        style={{...row,borderRadius:7,backgroundColor:over()===i?palette().tint:palette().raised}}>
        <HintView role="button" testID={"recent-"+i} accessibilityLabel={q} hint={q.length>14?(q):undefined}
          style={{...box,userSelect:"none",height:32,paddingHorizontal:12,borderRadius:7,maxWidth:230}} focusVisibleStyle={focusRing()}
          onPress={()=>{over.set(-1);r.setQuery(q);}}>
          <Text style={{fontSize:13,color:over()===i?palette().accent:palette().body,numberOfLines:1}}>{q}</Text>
        </HintView>
        <View role="button" testID={"forget-recent-"+i} accessibilityLabel={t("删除搜索记录","Remove search")+" "+q}
          style={{...box,userSelect:"none",position:"absolute",right:-5,top:-6,width:18,height:18,borderRadius:9,opacity:over()===i?1:0,pointerEvents:over()===i?"auto":"none",
            backgroundColor:palette().control,borderWidth:1,borderColor:palette().surface}}
          focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().border}}
          onPress={()=>{over.set(-1);r.forgetQuery(q);}}>
          <Icon name="close" size={12} color={palette().body}/>
        </View>
      </View>)}
    </View>
  </View>;
}

export function SearchPanel(p:{r:Reader;compact:()=>boolean;dismiss:()=>void}){
  const {r,compact}=p,advanced=signal(false);
  const showResults=()=>!!(r.query().trim()||r.scope());
  const active=()=>!!r.scope()||r.allWords()||r.grouped();
  const sources=computed(()=>searchScopes(r));
  const choice=(id:string,label:string,selected:()=>boolean,press:()=>void)=>
    <View role="button" testID={id} accessibilityLabel={label} accessibilityState={{selected:selected()}} onPress={press}
      focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}}
      style={{...box,userSelect:"none",height:31,paddingHorizontal:10,borderRadius:7,backgroundColor:selected()?palette().tint:"transparent"}}>
      <Text style={{fontSize:13,fontWeight:selected()?"600":"400",color:selected()?palette().accent:palette().body}}>{label}</Text>
    </View>;
  const summary=()=>searchSummary(r,sources());
  const filterLabel=t("高级搜索","Advanced search");
  const optionsHeight=signal(0);
  let previousHeight=44;
  const resultHeight=()=>{
    const room=windowSize().height*.8-78-(advanced()?optionsHeight()+8:active()?39:0);
    const count=r.results().length;
    // Preserve the list height between keystrokes while the next search runs.
    if(!r.searching())previousHeight=count?36+count*(compact()?94:110):184;
    return Math.min(previousHeight,510,Math.max(126,room));
  };
  return <View testID="card-search" style={{padding:12,gap:8}}>
    <View style={{...row,gap:6}}>
      <View style={{...row,flex:1,borderRadius:10,backgroundColor:palette().raised,paddingLeft:13,paddingRight:5,gap:9}}
        focusWithinStyle={{outlineColor:palette().strongBorder,outlineWidth:1}}>
        <Icon name="search" size={18} color={palette().muted}/>
        <Input testID="query" autoFocus={!r.returnedSearch()} accessibilityLabel={tr("搜索卡片")} placeholder={tr("搜索卡片")}
          value={r.query()} onChange={e=>r.setQuery(e.value)}
          onSubmit={()=>{if(r.query().trim()&&!r.searching()&&r.results()[0])r.openHit(r.results()[0]);}}
          style={{flex:1,height:46,fontSize:16,color:palette().ink,placeholderColor:palette().muted,backgroundColor:"transparent"}}/>
        {r.query()?<View testID="clear-query" role="button" accessibilityLabel={t("清除关键词","Clear query")}
          focusVisibleStyle={focusRing()} style={{...box,userSelect:"none",width:26,height:32,borderRadius:6}} onPress={()=>r.setQuery("")}>
          <View style={{...box,width:16,height:16,borderRadius:8,backgroundColor:palette().muted}}>
            <Icon name="close" size={11} color={palette().surface}/>
          </View>
        </View>:null}
        <View style={{width:1,height:18,backgroundColor:palette().border}}/>
        <HintView testID="search-more" role="button" accessibilityLabel={filterLabel} hint={filterLabel}
          accessibilityState={{expanded:advanced()}} onPress={()=>advanced.set(!advanced())}
          style={{...box,userSelect:"none",width:36,height:36,borderRadius:8,backgroundColor:advanced()||active()?palette().tint:"transparent"}}
          focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}}>
          <Icon name="settings" size={19} color={advanced()||active()?palette().accent:palette().body}/>
        </HintView>
      </View>
      <IconButton id="close" icon="close" label={tr("关闭")} press={p.dismiss}/>
    </View>
    {advanced()?<Scroll testID="search-options" onLayout={e=>optionsHeight.set(e.bounds.size.height)} style={{maxHeight:Math.min(250,windowSize().height*.38),flexGrow:0}}>
      <View style={{paddingVertical:4,gap:8,borderBottomWidth:1,borderColor:palette().line}}>
        <View style={{flexDirection:"row",gap:8}}>
          <Text style={{...small(),width:compact()?64:78,paddingLeft:8,lineHeight:31}}>{t("范围","Scope")}</Text>
          <View style={{...row,flex:1,gap:3,flexWrap:"wrap"}}>
            {sources().map(([key,label])=>choice("scope-search-"+key.split(":")[0],label,()=>r.scope()===key,()=>r.filterSource(key)))}
          </View>
        </View>
        <View style={{flexDirection:"row",gap:8}}>
          <Text style={{...small(),width:compact()?64:78,paddingLeft:8,lineHeight:31}}>{t("匹配","Match")}</Text>
          <View style={{...row,flex:1,flexWrap:"wrap",gap:3}}>
            {choice("search-phrase",t("精确短语","Phrase"),()=>!r.allWords(),()=>{if(r.allWords())r.toggleWords();})}
            {choice("search-words",t("包含所有词","All words"),r.allWords,()=>{if(!r.allWords())r.toggleWords();})}
            {choice("group-results",t("按资料分组","Group by source"),r.grouped,r.toggleGroup)}
            {active()?choice("reset-options",t("重置","Reset"),()=>false,()=>r.resetSearchOptions()):null}
          </View>
        </View>
        {r.allWords()?<Text style={{...small(),marginLeft:88}}>{t("用空格分隔，最多 12 个词","Separate up to 12 words with spaces")}</Text>:null}
      </View>
    </Scroll>:active()?<View style={{...row,paddingHorizontal:8}}>
      <Text style={{...small(),flex:1,color:palette().accent,numberOfLines:1}}>{summary()}</Text>
      {choice("reset-options",t("重置","Reset"),()=>false,()=>r.resetSearchOptions())}
    </View>:null}
    {!showResults()&&r.recentQueries().length?<SearchHistory r={r}/>:null}
    {showResults()?<View style={{height:resultHeight(),gap:2}}>
      {r.searching()||r.results().length?<View style={{ ...row, gap: 12, height: 34,paddingHorizontal:8 }}>
        <Text style={{ ...small(), flex: 1,fontVariant:"tabular-nums" }}>
          {r.searching() ? r.waiting()?tr("正在搜索…"):"" : (r.page()?.total ?? 0) + tr(" 张匹配的卡片")}
        </Text>
        {(r.page()?.pages ?? 0) > 1 ? (
          <View style={{ ...row, gap: 12 }}>
            <View role="button" testID="search-prev" onPress={() => {if(r.page()?.page)r.turnPage(-1);}}
              style={{ ...box,userSelect:"none", backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: r.page()?.page ? palette().accent : palette().muted }}>{tr("上一页")}</Text>
            </View>
            <Text style={small()}>{((r.page()?.page ?? 0) + 1) + " / " + r.page()?.pages}</Text>
            <View role="button" testID="search-next" onPress={() => {if((r.page()?.page??0)+1<(r.page()?.pages??0))r.turnPage(1);}}
              style={{ ...box,userSelect:"none", backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: (r.page()?.page ?? 0) + 1 < (r.page()?.pages ?? 0) ? palette().accent : palette().muted }}>{tr("下一页")}</Text>
            </View>
          </View>
        ) : null}
      </View>:null}
      {r.searching() ? <View style={{ flex: 1 }} /> : !r.results().length ? (
        <View style={{ ...box, flex: 1, gap: 8, cursor: "default" }}>
          <Text style={{color:palette().ink,fontSize:15,fontWeight:"500"}}>{0+tr(" 张匹配的卡片")}</Text>
          {r.emptySearchHint()?<Text style={small()}>{r.emptySearchHint()}</Text>:null}
          <View style={row}>
            {r.scope()&&r.query().trim()?<Button id="search-widen" primary label={t("在全部资料中搜索","Search all sources")} press={()=>r.filterSource("")}/>:null}
            {r.archiveCount() ? <Button id="search-archives" label={tr("查看归档")} press={() => {
              const q = r.query();
              r.close();
              r.openArchives("",q);
            }} /> : null}
          </View>
        </View>
      ) : (
        <List contentOffset={r.searchScroll.start()} onScroll={r.searchScroll.scroll} style={{ flex: 1 }} each={r.results()} estimatedItemSize={compact() ? 94 : 110}>
          {(item) => (
            <HintView role="button" testID={"hit-" + item().id} hint={item().title+"  ·  "+item().name} focusVisibleStyle={focusRing()}
              style={{ height: compact() ? 94 : 110, gap: compact() ? 4 : 6, ...clickable,
                paddingHorizontal: 12, justifyContent: "center",borderRadius:9,backgroundColor:r.recentlyOpened()===item().id?palette().tint:"transparent" }}
              hoverStyle={{ backgroundColor: palette().control }}
              onPress={() => r.openHit(item())}
            >
              <Match text={item().title} term={r.query().trim()} multi={r.allWords()} titleSize={compact()?14:16}/>
              <Match text={item().summary} term={r.query().trim()} multi={r.allWords()}/>
              <HitSource item={item()} r={r}/>
            </HintView>
          )}
        </List>
      )}
    </View>:null}
  </View>;
}
