import { Text,View } from "nsh";
import { Dialog } from "nsh/base";
import { Icon,type Glyph } from "../../Art";
import { box,IconButton,inlineRow as row,palette,hint,Tip } from "../../Ui";
import { tr } from "../i18n";

export function ImportActions(p:{file:()=>void;guide:()=>void;compact:boolean}){
  return <View style={{...row,height:p.compact?31:35,marginBottom:p.compact?6:11,borderWidth:1,
    borderColor:palette().strongBorder,borderRadius:6,backgroundColor:palette().surface,overflow:"hidden"}}>
    <View testID="import" role="button" onPress={p.file} accessibilityLabel={tr("导入笔记")}
      tooltip={<Tip label={tr("导入文件")+" · Ctrl+O"}/>} hoverStyle={{backgroundColor:palette().hover}}
      style={{...row,...box,flex:1,gap:6,height:"100%"}}>
      <Icon name="import" color={palette().accent} size={16}/>
      <Text style={{color:palette().accent,fontWeight:"600",fontSize:13}}>{tr("导入笔记")}</Text>
    </View>
    <View testID="import-guide" role="button" accessibilityLabel={tr("导入向导")} tooltip={<Tip label={tr("导入向导")}/>}
      onPress={p.guide} hoverStyle={{backgroundColor:palette().hover}}
      style={{...box,width:33,height:"100%",borderLeftWidth:1,borderColor:palette().line}}>
      <Icon name="down" color={palette().accent} size={15}/>
    </View>
  </View>;
}

export function ImportGuide(p:{open:boolean;close:()=>void;file:()=>void;folder:()=>void;feed:()=>void}){
  const option=(id:string,icon:Glyph,title:string,info:string,run:()=>void)=>
    <View testID={"guide-"+id} role="button" accessibilityLabel={title} onPress={()=>{p.close();run();}}
      hoverStyle={{backgroundColor:palette().hover}} style={{...row,cursor:"pointer",gap:14,padding:13,borderRadius:6}}>
      <Icon name={icon} color={palette().accent} size={21}/>
      <View style={{flex:1,gap:5}}>
        <Text style={{color:palette().ink,fontSize:15,fontWeight:"600"}}>{title}</Text>
        <Text style={hint()}>{info}</Text>
      </View>
      <Icon name="right" color={palette().muted} size={16}/>
    </View>;
  return <Dialog open={p.open} onOpenChange={e=>{if(!e.open)p.close();}} animation="none" style={box} backdropStyle={{backgroundColor:palette().dim}}>
    <View style={{width:464,padding:18,gap:6,borderRadius:12,backgroundColor:palette().surface,cursor:"default"}}>
      <View style={{...row,paddingLeft:12}}>
        <Text style={{flex:1,fontSize:19,fontWeight:"700",color:palette().ink}}>{tr("导入向导")}</Text>
        <IconButton id="guide-close" label={tr("关闭")} icon="close" press={p.close}/>
      </View>
      {option("file","file",tr("导入文件"),tr("选择 Markdown、TXT 或文本型 PDF，预览后导入。"),p.file)}
      {option("folder","folder",tr("导入文件夹"),tr("扫描 Markdown 和 TXT，保留文件夹层级。"),p.folder)}
      {option("feed","rss",tr("订阅网站"),tr("粘贴 HTTPS 订阅地址（RSS / Atom）"),p.feed)}
    </View>
  </Dialog>;
}
