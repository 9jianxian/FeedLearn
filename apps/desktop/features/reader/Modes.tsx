import {Text,View} from "nsh";
import {focusRing,inlineRow as row,palette as c} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t} from "../i18n";

export function Modes(p:{r:ReturnType<typeof createReader>}){
  const r=p.r, paper=()=>!!r.original.url(),pdf=()=>/\.pdf$/i.test(r.current()?.name??"");
  function item(id:string,label:string,active:boolean,press:()=>void){
    return <View testID={id} role="button" accessibilityState={{selected:active}} focusVisibleStyle={focusRing()}
      onPress={press} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{opacity:0.72}}
      style={{height:r.phone?42:32,borderRadius:7,paddingHorizontal:r.phone?16:13,justifyContent:"center",cursor:"pointer",backgroundColor:active?c().surface:"transparent"}}>
      <Text style={{color:active?c().accent:c().body,fontSize:r.phone?15:13,fontWeight:active?"600":"400"}}>{label}</Text>
    </View>;
  }
  return !r.current()?.rss&&(pdf()||r.chapterList().length>1)?
    <View style={{...row,gap:1,padding:3,borderRadius:10,alignSelf:"center",backgroundColor:c().control}}>
      {item(paper()?"pdf-text":"mode-section",t("本节","Section"),!paper(),r.sectionView)}
      {r.chapterList().length>1?item("continuous",t("全文","Full text"),false,()=>{if(paper())r.sectionView();r.openBook();}):null}
      {pdf()?item("pdf-original",r.original.busy()?t("载入中","Loading"):t("原版","Original"),paper(),()=>{if(!paper()&&!r.original.busy())r.paperView();else if(paper()&&r.original.pages()>1)r.openBook();}):null}
    </View>:null;
}
