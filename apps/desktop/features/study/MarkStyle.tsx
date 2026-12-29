import {Text,View,windowSize} from "nsh";
import {Icon,type Glyph} from "../../Art";
import {clickable,focusRing,inlineRow,palette} from "../../Ui";
import {local as t,tr} from "../i18n";
import type {MarkKind,MarkFilter} from "./Practice";

export function markStyle(kind:MarkKind){
  const c=palette();
  switch(kind){
    case "memo":return {ink:c.note,bg:c.noteBg,icon:"memo" as Glyph,title:tr("批注")};
    case "cover":return {ink:c.cover,bg:c.coverBg,icon:"hide" as Glyph,title:t("遮挡","Cover")};
    case "highlight":return {ink:c.marker,bg:c.markerBg,icon:"marker" as Glyph,title:tr("高亮")};
  }
}
export function MarkFilters(p:{prefix:string;value:MarkFilter;change:(kind:MarkFilter)=>void}){
  const kinds:MarkFilter[]=["all","highlight","memo","cover"];
  const compact=()=>windowSize().width<375;
  return <View style={{...inlineRow,gap:2}}>
    {kinds.map(kind=>{
      const active=()=>p.value===kind;
      const color=()=>kind==="all"?palette().ink:markStyle(kind).ink;
      return <View testID={p.prefix+"-"+kind}
        role="button" accessibilityState={{selected:active()}} onPress={()=>p.change(kind)}
        focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}} pressedStyle={{backgroundColor:palette().control}}
        style={{...inlineRow,height:42,borderTopLeftRadius:7,borderTopRightRadius:7,flexShrink:1,gap:5,paddingHorizontal:compact()?7:11,...clickable,
          borderBottomWidth:2,borderColor:active()?color():"transparent"}}>
        {kind!=="all"&&!compact()?<Icon name={markStyle(kind).icon} size={15} color={color()}/>:null}
        <Text style={{fontSize:14,fontWeight:active()?"600":"400",color:active()?color():palette().body,numberOfLines:1}}>
          {kind==="all"?tr("全部"):markStyle(kind).title}
        </Text>
      </View>;
    })}
  </View>;
}
