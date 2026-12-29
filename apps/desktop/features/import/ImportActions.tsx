import { Text,View } from "nsh";
import { Popover } from "nsh/base";
import { Icon,type Glyph } from "../../Art";
import { box,row,palette,Tip,popupSurface,MenuDivider,focusRing,feedback } from "../../Ui";
import { local as t,tr } from "../i18n";

export function ImportActions(p:{shortcut:string;open:boolean;change:(value:boolean)=>void;file:()=>void;clip:()=>void;folder:()=>void;feed:()=>void}){
  const option=(id:string,icon:Glyph,title:string,run:()=>void,key="")=>
    <View testID={id} role="button" accessibilityLabel={title} onPress={()=>{p.change(false);run();}}
      focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:palette().tint}} hoverStyle={{backgroundColor:palette().hover}}
      style={{...row,...feedback,cursor:"pointer",gap:12,paddingHorizontal:12,minHeight:40,marginVertical:2,borderRadius:6}}>
      <Icon name={icon} color={palette().muted} size={16}/>
      <Text style={{flex:1,color:palette().ink,fontSize:14,fontWeight:"500"}}>{title}</Text>
      {key?<Text style={{color:palette().muted,fontSize:12,fontVariant:"tabular-nums"}}>{key}</Text>:null}
    </View>;
  return <Popover open={p.open} onOpenChange={e=>p.change(e.open)} placement="top" align="start" offset={7}
    style={{flex:1}} popupStyle={popupSurface()}
    trigger={<View testID="import-menu" role="button" accessibilityLabel={tr("导入笔记")} tooltip={<Tip label={tr("导入笔记")}/>}
      style={{...box,height:48,gap:4,borderRadius:7,backgroundColor:p.open?palette().tint:palette().side}}
      hoverStyle={{backgroundColor:palette().hover}}>
      <Icon name="import" color={palette().muted} size={17}/>
      <Text style={{color:palette().body,fontSize:12}}>{tr("导入")}</Text>
    </View>}>
    <View testID="import-options" style={{width:Math.max(236,156+p.shortcut.length*8),paddingHorizontal:6,paddingVertical:4}}>
      {option("import","file",tr("导入文件"),p.file,p.shortcut)}
      {option("import-folder","folder",tr("导入文件夹"),p.folder)}
      <MenuDivider/>
      {option("import-text","clipboard",t("粘贴文字","Paste text"),p.clip)}
      {option("import-feed","rss",tr("订阅网站"),p.feed)}
    </View>
  </Popover>;
}
