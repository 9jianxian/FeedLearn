import { colors,Tones } from "./Tags";
import { Dashboard } from "./Dashboard";
import { cleanup,keymap,List,Scroll,Text,View,signal } from "nsh";
import { Input } from "nsh/base";
import { Menu } from "nsh/desktop";
import { Icon } from "../../Art";
import { Button,handset,SelectBox,hint,row,palette } from "../../Ui";
import {displayMemo,markdown} from "./Practice";
import { local as t,tr } from "../i18n";
import type { Study } from "./study";
import type { createReader } from "../../reader";

const field=()=>({height:handset()?44:39,flex:1,backgroundColor:palette().side,borderRadius:9,paddingHorizontal:10,fontSize:14,color:palette().ink});
function Labels(p:{s:Study;phone:boolean}){
  const s=p.s;
  return <View style={{flex:1,gap:12}}>
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="label-tag" label={tr("标签")} selected={s.kind()==="tag"} press={()=>s.resetLabel()}/>
      <Button id="label-folder" label={tr("收藏夹")} selected={s.kind()==="folder"} press={()=>{s.resetLabel();s.kind.set("folder");}}/>
      <Input testID="label-name" value={s.name()} onChange={e=>s.name.set(e.value)} placeholder={s.kind()==="tag"?tr("标签名称"):tr("用 / 分级，例如 技术/Linux")} style={{...field(),minWidth:p.phone?162:0}}/>
      <Button id="label-save" label={s.id()?tr("保存"):tr("新建")} primary disabled={!s.name().trim()} press={s.saveLabel}/>
      {s.id()?<Button id="label-cancel" label={tr("取消")} press={()=>s.resetLabel()}/>:null}
    </View>
    <View style={{...row,flexWrap:"wrap"}}><Tones s={s}/>
    <Text style={{...hint(),flex:1}}>{tr("删除分类会解除关联，保留卡片、子分类与收藏。")}</Text></View>
    <Scroll contentOffset={s.scroll.labels.start()} onScroll={s.scroll.labels.scroll} style={{flex:1}}>
      {s.data().labels.map(l=><View style={{...row,paddingVertical:7,borderBottomWidth:1,borderColor:palette().line}}>
        <Icon name={l[1]==="tag"?"tag":"folder"} size={18} color={colors[l[3]]}/>
        <Text style={hint()}>{l[1]==="tag"?tr("标签"):tr("收藏夹")}</Text>
        <View role="button" onPress={()=>{s.show("cards");s.filters.set(new Set([l[0]]));s.onlyFavorite.set(false);s.query.set("");s.scroll.cards.reset();}} style={{flex:1,cursor:"pointer"}}>
          <Text style={{color:palette().ink,fontSize:15,fontWeight:"500",numberOfLines:2}}>{l[2]}</Text></View>
        <Button id={"label-edit-"+l[0]} label={tr("编辑")} press={()=>s.resetLabel(l)}/>
        <Button id={"label-del-"+l[0]} danger={s.remove()==="l"+l[0]} label={s.remove()==="l"+l[0]?tr("确认删除"):tr("删除")}
          press={()=>s.erase("l"+l[0],{op:"deleteLabel",id:l[0]})}/>
      </View>)}
    </Scroll>
  </View>;
}

function Cards(p:{s:Study;phone:boolean}){
  const s=p.s;
  const sheet=signal<{label:string;onSelect:()=>void}[]>([]);
  function menu(items:ReturnType<typeof sheet>){
    if(p.phone)sheet.set(items);
    else void Menu.popup(items);
  }
  function flags(){
    const entries=[["favorite",tr("收藏"),tr("取消收藏")],["later",tr("稍后再看"),tr("移出稍后再看")],["mastered",tr("掌握"),tr("取消掌握")],["dismissed",tr("隐藏"),tr("恢复显示")]];
    menu(entries.flatMap(([field,yes,no])=>[
      {label:yes,onSelect:()=>s.flag(field,true)},{label:no,onSelect:()=>s.flag(field,false)}]));
  }
  function assign(add:boolean){
    if(!s.data().labels.length){s.show("labels");return;}
    menu(s.data().labels.map(l=>({label:(l[1]==="tag"?"# ":"▸ ")+l[2],onSelect:()=>s.assign(l[0],add)})));
  }
  return <View style={{flex:1,gap:9}}>
    <View style={{...row,flexWrap:"wrap"}}>
      <Input testID="study-find" value={s.query()} onChange={e=>{s.scroll.cards.reset();s.query.set(e.value);}} placeholder={tr("按标题、章节或来源筛选")} style={{...field(),minWidth:p.phone?"100%":0}}/>
      <Button id="study-favorites" label={tr("我的收藏")} primary={s.onlyFavorite()} press={()=>{s.scroll.cards.reset();s.onlyFavorite.set(!s.onlyFavorite());}}/>
      <Button id="study-reset" label={tr("清除筛选")} press={()=>{s.scroll.cards.reset();s.query.set("");s.filters.set(new Set());s.onlyFavorite.set(false);}}/>
    </View>
    {s.data().labels.length?<Scroll horizontal style={{height:34,flexShrink:0}}>
      <View style={row}>
        {s.data().labels.map(l=><View role="button" testID={"filter-label-"+l[0]} onPress={()=>{s.scroll.cards.reset();s.toggle(s.filters,l[0]);}}
          style={{...row,cursor:"pointer",backgroundColor:s.filters().has(l[0])?palette().tint:palette().side,paddingHorizontal:10,height:30,borderRadius:6}}>
          <View style={{width:9,height:9,borderRadius:5,backgroundColor:colors[l[3]]}}/>
          <Text style={{color:palette().ink,fontSize:13}}>{(s.filters().has(l[0])?"✓ ":"")+(l[1]==="tag"?"# ":"▸ ")+l[2]}</Text>
        </View>)}
      </View>
    </Scroll>:null}
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="study-all" label={tr("全选结果")} press={()=>s.picked.set(new Set(s.rows().map(c=>c.id)))}/>
      <Button id="study-none" label={tr("清空选择")} disabled={!s.picked().size} press={()=>s.picked.set(new Set())}/>
      <Text style={{...hint(),flex:1}}>{tr("匹配 {0} · 已选 {1}",s.rows().length,s.picked().size)}</Text>
      {s.scope.outside()?<Button id="study-keep" label={tr("移除筛选外 {0} 项",s.scope.outside())}
        press={()=>s.picked.set(new Set(s.scope.within()))}/>:null}
    </View>
    {sheet().length?<Scroll style={{flex:1}}>
      <Button id="batch-cancel" label={tr("取消")} press={()=>sheet.set([])}/>
      {sheet().map((item,i)=><Button id={"batch-choice-"+i} label={item.label} press={()=>{sheet.set([]);item.onSelect();}}/>)}
    </Scroll>:<List testID="study-rows" contentOffset={s.scroll.cards.start()} onScroll={s.scroll.cards.scroll} style={{flex:1}} each={s.rows()} estimatedItemSize={68}>
      {c=><View style={{...row,height:68,backgroundColor:s.picked().has(c().id)?palette().tint:palette().surface,borderBottomWidth:1,borderColor:palette().line}}>
        <SelectBox id={"study-select-"+c().id} title={c().title} checked={s.picked().has(c().id)} press={()=>s.toggle(s.picked,c().id)}/>
        <View role="button" testID={"study-card-"+c().id} style={{flex:1,gap:4,cursor:"pointer"}} onPress={()=>s.locate(c().id)}>
          <Text style={{color:palette().ink,fontSize:15,fontWeight:"600",numberOfLines:1}}>{c().title}</Text>
          <Text style={{...hint(),numberOfLines:1}}>{c().name+"   "+(c().favorite?"★ ":"")+(c().later?tr("稍后")+" ":"")+(c().mastered?tr("已掌握")+" ":"")+(c().dismissed?tr("已隐藏"):"")}</Text>
        </View>
        {s.selectedLabels().get(c().id)?.size?<Text style={{...hint(),color:palette().accent,maxWidth:p.phone?95:190,numberOfLines:2}}>
          {s.data().labels.filter(l=>s.selectedLabels().get(c().id)?.has(l[0])).map(l=>l[2]).join(" · ")}</Text>:null}
      </View>}
    </List>}
    <View style={{...row,flexWrap:"wrap",gap:p.phone?5:8}}>
      <Button id="batch-flag" primary label={tr("批量标记")} disabled={!s.picked().size||!!s.scope.outside()} press={flags}/>
      <Button id="batch-add" label={tr("添加标签或收藏夹")} disabled={!s.picked().size||!!s.scope.outside()} press={()=>assign(true)}/>
      <Button id="batch-remove" label={tr("移出分类")} disabled={!s.picked().size||!!s.scope.outside()} press={()=>assign(false)}/>
    </View>
  </View>;
}
export function Editor(p:{s:Study;phone?:boolean}){
  const s=p.s,mark=s.editing()!,draft=()=>s.draftText(mark);
  const discard=signal(false);
  const disabled=()=>!draft().trim()&&(!mark.quote||!mark.anchor)||draft().length>4096;
  const save=()=>{if(s.editing()===mark&&!disabled())s.saveMark(draft());};
  const abandon=()=>discard()?s.discardDraft(mark):discard.set(true);
  if(!p.phone)cleanup(keymap.bind("ctrl+enter",save,{when:"always",overFocused:true}));
  return <View style={{flex:1,gap:p.phone?8:12}}>
    <Text style={{...hint(),numberOfLines:1}}>{s.byId().get(mark.card)?.title??""}</Text>
    {mark.quote?<Scroll style={{maxHeight:p.phone?56:112}}>
      <Text style={{color:palette().body,borderLeftWidth:3,borderColor:palette().strongBorder,paddingLeft:12,lineHeight:22,userSelect:"text"}}>{mark.quote}</Text>
    </Scroll>:null}
    <Input testID="memo-input" autoFocus multiline placeholder={t("写下你的想法…","Write a note…")} value={draft()}
      onChange={e=>{discard.set(false);s.writeDraft(mark,e.value);}} style={{flex:1,padding:12,fontSize:p.phone?16:15,borderRadius:8,
        backgroundColor:palette().side,color:palette().ink}}/>
    <View style={row}>
      <Text style={{...hint(),flex:1,numberOfLines:1}}>{s.hasDraft(mark)?t("草稿已暂存","Draft saved"):""}</Text>
      {draft().length>=3800?<Text style={{...hint(),color:draft().length>4096?palette().danger:palette().muted,fontVariant:"tabular-nums"}}>{draft().length+" / 4096"}</Text>:
        !p.phone?<Text style={hint()}>Ctrl + Enter</Text>:null}
    </View>
    <View style={{...row,gap:6,flexWrap:p.phone?"nowrap":"wrap"}}>
      <View style={{width:p.phone?76:undefined}}>
        <Button id="memo-back" label={s.hasDraft(mark)?t("稍后继续","Later"):tr("取消")} press={()=>s.editing.set(null)}/>
      </View>
      <View testID="memo-save" role="button" accessibilityLabel={tr("保存")} disabled={disabled()} accessibilityState={{disabled:disabled()}}
        onPress={save} pressedStyle={{opacity:0.8}}
        style={{flex:1,minWidth:64,alignItems:"center",justifyContent:"center",height:p.phone?48:38,cursor:"pointer",borderRadius:8,backgroundColor:disabled()?palette().control:palette().fill}}>
        <Text style={{fontSize:p.phone?16:15,fontWeight:"600",color:disabled()?palette().muted:"#ffffff"}}>{tr("保存")}</Text>
      </View>
      <View style={{width:p.phone?76:undefined}}>
        {s.hasDraft(mark)?<Button id="memo-discard" danger={discard()} label={discard()?t("确认放弃","Discard?"):t("放弃","Discard")} press={abandon}/>:null}
      </View>
    </View>
  </View>;
}
export function Drafts(p:{s:Study;card?:number}){
  const s=p.s;
  return <View style={{gap:4}}>
    {s.newDrafts().filter(d=>!p.card||p.card===d.mark.card).map((d,i)=>
      <View role="button" testID={"draft-"+i} onPress={()=>s.editing.set(d.mark)}
        style={{...row,padding:9,backgroundColor:palette().tint,borderRadius:6,cursor:"pointer"}}>
        <Text style={{...hint(),color:palette().accent}}>{tr("继续草稿")}</Text>
        <Text style={{...hint(),flex:1,numberOfLines:1}}>{d.text}</Text>
      </View>)}
  </View>;
}
function Marks(p:{s:Study;r:ReturnType<typeof createReader>}){
  const s=p.s,actions=signal(0);
  return <View style={{flex:1,gap:10}}>
    <View style={row}>
      <Input testID="memo-find" placeholder={tr("搜索摘录、批注或来源")} value={s.query()} onChange={e=>{s.scroll.marks.reset();s.query.set(e.value);}} style={field()}/>
      <Button id="memo-only" label={tr("仅看批注")} primary={s.onlyNotes()} press={()=>{s.scroll.marks.reset();s.onlyNotes.set(!s.onlyNotes());}}/>
    </View>
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      <Button id="browse-excerpts" label={t("翻阅","Read")} disabled={!s.results().length} press={()=>p.r.browseMarks()}/>
      {s.excerptSource()?<Button id="clear-mark-source" label={t("全部来源","All sources")} press={()=>s.resetQuery(s.query(),s.onlyNotes(),"")}/>:null}
      <Button id="marks-export" label={t("导出 MD","Export MD")} disabled={!s.results().length||p.r.transfer.busy()} press={()=>p.r.transfer.dav.exportMarks(markdown(s.results(),s.byId()))}/>
    </View>
    <View style={{flex:1,gap:8}}>
    {s.newDrafts().length?<Scroll style={{maxHeight:98}}><Drafts s={s}/></Scroll>:null}
    {!s.results().length?<Text style={hint()}>{s.query()||s.onlyNotes()||s.excerptSource()?t("没有匹配的摘录","No matching excerpts"):tr("在全文中选中文字即可高亮或批注。")}</Text>:null}
    <List contentOffset={s.scroll.marks.start()} onScroll={s.scroll.marks.scroll} each={s.results()} estimatedItemSize={102} style={{flex:1}}>
      {m=><View style={{...row,height:102,borderBottomWidth:1,borderColor:palette().line}}>
        <View role="button" testID={"memo-jump-"+m().id} style={{flex:1,cursor:"pointer",gap:5,paddingLeft:12,borderLeftWidth:3,borderColor:m().quote?palette().warning:palette().accent}} onPress={()=>s.locate(m().card,m())}>
          <Text style={{...hint(),numberOfLines:1}}>{s.byId().get(m().card)?.title+" · "+s.byId().get(m().card)?.name}</Text>
          {m().quote?<Text style={{color:palette().warning,fontSize:14,numberOfLines:1}}>{m().quote}</Text>:null}
          <Text style={{color:palette().ink,fontSize:15,fontWeight:"500",numberOfLines:2}}>{displayMemo(m().memo)||tr("高亮")}</Text>
        </View>
        {s.hasDraft(m())&&actions()!==m().id?<Button id={"memo-edit-"+m().id} label={tr("继续草稿")} press={()=>s.editing.set(m())}/>:null}
        {actions()===m().id?<View style={{...row,gap:4}}>
        <Button id={"memo-edit-"+m().id} label={s.hasDraft(m())?tr("继续草稿"):tr("编辑")} press={()=>s.editing.set(m())}/>
        <Button id={"memo-delete-"+m().id} label={s.remove()==="m"+m().id?tr("确认删除"):tr("删除")} danger={s.remove()==="m"+m().id}
          press={()=>s.erase("m"+m().id,{op:"remove",id:m().id,card:m().card})}/>
        </View>:null}
        <View role="button" testID={"memo-actions-"+m().id} accessibilityLabel={t("批注操作","Note actions")}
          onPress={()=>{s.remove.set("");actions.set(actions()===m().id?0:m().id);}}
          style={{width:44,height:48,cursor:"pointer",justifyContent:"center",alignItems:"center"}}>
          <Text style={{fontSize:16,color:palette().body}}>{actions()===m().id?"×":"•••"}</Text>
        </View>
      </View>}
    </List>
    </View>
  </View>;
}

export function StudyPanel(p:{r:ReturnType<typeof createReader>}){
  const s=p.r.study;
  return <View style={{flex:1,gap:12}}>
      {s.error()?<Text style={{...hint(),color:palette().danger}}>{s.error()}</Text>:null}
      {s.tab()==="labels"?<Labels s={s} phone={p.r.phone}/>:s.tab()==="marks"?(s.editing()?<Editor s={s} phone={p.r.phone}/>:<Marks s={s} r={p.r}/>):s.tab()==="cards"?<Cards s={s} phone={p.r.phone}/>:<Dashboard r={p.r}/>}
    </View>;
}
