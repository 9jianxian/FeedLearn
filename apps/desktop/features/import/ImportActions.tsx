import { Text,View } from "nsh";
import { Popover } from "nsh/base";
import { Icon,type Glyph } from "../../Art";
import { box,row,palette,Tip,popupSurface } from "../../Ui";
import { tr } from "../i18n";

export function ImportActions(p:{open:boolean;change:(value:boolean)=>void;file:()=>void;folder:()=>void;feed:()=>void}){
  const option=(id:string,icon:Glyph,title:string,run:()=>void,key="")=>
    <View testID={id} role="button" accessibilityLabel={title} onPress={()=>{p.change(false);run();}}
      hoverStyle={{backgroundColor:palette().hover}} style={{...row,cursor:"pointer",gap:10,padding:11,borderRadius:6}}>
      <Icon name={icon} color={palette().accent} size={17}/>
      <Text style={{flex:1,color:palette().ink,fontSize:14}}>{title}</Text>
      {key?<Text style={{color:palette().muted,fontSize:12}}>{key}</Text>:null}
    </View>;
  return <Popover open={p.open} onOpenChange={e=>p.change(e.open)} placement="top" align="start" offset={7}
    style={{flex:1}} popupStyle={popupSurface()}
    trigger={<View testID="import-menu" role="button" accessibilityLabel={tr("导入笔记")} tooltip={<Tip label={tr("导入笔记")}/>}
      style={{...box,height:48,gap:4,borderRadius:7,backgroundColor:p.open?palette().tint:palette().side}}
      hoverStyle={{backgroundColor:palette().hover}}>
      <View style={{...row,gap:2}}>
        <Icon name="import" color={palette().muted} size={17}/>
        <Icon name={p.open?"down":"up"} color={palette().muted} size={11}/>
      </View>
      <Text style={{color:palette().body,fontSize:12}}>{tr("导入")}</Text>
    </View>}>
    <View testID="import-options" style={{width:220,padding:6}}>
      {option("import","file",tr("导入文件"),p.file,"Ctrl+O")}
      {option("import-folder","folder",tr("导入文件夹"),p.folder)}
      {option("import-feed","rss",tr("订阅网站"),p.feed)}
    </View>
  </Popover>;
}
