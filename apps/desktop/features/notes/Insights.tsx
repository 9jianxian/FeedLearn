import {signal,Text,View,Scroll} from "nsh";
import type {Study} from "../study/study";
import {BarTab} from "../BarControls";
import {Icon} from "../../Art";
import {clickable,Button,small,row,palette as c,focusRing} from "../../Ui";
import {local as t} from "../i18n";

export function Insights(p:{s:Study;position?:ReturnType<typeof import("../selection").listPosition>;savedPage?:{():number;set:(n:number)=>void};visit?:(id:number)=>void;weak?:boolean;duplicates?:boolean;phone?:boolean;close?:()=>void}){
  const s=p.s,kind=signal(p.duplicates?"files":p.weak?"weak":"history"),page=p.savedPage??signal(0);
  const data=signal<ReturnType<Study["insights"]>>([]);
  function load(which:string,n=0){if(n!==page())p.position?.reset();kind.set(which);page.set(n);data.set(s.insights(which,n));}
  load(kind(),page());
  const tabs=()=>!p.duplicates?[["history",t("足迹","History")],["weak",t("反复遗忘","Repeated misses")]]:[["files",t("相同资料","Sources")],["titles",t("同名章节","Titles")],["texts",t("相同正文","Text")]];
  const info=(date:string,n:number)=>kind()==="history"?date+"   "+Math.floor(n/60)+"′ "+n%60+"″":kind()==="weak"?date+t("   遗忘 ","   Forgot ")+n+t(" 次",""):
    (kind()==="titles"?date:"#"+date)+"  ·  "+n+t(" 处"," matches");
  return <View style={{flex:1,gap:8}}>
    {p.visit?null:<View style={{...row,flexWrap:"wrap",gap:5}}>
      {p.close?<Button quiet id="insight-close" label={t("返回","Back")} press={p.close}/>:null}
      {tabs().map(([k,label])=><BarTab stretch={p.phone} id={"insight-"+k} label={label} selected={kind()===k} press={()=>load(k)}/>)}
    </View>}
    {kind()!=="history"&&kind()!=="weak"?<Text style={small()}>{t("按已导入的内容比对，仅列出候选项，点开核对原文。","Compare imported content. Open a match to verify.")}</Text>:null}
    {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
    {!data().length?<Text style={small()}>{t("暂无匹配记录","No matches")}</Text>:null}
    <Scroll contentOffset={p.position?.start()} onScroll={p.position?.scroll} style={{flex:1}}>
      {data().slice(0,50).map(([id,key,n],i)=>p.visit?<View>
        {!i||data()[i-1][1]!==key?<Text style={{...small(),fontWeight:"600",marginTop:i?16:4,marginBottom:5,paddingLeft:8,color:c().body}}>{key}</Text>:null}
        <View role="button" testID={"insight-item-"+i} focusVisibleStyle={focusRing()} onPress={()=>p.visit?.(id)}
          style={{...row,paddingVertical:10,paddingHorizontal:8,borderRadius:8,...clickable}} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().tint}}>
          <View style={{flex:1,gap:5}}>
            <Text style={{fontSize:15,color:c().ink,numberOfLines:2}}>{s.byId().get(id)?.title}</Text>
            <Text style={{...small(),numberOfLines:1}}>{s.byId().get(id)?.name}</Text>
          </View>
          {n>0?<Text style={{...small(),fontVariant:"tabular-nums"}}>{Math.floor(n/60)+":"+String(n%60).padStart(2,"0")}</Text>:null}
          <Icon name="right" color={c().muted} size={14}/>
        </View>
      </View>:<View role="button" testID={"insight-item-"+i} onPress={()=>s.locate(id)}
        style={{paddingVertical:12,paddingLeft:16,marginLeft:6,gap:5,borderRadius:8,borderLeftWidth:2,borderColor:c().line,...clickable}} hoverStyle={{backgroundColor:c().hover}}>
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
