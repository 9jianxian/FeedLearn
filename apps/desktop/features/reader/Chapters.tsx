import {computed,keyboardFrame,List,safeArea,signal,Text,View,windowSize} from "nsh";
import {ReaderPopup} from "./ReaderPopup";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import type {createReader} from "../../reader";
import {Button,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";

export function Chapters(p:{r:ReturnType<typeof createReader>;selected?:()=>number;jump?:(index:number)=>void}){
  const r=p.r,open=signal(false),q=signal("");
  const index=p.selected??r.chapterIndex;
  const rows=computed(()=>open()?r.chapterList().map((card,i)=>({card,i})).filter(x=>
    (x.card.title+" "+x.card.trail).toLowerCase().includes(q().trim().toLowerCase())):[]);
  const show=()=>{q.set("");open.set(true);};
  const inset=()=>r.phone?keyboardFrame().height:0;
  const title=()=>t("目录","Contents");
  const offset=computed(()=>({y:q().trim()?0:Math.max(0,index()-2)*60}));
  const current=()=>index()+1+" / "+r.chapterList().length;
  return <View>
    {r.phone||windowSize().width<1020?
      <View testID="chapters" role="button" accessibilityLabel={title()+" "+current()} onPress={show}
        style={{...row,justifyContent:"center",height:r.phone?48:36,minWidth:r.phone?48:36,cursor:"pointer",borderRadius:8}}
        pressedStyle={{backgroundColor:c().control}} hoverStyle={{backgroundColor:c().hover}}>
        <Icon name="contents" size={20} color={c().ink}/>
      </View>:<Button id="chapters" label={title()} press={show}/>}

    {open()?<ReaderPopup phone={r.phone} label={title()} close={()=>open.set(false)}>
      <View style={{width:"100%",maxWidth:600,height:Math.min(640,windowSize().height*0.76,Math.max(154,windowSize().height-inset()-safeArea().top-16)),backgroundColor:c().surface,borderRadius:16,padding:16,paddingBottom:r.phone?safeArea().bottom+12:16,gap:12}}>
        <View style={row}>
          <Text style={{fontSize:17,fontWeight:"600",flex:1,color:c().ink,numberOfLines:1}}>{r.current()?.name.split(/[\\/]/).pop()}</Text>
          <Text style={{...small(),fontVariant:"tabular-nums"}}>{current()}</Text>
          {!r.phone?<Button id="toc-close" label={t("关闭","Close")} press={()=>open.set(false)}/>:null}
        </View>
        <Input testID="toc-query" value={q()} placeholder={t("搜索章节","Find chapter")} onChange={e=>q.set(e.value)} style={{height:40,paddingHorizontal:10,color:c().ink,backgroundColor:c().control,borderRadius:6}}/>
        {rows().length?<List testID="toc-list" each={rows()} keyExtractor={x=>String(x.card.id)} contentOffset={offset()} estimatedItemSize={60} style={{flex:1}}>
          {x=><View role="button" testID={"toc-"+x().i} onPress={()=>{open.set(false);if(p.jump)p.jump(x().i);else if(x().i!==index())r.chapter(x().i-index());}}
            accessibilityState={{selected:x().i===index()}} hoverStyle={{backgroundColor:c().hover}}
            style={{...row,height:60,cursor:"pointer",gap:4,backgroundColor:x().i===index()?c().tint:c().surface,borderBottomWidth:1,borderColor:c().line}}>
            <View style={{width:3,height:32,borderRadius:2,backgroundColor:x().i===index()?c().accent:"transparent"}}/>
            <Text style={{...small(),fontVariant:"tabular-nums",width:44,textAlign:"center"}}>{x().i+1}</Text>
            <View style={{flex:1,gap:4,paddingRight:8}}>
              {x().card.trail?<Text style={{...small(),numberOfLines:1}}>{x().card.trail}</Text>:null}
              <Text style={{fontSize:15,lineHeight:22,fontWeight:x().i===index()?"600":"400",color:x().i===index()?c().accent:c().ink,numberOfLines:x().card.trail?1:2}}>{x().card.title}</Text>
            </View>
          </View>}
        </List>:<View style={{flex:1,justifyContent:"center",alignItems:"center",gap:12}}>
          <Text style={small()}>{t("没有匹配的章节","No matching chapters")}</Text>
          <Button id="toc-reset" label={t("显示全部章节","Show all chapters")} press={()=>q.set("")}/>
        </View>}
        {r.phone?<View style={{...row,justifyContent:"space-between",minHeight:44}}>
          <Text style={{...small(),flex:1,numberOfLines:1}}>{r.readingTitle()}</Text>
          <Button id="toc-resume" label={t("继续阅读","Resume")} press={()=>open.set(false)}/>
        </View>:null}
      </View>
    </ReaderPopup>:null}
  </View>;
}
