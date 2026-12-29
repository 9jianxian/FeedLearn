import {Cards} from "./Cards";
import {field} from "../notes/ShelfControls";
import {Labels} from "./Labels";
import { Dashboard } from "./Dashboard";
import { cleanup,keymap,List,Scroll,Text,View,signal } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { clickable, Button,hint,row,palette } from "../../Ui";
import {MarkFilters,markStyle} from "./MarkStyle";
import {displayMemo,markdown,markKind} from "./Practice";
import { local as t,tr } from "../i18n";
import type { Study } from "./study";
import type { createReader } from "../../reader";
import {FormulaQuote} from "../reader/Formula";
import type {FormulaSpan} from "../reader/formulas";

export function Editor(p:{s:Study;formula?:FormulaSpan;dismissOnFinish?:boolean;phone?:boolean;floating?:boolean;compact?:boolean}){
  const s=p.s,mark=s.editing()!,draft=()=>s.draftText(mark);
  const discard=signal(false);
  const disabled=()=>!draft().trim()||draft().length>4096;
  const save=()=>{if(s.editing()===mark&&!disabled()){s.saveMark(draft());if(p.dismissOnFinish&&!s.error())s.hideDrawer();}};
  const abandon=()=>discard()?s.discardDraft(mark):discard.set(true);
  const drop=()=> <Button id="memo-discard" quiet={p.floating&&!discard()} danger={discard()} label={discard()?t("确认放弃","Discard?"):t("放弃","Discard")} press={abandon}/>;
  if(!p.phone)cleanup(keymap.bind("ctrl+enter",save,{when:"always",overFocused:true}));
  const count=()=>draft().length>=3800;
  return <View style={{flex:1,gap:p.compact?6:p.phone?8:12}}>
    {!p.floating?<Text style={{...hint(),numberOfLines:1}}>{s.byId().get(mark.card)?.title??""}</Text>:null}
    {mark.quote?<Scroll style={{maxHeight:p.compact?24:p.phone?56:p.floating?88:112}}>
      {p.formula?<View style={{borderLeftWidth:3,borderColor:palette().note,paddingLeft:10}}><FormulaQuote span={p.formula}/></View>:
        <Text style={{color:palette().body,borderLeftWidth:3,borderColor:palette().note,paddingLeft:12,lineHeight:22,userSelect:"text"}}>{mark.quote}</Text>}
    </Scroll>:null}
    <Input testID="memo-input" autoFocus multiline placeholder={t("写下你的想法…","Write a note…")} value={draft()}
      onChange={e=>{discard.set(false);s.writeDraft(mark,e.value);}} style={{flex:1,padding:p.compact?8:12,fontSize:p.phone?16:15,borderRadius:8,
        backgroundColor:p.floating?palette().surface:palette().side,color:palette().ink,placeholderColor:palette().muted}}/>
    {!p.floating||count()?<View style={row}>
      <Text style={{...hint(),flex:1,numberOfLines:1}}>{!p.floating&&s.hasDraft(mark)?t("草稿已暂存","Draft saved"):""}</Text>
      {count()?<Text style={{...hint(),color:draft().length>4096?palette().danger:palette().muted,fontVariant:"tabular-nums"}}>{draft().length+" / 4096"}</Text>:
        !p.phone?<Text style={hint()}>Ctrl + Enter</Text>:null}
    </View>:null}
    <View style={{...row,gap:6,flexWrap:p.phone?"nowrap":"wrap"}}>
      {p.floating&&!p.phone?<View style={{flex:1,alignItems:"flex-start"}}>
        {s.hasDraft(mark)?drop():<Text style={{...hint(),fontSize:12,numberOfLines:1}}>Ctrl + Enter</Text>}
      </View>:null}
      <View style={{width:p.phone?76:undefined}}>
        <Button id="memo-back" quiet={p.floating} label={s.hasDraft(mark)?t("稍后继续","Later"):tr("取消")} press={()=>p.dismissOnFinish?s.hideDrawer():s.editing.set(null)}/>
      </View>
      <View testID="memo-save" role="button" accessibilityLabel={tr("保存")} disabled={disabled()} accessibilityState={{disabled:disabled()}}
        onPress={save} pressedStyle={{opacity:0.8}}
        style={{flex:p.floating&&!p.phone?undefined:1,minWidth:p.floating&&!p.phone?84:64,alignItems:"center",justifyContent:"center",height:p.phone?48:38,userSelect:"none",cursor:disabled()?"default":"pointer",borderRadius:8,backgroundColor:disabled()?palette().control:palette().fill}}>
        <Text style={{fontSize:p.phone?16:15,fontWeight:"600",color:disabled()?palette().muted:"#ffffff"}}>{tr("保存")}</Text>
      </View>
      {p.phone||!p.floating?<View style={{width:p.phone?76:undefined}}>
        {s.hasDraft(mark)?drop():null}
      </View>:null}
    </View>
  </View>;
}
export function Drafts(p:{s:Study;card?:number}){
  const s=p.s;
  return <View style={{gap:4}}>
    {s.newDrafts().filter(d=>!p.card||p.card===d.mark.card).map((d,i)=>
      <View role="button" testID={"draft-"+i} onPress={()=>s.editing.set(d.mark)}
        style={{...row,padding:9,backgroundColor:palette().tint,borderRadius:6,...clickable}}>
        <Text style={{...hint(),color:palette().accent}}>{tr("继续草稿")}</Text>
        <Text style={{...hint(),flex:1,numberOfLines:1}}>{d.text}</Text>
      </View>)}
  </View>;
}
function Marks(p:{s:Study;r:ReturnType<typeof createReader>}){
  const s=p.s,actions=signal(0);
  return <View style={{flex:1,gap:10}}>
    <View style={row}>
      <Input testID="memo-find" placeholder={tr("搜索摘录、批注或来源")} value={s.query()} onChange={e=>{s.scroll.marks.reset();s.query.set(e.value);}} style={{...field(),flex:1}}/>
    </View>
    <MarkFilters prefix="memo" value={s.excerptKind()} change={kind=>{s.scroll.marks.reset();actions.set(0);s.excerptKind.set(kind);}}/>
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      <Button id="browse-excerpts" label={t("翻阅","Read")} disabled={!s.results().length} press={()=>p.r.browseMarks()}/>
      {s.excerptSource()?<Button id="clear-mark-source" label={t("全部来源","All sources")} press={()=>s.resetQuery(s.query(),s.excerptKind(),"")}/>:null}
      <Button id="marks-export" label={t("导出 MD","Export MD")} disabled={!s.results().length||p.r.transfer.busy()} press={()=>p.r.transfer.dav.exportMarks(markdown(s.results(),s.byId()))}/>
    </View>
    <View style={{flex:1,gap:8}}>
    {s.newDrafts().length?<Scroll style={{maxHeight:98}}><Drafts s={s}/></Scroll>:null}
    {!s.results().length?<Text style={hint()}>{s.query()||s.excerptKind()!=="all"||s.excerptSource()?t("没有匹配的摘录","No matching excerpts"):tr("在全文中选中文字即可高亮或批注。")}</Text>:null}
    <List contentOffset={s.scroll.marks.start()} onScroll={s.scroll.marks.scroll} each={s.results()} estimatedItemSize={102} style={{flex:1}}>
      {m=><View style={{...row,height:102,borderBottomWidth:1,borderColor:palette().line}}>
        <View role="button" testID={"memo-jump-"+m().id} hoverStyle={{backgroundColor:palette().hover}} style={{flex:1,...clickable,gap:5,borderRadius:8,paddingHorizontal:8,paddingVertical:6}} onPress={()=>s.locate(m().card,m())}>
          <View style={{...row,gap:7}}>
            <Icon name={markStyle(markKind(m())).icon} size={15} color={markStyle(markKind(m())).ink}/>
            <Text style={{...hint(),flex:1,numberOfLines:1}}>{s.byId().get(m().card)?.title+" · "+s.byId().get(m().card)?.name}</Text>
          </View>
          {m().quote&&m().memo?<Text style={{color:palette().muted,fontSize:14,numberOfLines:1}}>{m().quote}</Text>:null}
          <Text style={{color:palette().ink,fontSize:15,fontWeight:"500",numberOfLines:2}}>{displayMemo(m().memo)||m().quote}</Text>
        </View>
        {s.hasDraft(m())&&actions()!==m().id?<Button id={"memo-edit-"+m().id} label={tr("继续草稿")} press={()=>s.editing.set(m())}/>:null}
        {actions()===m().id?<View style={{...row,gap:8}}>
        <Button id={"memo-edit-"+m().id} label={s.hasDraft(m())?tr("继续草稿"):m().memo?tr("编辑"):tr("添加批注")} press={()=>s.edit(m())}/>
        <Button id={"memo-delete-"+m().id} label={s.remove()==="m"+m().id?tr("确认删除"):tr("删除")} danger={s.remove()==="m"+m().id}
          press={()=>s.erase("m"+m().id,{op:"remove",id:m().id,card:m().card})}/>
        </View>:null}
        <View role="button" testID={"memo-actions-"+m().id} accessibilityLabel={t("摘录操作","Excerpt actions")}
          accessibilityState={{expanded:actions()===m().id}} hoverStyle={{backgroundColor:palette().hover}}
          onPress={()=>{s.remove.set("");actions.set(actions()===m().id?0:m().id);}}
          style={{width:44,height:44,borderRadius:8,...clickable,justifyContent:"center",alignItems:"center"}}>
          <Icon name={actions()===m().id?"close":"more"} size={20} color={palette().body}/>
        </View>
      </View>}
    </List>
    </View>
  </View>;
}

export function StudyPanel(p:{r:ReturnType<typeof createReader>}){
  const s=p.r.study;
  return <View style={{flex:1,gap:12}}>
      {s.error()&&!s.labelPanel()?<Text style={{...hint(),color:palette().danger}}>{s.error()}</Text>:null}
      {s.tab()==="labels"?<Labels s={s} phone={p.r.phone}/>:s.tab()==="marks"?(s.editing()?<Editor s={s} phone={p.r.phone}/>:<Marks s={s} r={p.r}/>):s.tab()==="cards"?<Cards r={p.r}/>:<Dashboard r={p.r}/>}
    </View>;
}
