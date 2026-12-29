import { Text,View,Scroll,windowSize } from "nsh";
import { Popover,Input } from "nsh/base";
import { Icon } from "../../Art";
import { clickable, Button,IconButton,box,focusRing,handset,popupSurface,hint,row,palette,HintView } from "../../Ui";
import { tr } from "../i18n";
import type { Study } from "./study";

export const colors=["#147663","#32649a","#8257a6","#9d6015","#a74459","#566781"];
export function Tones(p:{s:Study}){
  return <View style={row}>{colors.map((color,i)=><View testID={"tone-"+i} role="button" accessibilityLabel={tr("颜色 {0}",i+1)}
      style={{...box,userSelect:"none",width:24,height:24,borderRadius:12,backgroundColor:color}} onPress={()=>p.s.color.set(i)}>
      <Text style={{color:"#ffffff",fontWeight:"700"}}>{p.s.color()===i?"✓":""}</Text>
    </View>)}</View>;
}

export function CardTags(p:{s:Study;compact?:boolean}){
  const s=p.s;
  const chosen=(id:number)=>s.tags().some(t=>t[0]===id);
  const limit=()=>p.compact?0:windowSize().width<960?1:2;
  return <Popover placement="bottom" align="end" offset={8} margin={12} popupStyle={popupSurface()}
    open={!!s.tagging()} onOpenChange={e=>e.open?s.openTags():s.closeTags()}
    trigger={<HintView role="button" testID="card-tags" focusVisibleStyle={focusRing()} accessibilityLabel={tr("本卡标签")}
    hint={tr("本卡标签")+(s.tags().length?" · "+s.tags().map(t=>t[2]).join("、"):"")}
    hoverStyle={{backgroundColor:palette().hover}}
    style={{...row,gap:6,paddingHorizontal:8,minWidth:handset()?44:32,justifyContent:"center",height:handset()?44:32,borderRadius:6,...clickable}}>
    <Icon name="tag" size={16} color={p.compact&&s.tags().length?palette().accent:palette().muted}/>
    {s.tags().slice(0,limit()).map(t=><View style={{...row,gap:4}}>
      <View style={{width:9,height:9,borderRadius:5,backgroundColor:colors[t[3]]}}/>
      <Text style={{maxWidth:80,numberOfLines:1,fontSize:13,color:palette().ink}}>{t[2]}</Text>
    </View>)}
    {!p.compact&&s.tags().length>limit()?<Text style={hint()}>{"+"+(s.tags().length-limit())}</Text>:null}
  </HintView>}>
    <View testID="tag-popup" style={{width:Math.min(410,windowSize().width-28),maxHeight:windowSize().height-36,padding:16,gap:10}}>
      <View style={row}>
        <Text style={{flex:1,color:palette().ink,fontWeight:"700",fontSize:19}}>{tr("本卡标签")}</Text>
        <IconButton id="tags-close" icon="close" label={tr("关闭")} press={s.closeTags}/>
      </View>
      <Text style={hint()}>{tr("点击标签即可添加或移除，自动保存。")}</Text>
      {s.options().length?<Scroll style={{maxHeight:Math.min(204,windowSize().height-320)}}>
        <View style={{...row,flexWrap:"wrap"}}>
          {s.options().map(t=><View testID={"tag-"+t[0]} role="button" onPress={()=>s.tag(t[0])}
            accessibilityLabel={t[1]} accessibilityState={{selected:chosen(t[0])}} hoverStyle={{backgroundColor:palette().hover}}
            style={{...row,paddingHorizontal:10,height:34,borderWidth:1,borderRadius:6,...clickable,
              borderColor:chosen(t[0])?colors[t[2]]:palette().line,backgroundColor:chosen(t[0])?colors[t[2]]+"20":palette().surface}}>
            <View style={{width:11,height:11,borderRadius:6,backgroundColor:colors[t[2]]}}/>
            <Text style={{maxWidth:Math.min(286,windowSize().width-108),fontSize:14,numberOfLines:1,color:palette().ink}}>{t[1]}</Text>
            {chosen(t[0])?<Icon name="tick" size={16} color={palette().ink}/>:null}
          </View>)}
        </View>
      </Scroll>:null}
      <View style={{...row,borderTopWidth:1,borderColor:palette().line,paddingTop:14}}>
        <Input testID="tag-name" value={s.name()} onChange={e=>s.name.set(e.value)} placeholder={tr("标签名称")}
          style={{height:36,flex:1,backgroundColor:palette().side,paddingHorizontal:10,borderRadius:6,color:palette().ink,fontSize:14}}/>
        <Button id="tag-create" primary label={tr("新建并应用")} disabled={!s.name().trim()} press={()=>s.tag()}/>
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Tones s={s}/>
        <View style={{flex:1}}/>
        <Button id="tags-manage" label={tr("管理标签")} press={()=>{s.closeTags();s.browseLabels("tag");}}/>
      </View>
      {s.error()?<Text style={{...hint(),color:palette().danger}}>{s.error()}</Text>:null}
    </View>
  </Popover>;
}
