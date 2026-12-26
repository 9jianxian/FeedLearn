import {computed,Scroll,Text,View} from "nsh";
import type {createReader} from "../../reader";
import {Button,small,palette as c,row} from "../../Ui";
import {local as t} from "../i18n";
type Props={r:ReturnType<typeof createReader>};

export function ActivityBar(p:Props){
  const r=p.r,a=r.activity;
  const names=computed(()=>{
    const mode=r.mode();
    if(mode!=="favorite"&&mode!=="later")return [];
    return [...new Set(r.cards().filter(card=>card[mode]).map(card=>card.name))];
  });
  const inCollection=()=>r.mode()==="favorite"||r.mode()==="later";
  return <View>{r.mode()==="history"?<View style={{...row,paddingHorizontal:12,gap:5,minHeight:44}}>
    <Button id="history-read" label={t("打开过正文","Opened")} selected={!a.browsing()} press={()=>r.selectActivity(false)}/>
    <Button id="history-visits" label={t("最近浏览","Recently viewed")} selected={a.browsing()} press={()=>r.selectActivity(true)}/>
    <View style={{flex:1}}/>
    <Button id="history-more" label={r.phone?t("更多","More"):t("资料与日期","Documents & dates")} press={()=>r.openPaths("history")}/>
    {a.browsing()&&a.visits().length?<Button id="clear-visits" label={t("清空","Clear")} press={a.clear}/>:null}
  </View>:inCollection()?<View style={{...row,paddingHorizontal:12,gap:6,height:44}}>
    <Scroll horizontal style={{flex:1}}>
      <View style={{...row,gap:5}}>
        {r.mode()==="favorite"?<View style={{...row,gap:4}}>
          <Button id="collection-search" label={t("搜索","Search")} press={()=>r.collectionOptions("search")}/>
          <Button id="collection-notes" label={t("有批注","With notes")} selected={a.withNotes()} press={()=>r.collectionOptions("notes")}/>
          <Button id="collection-sort" label={a.bySource()&&!r.shuffled()?t("按收藏时间","By date"):t("按资料","By source")} press={()=>r.collectionOptions("source")}/>
        </View>:null}
        <Button id="collection-all" label={t("全部来源","All sources")} selected={!a.filter()} press={()=>r.selectActivity(false)}/>
        {names().map((name,i)=><Button id={"collection-"+i} label={name.length>18?"…"+name.slice(-17):name}
          selected={a.filter()===name} press={()=>r.selectActivity(false,name)}/>)}
      </View>
    </Scroll>
    {r.current()?<Button id="remove-current" label={r.mode()==="later"?t("读完并移出","Done · remove"):t("移出","Remove")} press={()=>r.toggle(r.mode()==="favorite"?"favorite":"later")}/>:null}
  </View>:null}</View>;
}
export function Feedback(p:Props){
  const r=p.r;
  return <View testID="flag-feedback" style={{pointerEvents:r.reversal()||r.paths.recent()||r.coverFeedback()?"auto":"none",...row,alignSelf:"center",gap:12,position:"absolute",bottom:r.phone?146:72,zIndex:40,
    paddingLeft:16,paddingRight:r.reversal()?6:16,minHeight:46,maxWidth:"90%",backgroundColor:c().ink,borderRadius:10}}>
    <Text style={{...small(),color:c().surface,flexShrink:1,numberOfLines:2}}>{r.notice()}</Text>
    {r.coverFeedback()?<Button id="try-answer" label={t("立即试试","Try it")} press={()=>{
      r.notice.set("");r.study.showDrawer();r.study.previewAnswer.set(!!r.prompts().count);
    }}/>:null}
    {r.paths.recent()?<Button id="read-changes" label={t("阅读更新","Read changes")} press={()=>{r.notice.set("");r.readSet(r.paths.current().list,false);}}/>:null}
    {r.reversal()?<View role="button" testID="undo-flag" onPress={r.undoFlag}
      style={{...row,cursor:"pointer",minHeight:44,paddingHorizontal:10}}>
      <Text style={{color:c().surface,fontSize:15,fontWeight:"700"}}>{t("撤销","Undo")}</Text>
    </View>:null}
  </View>;
}
