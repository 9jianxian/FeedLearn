import {List,Scroll,Text,View} from "nsh";
import {Input} from "nsh/base";
import {tr} from "../desktop/features/i18n";
import {palette as c,SelectBox,small} from "../desktop/Ui";
import {Action,Line,row,Tray} from "./MobileUi";
import {t,type Props} from "./reader";

export function ManageCards(props:Props){
  const p=props.p,s=p.r.study;
  const blocked=()=>!s.picked().size||!!s.scope.outside();
  const assign=(add:boolean)=>{
    if(!s.data().labels.length)s.show("labels");
    else p.sheet.set(add?"assign":"remove");
  };
  const flags=[
    ["favorite","bookmark","收藏","取消收藏"],["later","clock","稍后再看","移出稍后再看"],
    ["mastered","check","掌握","取消掌握"],["dismissed","hide","隐藏","恢复显示"],
  ] as const;
  return <View style={{flex:1,gap:8}}>
    {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
    <View style={{...row,gap:4}}>
      <Input testID="study-find" placeholder={tr("按标题、章节或来源筛选")} value={s.query()}
        style={{height:48,flex:1,paddingHorizontal:12,borderRadius:8,backgroundColor:c().control,color:c().ink,fontSize:16}}
        onChange={e=>{s.scroll.cards.reset();s.query.set(e.value);}}/>
      <Action id="study-favorites" icon="bookmark" active={s.onlyFavorite()} label={tr("我的收藏")}
        press={()=>{s.scroll.cards.reset();s.onlyFavorite.set(!s.onlyFavorite());}}/>
      <Action id="study-reset" icon="restore" label={tr("清除筛选")}
        press={()=>{s.scroll.cards.reset();s.query.set("");s.filters.set(new Set());s.onlyFavorite.set(false);}}/>
    </View>
    {s.data().labels.length?<Scroll horizontal style={{height:48,flexShrink:0}}>
      <View style={row}>
        {s.data().labels.map(l=><Action id={"filter-label-"+l[0]} label={(l[1]==="tag"?"# ":"")+l[2]}
          active={s.filters().has(l[0])} press={()=>{s.scroll.cards.reset();s.toggle(s.filters,l[0]);}}/>)}
      </View>
    </Scroll>:null}
    <View style={{...row,flexWrap:"wrap",borderRadius:10,paddingLeft:8,backgroundColor:s.picked().size?c().tint:c().raised}}>
      <Text style={{...small(),flex:1,fontVariant:"tabular-nums"}}>{tr("匹配 {0} · 已选 {1}",s.rows().length,s.picked().size)}</Text>
      <Action id="study-all" label={tr("全选结果")} press={()=>s.picked.set(new Set(s.rows().map(card=>card.id)))}/>
      <Action id="study-none" label={tr("清空选择")} disabled={!s.picked().size} press={()=>s.picked.set(new Set())}/>
    </View>
    {s.scope.outside()?<Action id="study-keep" label={tr("移除筛选外 {0} 项",s.scope.outside())}
      press={()=>s.picked.set(new Set(s.scope.within()))}/>:null}
    <List testID="study-rows" contentOffset={s.scroll.cards.start()} onScroll={s.scroll.cards.scroll}
      style={{flex:1}} each={s.rows()} estimatedItemSize={80}>
      {item=><View style={{...row,height:80,borderBottomWidth:1,borderColor:c().line,backgroundColor:s.picked().has(item().id)?c().tint:"transparent"}}>
        <SelectBox id={"study-select-"+item().id} title={item().title} checked={s.picked().has(item().id)} press={()=>s.toggle(s.picked,item().id)}/>
        <View role="button" testID={"study-card-"+item().id} style={{flex:1,gap:4}} onPress={()=>s.locate(item().id)}>
          <Text style={{color:c().ink,fontSize:16,fontWeight:"600",numberOfLines:1}}>{item().title}</Text>
          <Text style={{...small(),numberOfLines:1}}>{[...flags.filter(([key])=>item()[key]).map(([, ,label])=>tr(label)),item().name].join(" · ")}</Text>
          {s.selectedLabels().get(item().id)?.size?<Text style={{...small(),color:c().accent,numberOfLines:1}}>
            {s.data().labels.filter(l=>s.selectedLabels().get(item().id)?.has(l[0])).map(l=>l[2]).join(" · ")}
          </Text>:null}
        </View>
      </View>}
    </List>
    <View style={{...row,gap:8}}>
      <Action id="batch-flag" expand primary label={tr("批量标记")} disabled={blocked()} press={()=>p.sheet.set("flags")}/>
      <Action id="batch-add" expand label={t("添加分类","Assign")} disabled={blocked()} press={()=>assign(true)}/>
      <Action id="batch-remove" expand label={tr("移出分类")} disabled={blocked()} press={()=>assign(false)}/>
    </View>
    <Tray p={p} kind="flags" title={tr("批量标记")}>
      {flags.map(([key,icon,yes,no],i)=><View>
        {[true,false].map((value,j)=><Line id={"batch-choice-"+(2*i+j)} icon={value?icon:"restore"} choice
          disabled={blocked()} label={tr(value?yes:no)} press={()=>{p.closeSheet();s.flag(key,value);}}/>)}
      </View>)}
    </Tray>
    {(["assign","remove"] as const).map(kind=><Tray p={p} kind={kind} title={kind==="assign"?tr("添加标签或收藏夹"):tr("移出分类")}>
      {s.data().labels.map((l,i)=><Line id={"batch-choice-"+i} icon={l[1]==="tag"?"tag":"folder"} label={l[2]}
        disabled={blocked()} choice press={()=>{p.closeSheet();s.assign(l[0],kind==="assign");}}/>)}
    </Tray>)}
  </View>;
}
