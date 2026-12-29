import {computed,keyboardFrame,List,safeArea,signal,Text,View,windowSize,type ListRef} from "nsh";
import {ReaderPopup} from "./ReaderPopup";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import type {Card,createReader} from "../../reader";
import {clickable,Button,IconButton,HintView,feedback,focusRing,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";

export function chapterContext(file:string,title:string,trail:string){
  const stem=file.replace(/\.[^.]+$/,"");
  return trail.split(" / ").filter((part,i,a)=>part&&part!==file&&part!==stem&&part!==title&&part!==a[i-1]).join("  ›  ");
}

// Preserve the author's numbering, even when only some headings are numbered.
export function chapterTitles(cards:Pick<Card,"title"|"name">[]){
  const numbered=/^\s*(?:[\d０-９]|[（(【\[]\s*[\d０-９一二三四五六七八九十百]+|第\s*[\d０-９一二三四五六七八九十百]+|[一二三四五六七八九十百]+[、.．\s]|[IVXLCDM]+[.、\s]|(?:chapter|part|section)\s+\d)/i;
  const addIndex=cards.length>1&&/\.(md|markdown)$/i.test(cards[0].name)&&!cards.some(v=>numbered.test(v.title));
  return (i:number)=>cards[i]?(addIndex?(i+1)+t("、",". "):"")+cards[i].title:"";
}

export function Chapters(p:{outline?:Card[];r:ReturnType<typeof createReader>;shelf?:{cards:Card[];close:()=>void};selected?:()=>number;jump?:(index:number)=>void}){
  const r=p.r,open=signal(!!p.shelf),q=signal("");
  const cards=()=>p.outline??p.shelf?.cards??r.chapterList();
  const dismiss=()=>{open.set(false);p.shelf?.close();};
  const index=p.selected??r.chapterIndex;
  const heading=computed(()=>p.outline?(i:number)=>cards()[i]?.title??"":chapterTitles(cards()));
  const rows=computed(()=>open()?cards().map((card,i)=>({card,i})).filter(x=>
    (heading()(x.i)+" "+x.card.trail).toLowerCase().includes(q().trim().toLowerCase())):[]);
  const file=()=>(p.shelf?.cards[0]??r.current())?.name.split(/[\\/]/).pop()??"";
  const show=()=>{q.set("");open.set(true);};
  const inset=()=>r.phone?keyboardFrame().height:0;
  const height=()=>Math.min(640,windowSize().height*0.76,Math.max(154,windowSize().height-inset()-safeArea().top-16),(r.phone?198:136)+Math.max(2,cards().length)*60);
  const title=()=>t("目录","Contents");
  const offset=computed(()=>({y:q().trim()?0:Math.max(0,index()-2)*60}));
  const current=()=>index()+1+" / "+cards().length;
  let list:ListRef|undefined;
  function locate(){
    q.set("");
    list?.scrollToIndex({index:Math.max(0,index()-2),animated:false});
  }
  return <View>
      {!p.shelf?<HintView testID={p.jump?"book-chapters":"chapters"} focusVisibleStyle={focusRing()} hint={title()+" · "+current()} role="button" accessibilityLabel={title()+" "+current()} onPress={show}
        style={{...row,...feedback,justifyContent:"center",height:r.phone?46:34,minWidth:r.phone?46:36,...clickable,borderRadius:6,gap:7,paddingHorizontal:p.jump&&!r.phone?11:6}}
        pressedStyle={{backgroundColor:c().control}} hoverStyle={{backgroundColor:c().hover}}>
        {r.phone||p.jump?<Icon name="contents" size={17} color={c().body}/>:null}
        {!r.phone||p.jump&&windowSize().width>=360?<Text style={{fontSize:14,color:c().body}}>{title()}</Text>:null}
      </HintView>:null}

    {open()?<ReaderPopup phone={r.phone} label={title()} panelHeight={height()} close={dismiss}>
      <View style={{width:"100%",maxWidth:560,height:height(),backgroundColor:c().surface,borderRadius:16,padding:16,paddingBottom:r.phone?safeArea().bottom+12:16,gap:12}}>
        <View style={row}>
          <Text style={{fontSize:17,fontWeight:"600",flex:1,color:c().ink,numberOfLines:1}}>{file()}</Text>
          <Text style={{...small(),fontVariant:"tabular-nums"}}>{current()}</Text>
          {p.shelf?<IconButton id="toc-locate" icon="locate" label={t("定位当前章节","Locate chapter")} press={locate}/>:null}
          {!r.phone?<IconButton id="toc-close" icon="close" label={t("关闭","Close")} press={dismiss}/>:null}
        </View>
        <Input testID="toc-query" value={q()} placeholder={t("搜索章节","Find chapter")} onChange={e=>q.set(e.value)} style={{height:40,paddingHorizontal:12,color:c().ink,backgroundColor:c().raised,borderRadius:8,borderWidth:1,borderColor:c().line,placeholderColor:c().muted}}/>
        {rows().length?<List ref={node=>{list=node;}} testID="toc-list" each={rows()} keyExtractor={x=>String(x.card.id)} contentOffset={offset()} estimatedItemSize={60} style={{flex:1}}>
          {x=>{
            const path=computed(()=>chapterContext(file(),x().card.title,x().card.trail));
            return <View role="button" testID={(p.shelf?"shelf-chapter-":"toc-")+x().i} onPress={()=>{dismiss();if(p.jump)p.jump(x().i);else if(x().i!==index())r.chapter(x().i-index());}}
            accessibilityState={{selected:x().i===index()}} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.78}} hoverStyle={{backgroundColor:c().hover}}
            style={{...row,...feedback,height:58,marginVertical:1,...clickable,gap:4,backgroundColor:x().i===index()?c().tint:c().surface,
              borderBottomWidth:r.phone?0:1,borderColor:c().line,borderRadius:x().i===index()?6:0}}>
            <View style={{width:3,height:22,borderRadius:2,backgroundColor:x().i===index()?c().accent:"transparent"}}/>

            <View style={{flex:1,gap:4,paddingHorizontal:10}}>
              {path()?<Text style={{...small(),numberOfLines:1}}>{path()}</Text>:null}
              <Text style={{fontSize:15,lineHeight:22,fontWeight:x().i===index()?"600":"400",color:x().i===index()?c().accent:c().ink,numberOfLines:path()?1:2}}>{heading()(x().i)}</Text>
            </View>
          </View>;
          }}
        </List>:<View style={{flex:1,justifyContent:"center",alignItems:"center",gap:12}}>
          <Text style={small()}>{t("没有匹配的章节","No matching chapters")}</Text>
          <Button id="toc-reset" label={t("显示全部章节","Show all chapters")} press={()=>q.set("")}/>
        </View>}
        {r.phone?<View style={{...row,justifyContent:"space-between",minHeight:44}}>
          <Text style={{...small(),flex:1,numberOfLines:1}}>{p.selected?heading()(index()):r.readingTitle()}</Text>
          <Button id="toc-resume" label={p.shelf?t("关闭","Close"):t("继续阅读","Resume")} press={dismiss}/>
        </View>:null}
      </View>
    </ReaderPopup>:null}
  </View>;
}
