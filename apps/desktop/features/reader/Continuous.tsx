import { cleanup,computed,Keyboard,Image,List,Scroll,signal,Text,View,safeArea,keyboardFrame,windowSize,type ListRef } from "nsh";
import { Dialog,Input } from "nsh/base";
import type {createReader} from "../../reader";
import { Button,inlineRow as row,small,palette as c } from "../../Ui";
import {local as t} from "../i18n";
import {Chapters} from "./Chapters";
import {NoteText} from "./NoteText";
import {displayExcerpt} from "./rounds";

// The stream has its own cursor. Never navigate the underlying reading round.
export function Continuous(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,original=r.original,physical=!!original.url(),chapters=r.chapterList();
  const total=physical?original.pages():chapters.length;
  const initial=physical?original.physical()-1:Math.max(0,r.chapterIndex());
  const pages=Array.from({length:total},(_,i)=>i);
  const at=signal(initial),number=signal(""),zoom=signal(1),fit=signal(false);
  const cache=physical?original.pageCache():null;
  const name=r.current()?.name??"",markdown=/\.(md|markdown)$/i.test(name);
  const pageOf=(index:number)=>Number(/^PDF · 第 (\d+)/.exec(chapters[index]?.trail??"")?.[1]??1)-1;
  const chapter=computed(()=>{
    if(!physical)return at();
    let selected=0;
    for(let i=0;i<chapters.length&&pageOf(i)<=at();i++)selected=i;
    return selected;
  });
  let list:ListRef|undefined,field:{blur():void}|undefined;
  const bounds=signal({width:Math.max(100,windowSize().width-32),height:windowSize().height-140});
  const scale=(value:number)=>zoom.set(Math.min(4,Math.max(1,value)));
  function jump(i:number){
    if(!Number.isInteger(i)||i<0||i>=total)return;
    field?.blur();
    if(r.phone)setTimeout(()=>Keyboard.dismiss(),60);
    number.set("");at.set(i);cache?.show(i+1,i+1);
    list?.scrollToIndex({index:i,animated:false,viewPosition:0});
  }
  // The Android dialog host already positions its content below the status bar.
  const height=()=>r.phone?Math.max(156,windowSize().height-safeArea().top-Math.max(12,safeArea().bottom,keyboardFrame().height)):windowSize().height;
  const close=r.closeBook;
  cache?.show(initial+1,initial+1);
  cleanup(()=>cache?.dispose());
  return <Dialog open={r.continuous()} onOpenChange={e=>{if(!e.open)close();}}
    style={{alignItems:"center",justifyContent:"center"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="book" style={{width:Math.min(windowSize().width-safeArea().left-safeArea().right,1100),height:height(),backgroundColor:r.appearance.background(),
      paddingTop:6,paddingBottom:6}}>
      <View style={{...row,paddingHorizontal:14,height:44,gap:8}}>
        <Text style={{flex:1,color:c().ink,fontSize:15,fontWeight:"600",numberOfLines:1}}>{name.split(/[\\/]/).pop()}</Text>
        {physical?<Button id="book-fit" label={fit()?t("适宽","Fit width"):t("整页","Fit page")} press={()=>{fit.set(!fit());scale(1);}}/>:null}
        <Text style={{...small(),fontVariant:"tabular-nums"}}>{at()+1+" / "+total}</Text>
      </View>
      <View style={{flex:1,overflow:"hidden"}} onLayout={e=>bounds.set(e.bounds.size)}
        onWheel={e=>{if(physical&&e.modifiers.control)scale(zoom()*(e.delta.y>0?0.85:1.18));}}
        onPinch={e=>{if(physical)scale(zoom()*(1+e.delta));}}>
        <List testID="book-list" ref={node=>{list=node;}} each={pages} keyExtractor={i=>String(i)} style={{flex:1}}
          estimatedItemSize={physical?Math.round(bounds().width/original.aspectRatio())+12:360}
          initialScrollIndex={initial} viewabilityConfig={physical?{viewAreaCoverageThreshold:0.34}:undefined} onViewableItemsChange={e=>{
            const items=e.viewableItems.map(v=>v.index);
            if(!items.length)return;
            at.set(Math.min(...items));cache?.show(at()+1,Math.max(...items)+1);
          }}>
          {index=>{
            const n=()=>index()+1;
            const img=()=>cache?.images().get(n());
            const ratio=()=>img()?.ratio??original.aspectRatio();
            const width=()=>Math.max(1,(fit()?Math.min(bounds().width,(bounds().height-12)*ratio()):bounds().width)*zoom());
            const card=()=>chapters[index()];
            const body=computed(()=>physical?"":r.sectionText(card().id));
            return physical?<View style={{alignItems:"center",height:width()/ratio()+12,paddingBottom:12}}>
              <Scroll horizontal style={{width:"100%",flex:1}}>
                <View style={{width:Math.max(width(),bounds().width),alignItems:"center",justifyContent:"center"}} onPress={e=>{if(e.clickCount===2)scale(zoom()>1?1:2);}}>
                  {img()?<Image testID={"book-image-"+n()} src={img()!.url} style={{width:width(),height:width()/ratio()}}/>:
                    <Text style={small()}>{cache?.failed().has(n())?t("无法显示第 "+n()+" 页","Cannot render page "+n()):String(n())}</Text>}
                </View>
              </Scroll>
            </View>:<View style={{width:"100%",maxWidth:800,alignSelf:"center",paddingHorizontal:r.phone?18:32,paddingTop:24,paddingBottom:26,
              borderTopWidth:index()?1:0,borderColor:c().line,gap:14}}>
              <Text style={{...small(),color:index()===initial?c().accent:c().muted,numberOfLines:1}}>{n()+"   "+card().trail}</Text>
              <Text style={{fontSize:22,lineHeight:31,fontWeight:"600",color:c().ink,userSelect:"text"}}>{card().title}</Text>
              {markdown&&/!\[|<img\b|\x60{3}mermaid/i.test(body())?<View style={{...row}}>
                <Button id={"book-rich-"+index()} label={t("查看本节图文","Open illustrated section")} press={()=>{r.continuous.set(false);if(index()!==r.chapterIndex())r.jumpChapter(card());}}/>
              </View>:null}
              {markdown?<NoteText openWeb={r.openWeb} markdown={displayExcerpt(body(),card().title)}
                styles={{root:{...r.appearance.type(false),color:c().body},paragraph:r.appearance.paragraph(10)}}/>:
                <Text style={{...r.appearance.type(false),color:c().body,userSelect:"text"}}>{body()}</Text>}
            </View>;
          }}
        </List>
      </View>
      <View style={{...row,gap:6,paddingHorizontal:10,minHeight:48,borderTopWidth:1,borderColor:c().line}}>
        <Chapters r={r} selected={chapter} jump={i=>jump(physical?pageOf(i):i)}/>
        <Input testID="book-number" ref={node=>{field=node;}} keyboardType="number-pad" returnKeyType="go"
          onSubmit={e=>{if(/^\d+$/.test(e.text))jump(+e.text-1);}} value={number()} placeholder={physical?t("页码","Page"):t("章节","No.")} onChange={e=>number.set(e.value)}
          style={{height:40,width:64,color:c().ink,paddingHorizontal:8,backgroundColor:c().control,borderRadius:6}}/>
        <Button id="book-jump" label={t("跳转","Go")} disabled={!/^\d+$/.test(number())||+number()<1||+number()>total} press={()=>jump(+number()-1)}/>
        <View style={{flex:1}}/>
        {windowSize().width>560?<Button id="book-return" label={t("回到起读处","Starting point")} press={()=>jump(initial)}/>:null}
        <Button id="book-back" label={t("返回","Back")} press={close}/>
      </View>
    </View>
  </Dialog>;
}
