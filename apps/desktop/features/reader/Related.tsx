import {computed,Text,View} from "nsh";
import {palette as c,small,row} from "../../Ui";
import {local as t} from "../i18n";
import {Icon} from "../../Art";
import type {Card,createReader} from "../../reader";

export function Related(p:{r:ReturnType<typeof createReader>;card:()=>Card|undefined;body:()=>string}){
  const list=computed(()=>{
    const card=p.card();
    return card?p.r.suggestions(card,p.body()).slice(0,2):[];
  });
  return <View>{list().length?<View testID="related-notes" style={{marginTop:28,borderTopWidth:1,borderColor:c().line,paddingTop:20,gap:4}}>
    <Text style={{...small(),fontWeight:"600"}}>{t("相关内容","Related reading")}</Text>
    {list().map((card,i)=><View testID={"related-"+i} role="button" accessibilityLabel={card.title}
      onPress={()=>p.r.openFromTools(card)} style={{...row,gap:10,paddingVertical:10,cursor:"pointer"}}
      hoverStyle={{backgroundColor:c().hover}} pressedStyle={{opacity:0.72}}>
      <View style={{flex:1,gap:4}}>
        <Text style={{color:c().ink,fontSize:16,lineHeight:23,fontWeight:"500",numberOfLines:2}}>{card.title}</Text>
        <Text style={{...small(),numberOfLines:1}}>{card.name}</Text>
      </View>
      <Icon name="arrow" size={16} color={c().muted}/>
    </View>)}
  </View>:null}</View>;
}
