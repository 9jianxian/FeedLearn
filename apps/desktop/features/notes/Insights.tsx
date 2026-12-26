import {signal,Text,View,Scroll} from "nsh";
import type {Study} from "../study/study";
import {Button,small,row,palette as c} from "../../Ui";
import {local as t} from "../i18n";

export function Insights(p:{s:Study;position?:ReturnType<typeof import("../selection").listPosition>;savedPage?:{():number;set:(n:number)=>void};visit?:(id:number)=>void;weak?:boolean;duplicates?:boolean;close:()=>void}){
  const s=p.s,kind=signal(p.duplicates?"files":p.weak?"weak":"history"),page=p.savedPage??signal(0);
  const data=signal<ReturnType<Study["insights"]>>([]);
  function load(which:string,n=0){if(n!==page())p.position?.reset();kind.set(which);page.set(n);data.set(s.insights(which,n));}
  load(kind(),page());
  const tabs=()=>!p.duplicates?[["history",t("足迹","History")],["weak",t("反复遗忘","Repeated misses")]]:[["files",t("相同资料","Sources")],["titles",t("同名章节","Titles")],["texts",t("相同正文","Text")]];
  const info=(date:string,n:number)=>kind()==="history"?date+"   "+Math.floor(n/60)+"′ "+n%60+"″":kind()==="weak"?date+t("   遗忘 ","   Forgot ")+n+t(" 次",""):
    (kind()==="titles"?date:"#"+date)+"  ·  "+n+t(" 处"," matches");
  return <View style={{flex:1,gap:8}}>
    {p.visit?null:<View style={{...row,flexWrap:"wrap",gap:5}}>
      <Button id="insight-close" label={t("返回","Back")} press={p.close}/>
      {tabs().map(([k,label])=><Button id={"insight-"+k} label={label} selected={kind()===k} press={()=>load(k)}/>)}
    </View>}
    {kind()!=="history"&&kind()!=="weak"?<Text style={small()}>{t("按已导入的内容比对，仅列出候选项，点开核对原文。","Compare imported content. Open a match to verify.")}</Text>:null}
    {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
    {!data().length?<Text style={small()}>{t("暂无匹配记录","No matches")}</Text>:null}
    <Scroll contentOffset={p.position?.start()} onScroll={p.position?.scroll} style={{flex:1}}>
      {data().slice(0,50).map(([id,key,n],i)=><View role="button" testID={"insight-item-"+i} onPress={()=>p.visit?p.visit(id):s.locate(id)}
        style={{paddingVertical:12,paddingLeft:16,marginLeft:6,gap:5,borderLeftWidth:2,borderColor:c().line,cursor:"pointer"}} hoverStyle={{backgroundColor:c().hover}}>
        <View style={{position:"absolute",left:-5,top:16,width:9,height:9,borderRadius:5,backgroundColor:kind()==="weak"?c().warning:c().accent}}/>
        <Text style={{...small(),fontVariant:"tabular-nums",numberOfLines:1,color:kind()==="weak"?c().warning:c().accent}}>{info(key,n)}</Text>
        <Text style={{fontSize:16,color:c().ink,numberOfLines:2}}>{s.byId().get(id)?.title}</Text>
        <Text style={{...small(),numberOfLines:1}}>{s.byId().get(id)?.name}</Text>
      </View>)}
    </Scroll>
    {page()||data().length>50?<View style={{...row,justifyContent:"space-between"}}>
      <Button id="insight-prev" label={t("上一页","Previous")} disabled={!page()} press={()=>load(kind(),page()-1)}/>
      <Text style={small()}>{page()+1}</Text>
      <Button id="insight-next" label={t("下一页","Next")} disabled={data().length<=50} press={()=>load(kind(),page()+1)}/>
    </View>:null}
  </View>;
}
