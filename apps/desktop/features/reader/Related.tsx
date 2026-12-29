import {batch,computed,safeArea,signal,Text,View,type ViewRef,windowSize} from "nsh";
import {Popover} from "nsh/base";
import {palette as c,row,focusRing,Tip,popupSurface,MenuDivider} from "../../Ui";
import {local as t} from "../i18n";
import {Icon} from "../../Art";
import type {Card,createReader} from "../../reader";

export function Related(p:{r:ReturnType<typeof createReader>;card:()=>Card|undefined;body:()=>string}){
  const openCard=signal<number|null>(null);
  const above=signal(false);
  const expanded=()=>openCard()===p.card()?.id;
  const label=()=>t("相关内容","Related reading");
  const list=computed(()=>{
    const card=p.card();
    return card?p.r.suggestions(card,p.body()).slice(0,2):[];
  });
  const ink=()=>expanded()?c().accent:c().faint;
  let anchor:ViewRef|undefined;
  async function change(open:boolean){
    const id=p.card()?.id;
    if(!open||id==null){openCard.set(null);return;}
    if(!p.r.phone){openCard.set(id);return;}
    // Pick a side before opening so the list clears the bottom reading controls.
    const box=await anchor?.measure();
    if(p.card()?.id!==id)return;
    const remaining=box?windowSize().height-box.pagePosition.y-box.bounds.size.height:0;
    const controls=104+Math.max(12,safeArea().bottom);
    const popup=16+list().length*82;
    batch(()=>{above.set(remaining<controls+popup);openCard.set(id);});
  }
  return <View>{list().length?<View ref={v=>{anchor=v;}} testID="related-notes" style={{marginTop:p.r.phone?8:12,alignItems:"flex-end"}}>
    <Popover placement={above()?"top":"bottom"} align="end" offset={4} margin={12} open={expanded()}
      onOpenChange={e=>void change(e.open)}
      popupStyle={{...popupSurface(),backgroundColor:c().raised}}
      trigger={<View testID="related-toggle" role="button" accessibilityLabel={label()} accessibilityState={{expanded:expanded()}}
        focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.68}}
        style={{...row,gap:5,minHeight:p.r.phone?44:32,paddingLeft:10,borderRadius:4,cursor:"pointer"}}>
        <Text style={{fontSize:13,lineHeight:20,color:ink()}} hoverStyle={{color:expanded()?c().accent:c().ink}}>{label()}</Text>
        <Icon name={expanded()?"up":"down"} size={14} color={ink()}/>
      </View>}>
      {expanded()?<View testID="related-list" style={{width:Math.min(344,windowSize().width-44),padding:5}}>
        {list().map((card,i)=><View>
          {i?<MenuDivider/>:null}
          <View testID={"related-"+i} role="button" accessibilityLabel={card.title+" · "+card.name}
            tooltip={<Tip label={card.name}/>} focusVisibleStyle={focusRing()}
            onPress={()=>{openCard.set(null);p.r.openFromTools(card);}}
            style={{...row,gap:10,paddingHorizontal:12,paddingVertical:10,borderRadius:6,cursor:"pointer"}}
            hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}}>
            <Icon name={card.rss?"rss":"file"} size={16} color={c().faint}/>
            <View style={{flex:1,gap:2}}>
              <Text style={{color:c().ink,fontSize:14,lineHeight:21,fontWeight:"500",numberOfLines:2}}>{card.title}</Text>
              <Text style={{fontSize:12,lineHeight:18,color:c().faint,numberOfLines:1}}>{card.rss?card.name:card.name.split("/").slice(-2).join(" / ")}</Text>
            </View>
          </View>
        </View>)}
      </View>:null}
    </Popover>
  </View>:null}</View>;
}
