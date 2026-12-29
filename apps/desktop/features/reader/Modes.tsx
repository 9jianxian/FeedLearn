import {Text,View} from "nsh";
import {Button,focusRing,inlineRow as row,palette as c,small} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t} from "../i18n";

type Reader=ReturnType<typeof createReader>;

// One selector in all three reading surfaces.
export function Modes(p:{r:Reader;onSection?:()=>void;onFull?:()=>void;source?:boolean}){
  const r=p.r;
  const many=()=>r.chapterList().length>1;
  function item(id:string,label:string,active:boolean,press:()=>void){
    return <View testID={id} role="button" accessibilityLabel={label} accessibilityState={{selected:active}}
      focusVisibleStyle={focusRing()} onPress={active?undefined:press} hoverStyle={active?undefined:{backgroundColor:c().hover}}
      pressedStyle={{opacity:0.72}} style={{height:r.phone?44:36,minWidth:r.phone?44:48,borderRadius:6,
        paddingHorizontal:r.phone?6:8,alignItems:"center",justifyContent:"center",userSelect:"none",cursor:active?"default":"pointer"}}>
      <Text style={{color:active?c().accent:c().muted,fontSize:r.phone?15:14,fontWeight:active?"600":"400"}}>{label}</Text>
      {active?<View style={{position:"absolute",bottom:0,width:24,height:2,borderRadius:1,backgroundColor:c().accent}}/>:null}
    </View>;
  }
  return !r.current()?.rss&&(many()||r.hasSource())?<View testID="reading-modes" style={{...row,gap:2,alignSelf:"center"}}>
    {many()?item(p.onSection?"book-section":"mode-section",t("本节","Section"),!p.onSection,p.onSection??r.sectionView):null}
    {item(p.onSection?"book-document":"continuous",t("全文","Full text"),!p.source&&(!many()||!!p.onSection),
      p.onFull??(many()?r.openBook:r.sectionView))}
    {r.hasSource()?item(r.pdfReading()?p.onSection?"book-pdf-original":"pdf-original":"source-original",
      t("原页","Original"),!!p.source,r.showSource):null}
  </View>:null;
}

export function PdfNotice(p:{r:Reader}){
  const r=p.r;
  return r.original.error()?<View testID="pdf-error" style={{...row,paddingHorizontal:16,paddingVertical:6,gap:6,backgroundColor:c().warningBg}}>
    <Text style={{...small(),color:c().warning,flex:1}}>{r.original.error()}</Text>
    {r.original.available()?<Button id="pdf-retry" quiet label={t("重试","Retry")} press={()=>r.paperView()}/>:null}
    <Button id={r.original.linked()?"pdf-repair":"pdf-locate"} quiet label={t("选择原件","Locate PDF")} press={()=>r.paperView(true)}/>
    <Button id="pdf-error-close" quiet label={t("关闭","Close")} press={()=>r.original.error.set("")}/>
  </View>:null;
}
