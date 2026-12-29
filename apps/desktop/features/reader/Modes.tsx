import {Text,View,windowSize,fontScale} from "nsh";
import {focusRing,inlineRow as row,palette as c} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t} from "../i18n";

// On narrow or scaled displays retain the full-width row above the thumb controls.
export function headerModes(r:ReturnType<typeof createReader>){
  const pdf=/\.pdf$/i.test(r.current()?.name??"");
  const multiple=r.chapterList().length>1;
  return !r.current()?.rss&&(multiple||pdf)&&windowSize().width/Math.max(1,fontScale())>=(pdf&&multiple?420:360);
}

export function Modes(p:{r:ReturnType<typeof createReader>;onSection?:()=>void}){
  const r=p.r, paper=()=>!!r.original.url(),pdf=()=>/\.pdf$/i.test(r.current()?.name??"");
  function item(id:string,label:string,active:boolean,press?:()=>void){
    return <View testID={id} role="button" accessibilityLabel={label} accessibilityState={{selected:active}} focusVisibleStyle={focusRing()}
      onPress={press} hoverStyle={press?{backgroundColor:c().hover}:undefined} pressedStyle={press?{opacity:0.72}:undefined}
      style={{height:r.phone?44:32,borderRadius:4,paddingHorizontal:r.phone?12:10,justifyContent:"center",cursor:press?"pointer":"default"}}>
      <Text style={{color:active?c().accent:c().muted,fontSize:r.phone?15:13,fontWeight:active?"600":"400"}}>{label}</Text>
      {active?<View style={{position:"absolute",left:10,right:10,bottom:0,height:2,borderRadius:1,backgroundColor:c().accent}}/>:null}
    </View>;
  }
  if(p.onSection)return <View style={{...row,gap:4,alignSelf:"center"}}>
    {item("book-section",t("本节","Section"),false,p.onSection)}
    {item("book-document",t("全文","Full text"),true)}
  </View>;
  return !r.current()?.rss&&(pdf()||r.chapterList().length>1)?
    <View style={{...row,gap:4,alignSelf:"center"}}>
      {item(paper()?"pdf-text":"mode-section",t("本节","Section"),!paper(),r.sectionView)}
      {r.chapterList().length>1?item("continuous",t("全文","Full text"),false,()=>{if(paper())r.sectionView();r.openBook();}):null}
      {pdf()?item("pdf-original",r.original.busy()?t("载入中","Loading"):t("原版","Original"),paper(),()=>{if(!paper()&&!r.original.busy())r.paperView();else if(paper()&&r.original.pages()>1)r.openBook();}):null}
    </View>:null;
}
