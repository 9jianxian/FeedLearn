import {colorScheme,Text,View} from "nsh";
import {palette as c,small} from "../desktop/Ui";
import {tr} from "../desktop/features/i18n";
import {minSize,maxSize,defaults} from "../desktop/features/settings/appearance";
import {Action,Segment,Segments,row,Tray} from "./MobileUi";
import {t,type Props} from "./reader";

import {ReadingExtras} from "../desktop/features/settings/ReadingExtras";
function SizePicker(props:Props){
  const p=props.p;
  const a=p.r.appearance;
  return <Segments>
    {[15,17,19,21].map(size=><Segment id={"font-"+size} active={a.value().size===size}
      label={String(size)} press={()=>void a.change({size})}/>)}
  </Segments>;
}

export function Typography(props:Props){
  const p=props.p;
  const a=p.r.appearance;
  const size=()=>a.value().size;
  return <View style={{gap:12}}>
    <View style={{padding:16,borderRadius:12,borderWidth:1,borderColor:c().line,backgroundColor:a.background()}}>
      <Text style={{...a.type(false),color:c().ink}}>{t("合上笔记，用自己的话讲一遍。","Close your notes and explain it in your own words.")}</Text>
    </View>
    <View style={{...row,gap:8}}>
      <Text style={{...small(),flex:1}}>{tr("字号")+"  "+size()}</Text>
      <Action id="size-less" label={tr("小 A")} disabled={size()<=minSize||a.busy()} press={()=>void a.change({size:size()-1})}/>
      <Action id="size-more" label={tr("大 A")} disabled={size()>=maxSize||a.busy()} press={()=>void a.change({size:size()+1})}/>
    </View>
    <SizePicker p={p}/>
    {(["spacing","paper"] as const).map(field=><View style={{...row,gap:4}}>
      <Text style={{...small(),width:44}}>{field==="spacing"?tr("行距"):tr("底色")}</Text>
      {(field==="spacing"?["紧凑","标准","宽松"] as const:colorScheme()!=="dark"?["白纸","暖砂","浅绿"] as const:["墨灰","深棕","松绿"] as const).map((label,index)=>
        <Action id={field+"-"+index} expand label={tr(label)} active={a.value()[field]===index} press={()=>void a.change({[field]:index})}/>)}
    </View>)}
    <View style={{...row,flexWrap:"wrap",justifyContent:"space-between"}}>
      {(["size","spacing","paper"] as const).map((key,i)=>
        <Action id={key+"-reset"} label={t(["重置字号","重置行距","重置底色"][i],["Reset size","Reset gap","Reset tint"][i])}
          press={()=>void a.change({[key]:defaults[key]})}/>)}
    </View>
    <ReadingExtras r={p.r} action={Action}/>
    <View style={{...row,gap:4}}>
      <Text style={{...small(),width:112}}>{t("浮窗位置","Tools")}</Text>
      {[false,true].map(right=><Action expand id={right?"dock-right":"dock-left"} active={p.dock.anchor().right===right}
        label={right?t("靠右","Right"):t("靠左","Left")} press={()=>p.dock.snap(right,p.dock.anchor().fraction)}/>)}
    </View>
    {a.error()?<Text style={{...small(),color:c().danger}}>{a.error()}</Text>:null}
  </View>;
}

export function FontChoices(props:Props){
  const p=props.p;
  return <Tray p={p} kind="font" title={t("阅读排版","Typography")}><Typography p={p}/></Tray>;
}
