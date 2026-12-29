import {HitSource,Match} from "../desktop/features/search/Matches";
import {searchScopes,searchSummary} from "../desktop/features/search/search";
import {computed,List,Scroll,Text,View} from "nsh";
import {Input} from "nsh/base";
import {palette as c,small} from "../desktop/Ui";
import {tr} from "../desktop/features/i18n";
import {Icon} from "../shared/Art";
import {Action,center,row,Tray} from "./MobileUi";
import {t,type Props} from "./reader";

function Recent(props:Props){
  const r=props.p.r;
  return <Scroll style={{flex:1}}>
    {r.recentQueries().length?<View testID="search-history" style={{gap:4}}>
      <View style={row}>
        <Text style={{fontSize:15,fontWeight:"600",color:c().ink,flex:1}}>{t("搜索历史","Recent searches")}</Text>
        <Action id="forget-search" label={t("清空","Clear")} press={()=>r.historySearch("")}/>
      </View>
      <View style={{...row,flexWrap:"wrap",gap:8}}>
        {r.recentQueries().map((q,i)=><View style={{...row,borderRadius:10,maxWidth:"100%",backgroundColor:c().raised}}>
          <View testID={"recent-"+i} role="button" accessibilityLabel={q} onPress={()=>r.setQuery(q)}
            pressedStyle={{backgroundColor:c().tint}} style={{maxWidth:"80%",flexShrink:1,minHeight:44,minWidth:44,borderRadius:9,justifyContent:"center",paddingLeft:14}}>
            <Text style={{fontSize:14,color:c().body,numberOfLines:1}}>{q}</Text>
          </View>
          <View testID={"forget-recent-"+i} role="button" accessibilityLabel={t("删除搜索记录","Remove search")+" "+q}
            onPress={()=>r.forgetQuery(q)} pressedStyle={{opacity:0.5}} style={{...center,width:44,height:44}}>
            <Icon name="close" size={14} color={c().muted}/>
          </View>
        </View>)}
      </View>
    </View>:null}
  </Scroll>;
}

export function Search(props:Props){
  const p=props.p,r=p.r;
  let field:{blur():void}|undefined;
  const scopes=computed(()=>searchScopes(r));
  const summary=computed(()=>searchSummary(r,scopes()));
  const showResults=()=>!!(r.query().trim()||r.scope());
  const page=()=>r.page()?.page??0,pages=()=>r.page()?.pages??0;
  const advanced=t("高级搜索","Advanced search");
  const more=()=>{field?.blur();p.sheet.set("search");};
  const choice=(id:string,label:string,selected:()=>boolean,press:()=>void)=>
    <View testID={id} role="button" accessibilityLabel={label} accessibilityState={{selected:selected()}}
      onPress={press} pressedStyle={{opacity:0.6}} style={{...center,minHeight:44,minWidth:56,paddingHorizontal:14,
        borderRadius:10,backgroundColor:selected()?c().tint:c().raised}}>
      <Text style={{fontSize:14,color:selected()?c().accent:c().body,fontWeight:selected()?"600":"400"}}>{label}</Text>
    </View>;
  return <View style={{flex:1,gap:8}}>
    <View focusWithinStyle={{borderColor:c().accent}} style={{...row,borderWidth:1,borderColor:c().line,backgroundColor:c().raised,borderRadius:12,paddingLeft:14,paddingRight:3}}>
      <Icon name="search" size={18} color={c().muted}/>
      <Input testID="query" ref={v=>{field=v;}} autoFocus={!r.returnedSearch()} value={r.query()} onChange={e=>r.setQuery(e.value)}
        placeholder={t("输入关键词","Enter keywords")} accessibilityLabel={tr("搜索卡片")} onSubmit={()=>field?.blur()}
        style={{height:50,flex:1,paddingHorizontal:10,fontSize:16,color:c().ink,placeholderColor:c().muted,backgroundColor:"transparent"}}/>
      {r.query()?<Action id="search-clear" icon="close" label={t("清除关键词","Clear query")} press={()=>r.setQuery("")}/>:null}
      <View style={{width:1,height:18,backgroundColor:c().border}}/>
      <Action id="search-range" icon="settings" label={advanced} active={!!summary()} press={more}/>
    </View>
    {summary()?<View style={row}>
      <View role="button" onPress={more} style={{justifyContent:"center",flex:1,minHeight:44}}>
        <Text style={{...small(),color:c().accent,numberOfLines:2}}>{summary()}</Text>
      </View>
      <Action id="reset-options" label={t("重置","Reset")} press={()=>r.resetSearchOptions()}/>
    </View>:null}
    <Tray p={p} kind="search" title={advanced}>
      <View style={{gap:10,paddingHorizontal:8,paddingBottom:8}}>
        <Text style={small()}>{t("匹配方式","Match")}</Text>
        <View style={{...row,flexWrap:"wrap",gap:8}}>
          {choice("search-phrase",t("精确短语","Phrase"),()=>!r.allWords(),()=>{if(r.allWords())r.toggleWords();})}
          {choice("search-words",t("包含所有词","All words"),r.allWords,()=>{if(!r.allWords())r.toggleWords();})}
          {choice("group-results",t("按资料分组","Group by source"),r.grouped,r.toggleGroup)}
        </View>
        {r.allWords()?<Text style={small()}>{t("用空格分隔，最多 12 个词","Separate up to 12 words with spaces")}</Text>:null}
        <Text style={{...small(),marginTop:8}}>{t("搜索范围","Search in")}</Text>
        <View style={{...row,flexWrap:"wrap",gap:8}}>
          {scopes().map(([key,label])=>choice("scope-search-"+key.split(":")[0],label,()=>r.scope()===key,()=>{p.closeSheet();r.filterSource(key);}))}
        </View>
        <View style={{...row,gap:12,marginTop:8}}>
          <Action id="search-reset" label={t("重置","Reset")} press={()=>r.resetSearchOptions()}/>
          <Action id="search-done" expand primary label={t("完成","Done")} press={p.closeSheet}/>
        </View>
      </View>
    </Tray>
    {showResults()&&(r.searching()||r.results().length)?<Text style={{...small(),fontVariant:"tabular-nums",marginTop:4}}>{r.searching()?r.waiting()?tr("正在搜索…"):"":(r.page()?.total??0)+tr(" 张匹配的卡片")}</Text>:null}
    {!showResults()?<Recent p={p}/>:!r.searching()&&!r.results().length?<View style={{flex:1,...center,gap:12}}>
      <Text style={{color:c().ink,fontSize:16,fontWeight:"500"}}>{0+tr(" 张匹配的卡片")}</Text>
      {r.emptySearchHint()?<Text style={small()}>{r.emptySearchHint()}</Text>:null}
      {r.scope()&&r.query().trim()?<Action id="search-widen" primary label={t("在全部资料中搜索","Search all sources")} press={()=>r.filterSource("")}/>:null}
      {r.archiveCount()?<Action id="search-archives" label={tr("查看归档")} press={()=>{
        const q=r.query();r.close();r.openArchives("",q);
      }}/>:null}
    </View>:<List contentOffset={r.searchScroll.start()} onScroll={r.searchScroll.scroll} style={{flex:1}} each={r.searching()?[]:r.results()} estimatedItemSize={110}>
      {item=><View testID={"hit-"+item().id} role="button" onPress={()=>r.openHit(item())}
        pressedStyle={{backgroundColor:c().hover}}
        style={{minHeight:110,paddingVertical:12,borderRadius:9,paddingHorizontal:6,backgroundColor:r.recentlyOpened()===item().id?c().tint:"transparent",gap:6,justifyContent:"center",borderBottomWidth:1,borderColor:c().line}}>
        <Match text={item().title} term={r.query().trim()} multi={r.allWords()} titleSize={16}/>
        <Match text={item().summary} term={r.query().trim()} multi={r.allWords()}/>
        <HitSource item={item()} r={r}/>
      </View>}
    </List>}
    {pages()>1?<View style={{...row,justifyContent:"space-between"}}>
      <Action id="search-prev" icon="back" label={tr("上一页")} disabled={!page()} press={()=>r.turnPage(-1)}/>
      <Text style={small()}>{page()+1+" / "+pages()}</Text>
      <Action id="search-next" icon="arrow" label={tr("下一页")} disabled={page()+1>=pages()} press={()=>r.turnPage(1)}/>
    </View>:null}
  </View>;
}
