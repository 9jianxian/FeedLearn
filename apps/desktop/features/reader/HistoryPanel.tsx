import {computed,keyboardFrame,safeArea,Scroll,Text,View,windowSize} from "nsh";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import {readDate as stamp,shortPath,distinguishingParents} from "../presentation";
import {clickable,Button,HintView,focusRing,IconButton,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";
import {Insights} from "../notes/Insights";
import {ReaderPopup} from "./ReaderPopup";
import type {Card,createReader} from "../../reader";

export function HistoryPanel(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,x=r.paths,state=x.state();
  const {filter,historyDays,recentOnly,limit,page,expanded,scroll}=state;
  const close=()=>{if(x.screen()==="history")x.open("");};
  const phone=r.phone;
  const space=()=>windowSize().height-safeArea().top-Math.max(safeArea().bottom,keyboardFrame().height);
  const tight=()=>phone&&space()<430;
  const byId=computed(()=>new Map(r.cards().map(card=>[card.id,card])));
  const history=computed(()=>{
    const cards=recentOnly()?r.activity.visits().map(id=>byId().get(id)).filter((v):v is Card=>!!v):
      r.cards().filter(c=>c.lastRead!==null&&!c.dismissed).sort((a,b)=>(b.lastRead??0)-(a.lastRead??0));
    const term=filter().trim().toLowerCase();
    return term?cards.filter(v=>(v.title+" "+v.name+" "+v.trail).toLowerCase().includes(term)):cards;
  });
  const groups=computed(()=>{
    const map=new Map<string,Card[]>();
    for(const card of history()){
      const list=map.get(card.name);
      if(list)list.push(card);else map.set(card.name,[card]);
    }
    return [...map.entries()];
  });
  const jump=(card:Card)=>r.openFromTools(card,"history");
  function start(list:Card[]){
    if(!phone&&r.study.opened())r.study.close();
    close();
    r.readSet(list,false);
  }
  function reset(n=0){
    page.set(n);limit.set(8);expanded.set("");scroll.reset();state.datePage.set(0);state.dates.reset();
  }
  const tab=(id:string,label:string,day:boolean,visits=false)=>{
    const active=()=>historyDays()===day&&recentOnly()===visits;
    return <View role="tab" testID={id} accessibilityLabel={label} accessibilityState={{selected:active()}}
      onPress={()=>{if(!active()){historyDays.set(day);recentOnly.set(visits);reset();}}}
      focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
      style={{height:phone?44:38,flex:phone?1:undefined,paddingHorizontal:phone?2:6,justifyContent:"center",alignItems:"center",...clickable,
        borderBottomWidth:2,borderColor:active()?c().accent:"transparent"}}>
      <Text style={{fontSize:14,fontWeight:active()?"600":"400",color:active()?c().accent:c().body}}>{label}</Text>
    </View>;
  };
  const parents=computed(()=>distinguishingParents(groups().filter(([,list])=>!list[0].rss).map(([name])=>name)));
  const showTrail=(card:Card)=>!!card.trail&&card.trail!==card.title&&card.trail!==card.name.split("/").pop()?.replace(/\.[^.]+$/,"");
  const line=(id:string,card:Card,group=false)=><HintView testID={id} role="button" hint={phone?undefined:(card.name+" · "+card.title)} onPress={()=>jump(card)} accessibilityLabel={card.title}
    focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().tint}}
    style={{...row,borderRadius:8,backgroundColor:r.recentlyOpened()===card.id?c().tint:"transparent",minHeight:phone?54:46,...clickable,paddingVertical:9,paddingHorizontal:10}}>
    <View style={{flex:1,gap:4}}>
      <Text style={{color:c().ink,fontSize:15,lineHeight:21,numberOfLines:2}}>{card.title}</Text>
      {!group||showTrail(card)?<Text style={{...small(),numberOfLines:1}}>{group?card.trail:shortPath(card.name,phone?21:48)}</Text>:null}
    </View>
    {!recentOnly()?<Text style={{...small(),fontVariant:"tabular-nums"}}>{stamp(card.lastRead)}</Text>:null}
    <Icon name="right" size={14} color={c().muted}/>
  </HintView>;
  const title=t("阅读历史","Reading history");
  const pages=()=>Math.ceil(groups().length/15);
  const dates=()=>historyDays()&&!filter().trim();
  const panelHeight=()=>phone?Math.min(windowSize().height*.82,Math.max(160,space()-38),560):Math.min(490,space()*.82);
  return <ReaderPopup phone={phone} label={title} panelHeight={panelHeight()} close={close}>
    <View testID="reading-tools" style={{width:"100%",maxWidth:620,height:panelHeight(),
      borderRadius:phone?0:16,backgroundColor:c().surface,paddingHorizontal:phone?16:22,paddingTop:tight()?0:phone?4:16,paddingBottom:phone?Math.max(8,safeArea().bottom):16,gap:tight()?4:10}}>
      {!tight()?<View style={row}>
        <Text style={{fontSize:20,fontWeight:"600",color:c().ink,flex:1}}>{title}</Text>
        {filter().trim()&&history().length>1?<Button quiet id="history-play" label={t("连读这几张","Read matches")} press={()=>start(history())}/>:null}
        <IconButton id="paths-close" icon="close" label={t("关闭","Close")} press={close}/>
      </View>:null}
      <View focusWithinStyle={{outlineColor:c().strongBorder,outlineWidth:1}} style={{...row,borderRadius:10,backgroundColor:c().raised,paddingHorizontal:12}}>
        <Icon name="search" size={17} color={c().muted}/>
        <Input testID="path-filter" value={filter()} onChange={e=>{if(e.value!==filter()){filter.set(e.value);reset();}}}
          placeholder={t("搜索标题、章节或资料名","Search titles, sections or sources")} style={{flex:1,fontSize:15,height:44,color:c().ink,placeholderColor:c().muted,backgroundColor:"transparent"}}/>
        {filter()?<IconButton id="history-clear-query" icon="close" label={t("清除关键词","Clear query")} press={()=>{filter.set("");reset();}}/>:null}
      </View>
      <View style={{...row,gap:phone?4:18,borderBottomWidth:1,borderColor:c().line}}>
        {tab("history-by-book",t("按资料","By source"),false)}
        {tab("shelf-insights",t("按日期","By day"),true)}
        {tab("shelf-visits",t("最近浏览","Recent"),false,true)}
      </View>
      {dates()?<Insights s={r.study} position={state.dates} savedPage={state.datePage}
        visit={id=>{const card=byId().get(id);if(card)jump(card);}}/>:
        !history().length?<View style={{flex:1,alignItems:"center",justifyContent:"center",gap:10}}>
          <Icon name="history" size={24} color={c().muted}/>
          <Text style={small()}>{filter().trim()?t("没有匹配记录","No matching history"):recentOnly()?t("还没有浏览记录","No recent cards"):t("还没有打开过正文","No reading history yet")}</Text>
        </View>:<Scroll contentOffset={scroll.start()} onScroll={scroll.scroll} style={{flex:1}}>
          {recentOnly()||historyDays()?<View>
            {history().slice(0,limit()).map((v,i)=>line("visit-"+i,v))}
            {history().length>limit()?<Button quiet id="more-visits" label={t("展开更多","More")} press={()=>limit.set(limit()+16)}/>:null}
          </View>:<View>
            {groups().slice(page()*15,page()*15+15).map(([key,list],i)=><View>
              <HintView testID={"history-group-"+i} hint={phone?undefined:(key)} accessibilityLabel={key} accessibilityState={{expanded:expanded()===key}}
                role="button" focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().tint}}
                onPress={()=>{limit.set(8);expanded.set(expanded()===key?"":key);}}
                style={{...row,...clickable,paddingHorizontal:10,paddingVertical:12,borderRadius:10,gap:12,backgroundColor:expanded()===key?c().raised:"transparent"}}>
                <Icon name={list[0].rss?"rss":"book"} size={18} color={c().muted}/>
                <View style={{flex:1,gap:5}}>
                  <Text style={{fontSize:15,fontWeight:"600",color:c().ink,numberOfLines:1}}>{list[0].rss?key:key.split("/").pop()}</Text>
                  {expanded()!==key||!list[0].rss&&key.includes("/")?<Text style={{...small(),numberOfLines:1}}>{expanded()===key?shortPath(key.slice(0,key.lastIndexOf("/")),phone?24:52):[shortPath(parents().get(key)??"",phone?20:40),list[0].title].filter(Boolean).join(" · ")}</Text>:null}
                </View>
                <Text style={small()}>{list.length+t(" 张"," cards")}</Text>
                <Icon name={expanded()===key?"down":"right"} size={15} color={c().muted}/>
              </HintView>
              {expanded()===key?<View style={{marginLeft:18,paddingLeft:8,borderLeftWidth:1,borderColor:c().line,marginVertical:6}}>
                {list.slice(0,limit()).map((card,j)=>line("history-entry-"+j,card,true))}
                {list.length>limit()?<Button quiet id="more-history" label={t("展开更多","More")} press={()=>limit.set(limit()+20)}/>:null}
              </View>:null}
            </View>)}
            {pages()>1?<View style={{...row,justifyContent:"space-between"}}>
              <Button quiet id="history-prev" disabled={!page()} label={t("上一页","Previous")} press={()=>reset(page()-1)}/>
              <Text style={small()}>{page()+1+" / "+pages()}</Text>
              <Button quiet id="history-next" disabled={page()+1>=pages()} label={t("下一页","Next")} press={()=>reset(page()+1)}/>
            </View>:null}
          </View>}
        </Scroll>}
    </View>
  </ReaderPopup>;
}
