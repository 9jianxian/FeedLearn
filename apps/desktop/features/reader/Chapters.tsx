import {computed,List,safeArea,signal,Text,View,windowSize} from "nsh";
import {Dialog,Input} from "nsh/base";
import type {createReader} from "../../reader";
import {Button,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";

export function Chapters(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,open=signal(false),q=signal("");
  const rows=computed(()=>open()?r.chapterList().map((card,i)=>({card,i})).filter(x=>
    (x.card.title+" "+x.card.trail).toLowerCase().includes(q().trim().toLowerCase())):[]);
  return <View>
    <Button id="chapters" label={windowSize().width<1020?"☰":t("目录","Contents")} press={()=>{q.set("");open.set(true);}}/>
    <Dialog open={open()} onOpenChange={e=>open.set(e.open)} style={{alignItems:"center",justifyContent:r.phone?"flex-end":"center",padding:r.phone?0:20}} backdropStyle={{backgroundColor:c().dim}}>
      <View style={{width:"100%",maxWidth:620,height:Math.min(600,windowSize().height*0.72),backgroundColor:c().surface,borderRadius:14,padding:18,paddingBottom:r.phone?safeArea().bottom+16:18,gap:12}}>
        <View style={row}>
          <Text style={{fontSize:17,fontWeight:"600",flex:1,color:c().ink,numberOfLines:1}}>{r.current()?.name}</Text>
          <Button id="toc-close" label={t("关闭","Close")} press={()=>open.set(false)}/>
        </View>
        <Input testID="toc-query" value={q()} placeholder={t("搜索章节","Find chapter")} onChange={e=>q.set(e.value)} style={{height:40,paddingHorizontal:10,color:c().ink,backgroundColor:c().control,borderRadius:6}}/>
        <List each={rows()} estimatedItemSize={54} style={{flex:1}}>
          {x=><View role="button" testID={"toc-"+x().i} onPress={()=>{open.set(false);if(x().i!==r.chapterIndex())r.chapter(x().i-r.chapterIndex());}}
            style={{...row,height:54,cursor:"pointer",backgroundColor:x().i===r.chapterIndex()?c().tint:c().surface,borderBottomWidth:1,borderColor:c().line}}>
            <Text style={{...small(),fontVariant:"tabular-nums",width:44,textAlign:"center"}}>{x().i+1}</Text>
            <Text style={{fontSize:15,color:x().i===r.chapterIndex()?c().accent:c().ink,flex:1,numberOfLines:2}}>{x().card.title}</Text>
          </View>}
        </List>
      </View>
    </Dialog>
  </View>;
}
