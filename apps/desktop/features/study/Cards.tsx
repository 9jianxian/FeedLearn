import {computed,List,signal,Text,View} from "nsh";
import {Icon} from "../../Art";
import {clickable,Button,focusRing,IconButton,HintView,palette as c,row,small} from "../../Ui";
import type {Card} from "../../reader";
import type {Reader} from "../notes/ShelfControls";
import {local as t,tr} from "../i18n";
import {CardFilters} from "./CardFilters";
import {CardOverlays,DirectAction,openActions,restoreName} from "./CardActions";
import type {Flag} from "./cardManagement";

type Props={r:Reader};
function CardRow(p:Props&{card:Card;notes:boolean}){
  const r=p.r,s=r.study,m=s.manage,phone=r.phone,hover=signal(false);
  const card=()=>p.card,id=()=>card().id;
  const checked=()=>s.picked().has(id());
  const status=()=>s.cardStatus();
  const path=()=>{
    const name=card().name,parts=name.split("/"),file=parts.pop()!;
    const labels=s.selectedLabels().get(id());
    const tag=labels?.size?s.data().labels.find(l=>labels.has(l[0]))?.[2]:"";
    return [card().rss?name:file,card().rss?"":parts.at(-1),tag].filter(Boolean).join(" · ");
  };
  const text=computed(()=>m.preview(card()));
  const open=()=>s.locate(id());
  function choose(shift:boolean){
    if(m.picking())m.pick(id(),shift);
    else open();
  }
  const icon=()=>card().rss?"rss":/\.pdf$/i.test(card().name)?"book":"file";
  return <View style={{borderBottomWidth:1,borderColor:c().line,paddingVertical:2}}>
    <View onMouseEnter={()=>hover.set(true)} onMouseLeave={()=>hover.set(false)}
      onContextMenu={e=>{if(!phone&&!m.picking())openActions(r,"card",id(),e.pagePosition);}}
      hoverStyle={{backgroundColor:checked()?c().tint:c().hover}}
      style={{...row,borderRadius:10,height:phone?94:88,paddingHorizontal:phone?2:10,gap:phone?3:6,backgroundColor:checked()||!m.picking()&&r.recentlyOpened()===id()?c().tint:"transparent"}}>
      {m.picking()?<View role="button" testID={"study-select-"+id()} accessibilityLabel={card().title}
        accessibilityState={{checked:checked()}} focusVisibleStyle={focusRing()} onPress={e=>m.pick(id(),e.modifiers.shift)}
        style={{justifyContent:"center",alignItems:"center",height:46,width:phone?35:32,...clickable}}>
        <View style={{height:18,width:18,borderRadius:5,borderWidth:1,borderColor:checked()?c().accent:c().strongBorder,
          backgroundColor:checked()?c().fill:"transparent",alignItems:"center",justifyContent:"center"}}>
          {checked()?<Icon name="tick" color="#ffffff" size={15}/>:null}
        </View>
      </View>:null}
      <HintView role="button" testID={"study-card-"+id()} hint={phone?undefined:(card().title+" · "+card().name)} accessibilityLabel={card().title+" · "+card().name}
        onPress={e=>choose(e.modifiers.shift)} onLongPress={()=>{if(phone&&!m.picking())m.pick(id());}}
        focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().tint}}
        style={{flex:1,justifyContent:"center",borderRadius:9,gap:4,paddingHorizontal:5,height:"100%",...clickable}}>
        <View style={{...row,gap:7}}>
          <Text style={{fontSize:16,fontWeight:"600",color:c().ink,numberOfLines:1,flexShrink:1,lineHeight:22}}>{card().title}</Text>
          {card().favorite&&status()!=="favorite"?<Icon name="bookmark" color={c().accent} size={14}/>:null}
          {card().later&&status()!=="later"?<Icon name="clock" color={c().muted} size={14}/>:null}
          {p.notes?<Icon name="memo" color={c().muted} size={14}/>:null}
          {card().mastered&&status()!=="mastered"?<Icon name="check" color={c().accent} size={14}/>:null}
          {card().dismissed&&status()!=="dismissed"?<Icon name="hide" color={c().muted} size={14}/>:null}
        </View>
        {text()?<Text style={{fontSize:14,lineHeight:20,numberOfLines:1,color:c().body}}>{text()}</Text>:null}
        <View style={{...row,gap:5}}>
          <Icon name={icon()} color={c().muted} size={13}/>
          <Text style={{fontSize:12,color:c().muted,numberOfLines:1,lineHeight:17,flexShrink:1}}>{path()}</Text>
        </View>
      </HintView>
      {m.picking()?<IconButton icon="book" id={"peek-"+id()} label={t("查看卡片","View card")} press={open}/>:
        status()!=="all"?<DirectAction r={r} id={id()} status={status() as Flag}/>:
        <IconButton id={"card-more-"+id()} reveal={phone||hover()} icon="more" label={t("更多操作","More actions")}
          press={()=>openActions(r,"card",id())}/>}
    </View>
  </View>;
}

export function Cards(p:Props){
  const r=p.r,s=r.study,m=s.manage,phone=r.phone;
  const notes=computed(()=>new Set(s.data().marked??s.data().marks.map(mark=>mark.card)));
  const count=()=>s.picked().size;
  const blocked=()=>!count()||!!s.scope.outside();
  const all=()=>s.rows().length&&s.scope.within().length===s.rows().length;
  const restore=()=>s.cardStatus()!=="all"&&m.targets().length>0;
  const clear=()=>{const key=s.cardStatus();if(key!=="all")m.apply(key,false,restoreText());};
  const restoreText=()=>restoreName(s.cardStatus() as Flag);
  return <View style={{flex:1,gap:phone?5:7}}>
    <CardFilters r={r}/>
    {m.picking()?<View style={{...row,gap:5,paddingLeft:6}}>
      <Text style={{fontSize:14,fontWeight:"500",fontVariant:"tabular-nums",color:c().accent,flex:1,numberOfLines:1}}>{t("已选 ","Selected ")+count()+t(" 张"," cards")}</Text>
      {s.scope.outside()?<Button quiet id="study-keep" label={tr("移除筛选外 {0} 项",s.scope.outside())}
        press={()=>s.picked.set(new Set(s.scope.within()))}/>:
        <Button quiet id={all()?"study-none":"study-all"} label={all()?tr("清空选择"):tr("全选结果")}
          disabled={!s.rows().length} press={()=>m.selectAll(!all())}/>}
    </View>:null}
    {s.rows().length?<List testID="study-rows" contentOffset={s.scroll.cards.start()} onScroll={s.scroll.cards.scroll}
      style={{flex:1}} each={s.rows()} keyExtractor={v=>String(v.id)} estimatedItemSize={phone?99:93}>
      {item=><CardRow card={item()} r={r} notes={notes().has(item().id)}/>}
    </List>:<View style={{flex:1,alignItems:"center",justifyContent:"center",gap:12}}>
      <Icon name="search" size={23} color={c().muted}/>
      <Text style={small()}>{t("没有符合条件的卡片","No matching cards")}</Text>
      <Button quiet id="show-all-cards" label={t("显示全部卡片","Show all cards")} press={s.clearCards}/>
    </View>}
    {m.picking()?<View testID="batch-tools" style={{...row,borderTopWidth:1,borderColor:c().line,paddingTop:6,
      justifyContent:phone?"space-around":"flex-end",gap:phone?0:8}}>
      {restore()?<Button id="batch-restore" quiet disabled={blocked()} label={restoreText()} press={clear}/>:null}
      <Button id="batch-flag" quiet disabled={blocked()} label={t("标记","Mark")} press={()=>openActions(r,"flags")}/>
      <Button id="batch-add" quiet disabled={blocked()} label={t("分类","Classify")} press={()=>openActions(r,"labels")}/>
      <Button id="batch-more" quiet disabled={blocked()} label={t("更多","More")} press={()=>openActions(r,"more")}/>
    </View>:null}
    <CardOverlays r={r} inList/>
  </View>;
}
