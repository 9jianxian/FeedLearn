import {noteTree,outlineRows} from "../notes/outline";
import {Related} from "./Related";
import { cleanup,computed,keymap,Keyboard,Image,List,Scroll,signal,Text,View,safeArea,keyboardFrame,windowSize,type ListRef } from "nsh";
import { Dialog,Input } from "nsh/base";
import type {createReader} from "../../reader";
import { Button,inlineRow as row,small,palette as c } from "../../Ui";
import {local as t} from "../i18n";
import {passages} from "./passages";
import {Chapters} from "./Chapters";
import {BookText} from "./BookText";
import {PagePicker} from "./PagePicker";

// The stream has its own cursor. Never navigate the underlying reading round.
export function Continuous(p:{r:ReturnType<typeof createReader>}){
  const r=p.r,original=r.original,physical=!!original.url(),chapters=r.chapterList();
  const total=physical?original.pages():chapters.length;
  const initial=physical?original.physical()-1:Math.max(0,r.chapterIndex());
  const dual=signal(false),measure=signal(800),rail=signal(226);
  const columns=()=>physical&&dual()&&windowSize().width>900?2:1;
  const pages=computed(()=>Array.from({length:Math.ceil(total/columns())},(_,i)=>i*columns()));
  const media=r.bookMedia(),pin=signal(false),hidden=signal(false);
  const sidebar=()=>pin()&&windowSize().width>900;
  let toc:ListRef|undefined;
  const closed=signal(new Set<string>()),key=r.viewKey()+":contents";
  const tree=computed(()=>noteTree(chapters,chapters[0]?.name??""));
  const indices=computed(()=>new Map(chapters.map((c,i)=>[c.id,i])));
  const rows=computed(()=>outlineRows(tree(),indices(),closed()));
  const activeRow=()=>Math.max(0,rows().findIndex(v=>chapter()>=v.start&&chapter()<=v.end));
  let touched=false,write=Promise.resolve();
  function rememberToc(){
    touched=true;
    const value=JSON.stringify({pin:pin(),width:rail(),closed:[...closed()]});
    write=write.then(async()=>{await r.prefs.setItem(key,value);}).catch(()=>{});
  }
  function fold(id:string){
    const next=new Set(closed());
    if(next.has(id))next.delete(id);else next.add(id);
    closed.set(next);rememberToc();
  }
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
  const heights=new Map<number,number>();
  let stopped=false,moved=false,seq=0;
  if(!r.phone)void r.prefs.getItem(key).then(raw=>{
    if(!raw||stopped||touched)return;
    const state=JSON.parse(raw);
    if(Number.isFinite(state.width))rail.set(Math.max(160,Math.min(400,state.width)));
    if(Array.isArray(state.closed))closed.set(new Set<string>(state.closed.filter((v:unknown)=>typeof v==="string")));
    pin.set(state.pin===true);
  }).catch(()=>{});
  let restore:{index:number;pct:number}|undefined;
  function cardIndex(i:number){
    if(!physical)return i;
    let j=0;while(j+1<chapters.length&&pageOf(j+1)<=i)j++;return j;
  }
  function remember(i:number,offset:number){
    const card=chapters[cardIndex(i)];
    if(stopped||!card||i<0||i>=total)return;
    const pct=Math.max(0,Math.min(100,Math.round(offset*100/Math.max(1,heights.get(i)??1))));
    const hash=passages(card,physical?"":r.sectionText(card.id)).hash(pct,physical?Math.max(0,i-pageOf(cardIndex(i))):0);
    r.activity.rememberBook(chapters[0].id,card,hash,pct,physical?i+1:0);
  }
  function measurePosition(){
    const token=++seq;
    void list?.measureScrollPosition().then(p=>{
      if(stopped||!p||token!==seq||restore)return;
      const i=p.index*columns();
      if(!moved&&i===initial&&p.offset<2)return;
      moved=true;remember(i,p.offset);
    }).catch(()=>{});
  }
  function place(index:number,h:number){
    heights.set(index,h);
    if(restore?.index!==index||!h)return;
    const pct=restore.pct;restore=undefined;
    list?.scrollToIndex({index:Math.floor(index/columns()),animated:false,viewOffset:-h*pct/100});
  }
  if(chapters.length&&!r.fromSearch())void r.activity.lastBook(chapters[0].id).then(point=>{
    if(stopped||moved||!point||physical!==!!point[3])return;
    const index=physical?point[3]-1:chapters.findIndex(c=>c.id===point[0]);
    const card=chapters[cardIndex(index)];
    if(index<0||index>=total||!card||card.id!==point[0])return;
    // A card opened deliberately in another chapter always starts at that chapter.
    if(card.id!==chapters[cardIndex(initial)]?.id)return;
    const pct=physical?point[2]:passages(card,r.sectionText(card.id)).locate(point[1],point[2]).pct;
    restore={index,pct};at.set(index);cache?.show(index+1,index+1);
    if(heights.has(index))place(index,heights.get(index)!);
    else list?.scrollToIndex({index:Math.floor(index/columns()),animated:false});
  });
  let tap:number|undefined;
  function imageTap(count:number){
    clearTimeout(tap);
    if(count===2)scale(zoom()>1?1:2);
    else if(r.phone)tap=setTimeout(()=>hidden.set(!hidden()),300);
  }
  function jump(i:number){
    if(!Number.isInteger(i)||i<0||i>=total)return;
    moved=true;restore=undefined;seq++;remember(i,0);
    field?.blur();
    if(r.phone)setTimeout(()=>Keyboard.dismiss(),60);
    number.set("");at.set(i);cache?.show(i+1,i+1);
    list?.scrollToIndex({index:Math.floor(i/columns()),animated:false,viewPosition:0});
  }
  // The Android dialog host already positions its content below the status bar.
  const height=()=>r.phone?Math.max(156,windowSize().height-safeArea().top-Math.max(12,safeArea().bottom,keyboardFrame().height)):windowSize().height;
  const close=r.closeBook;
  cache?.show(initial+1,initial+1);
  if(!r.phone)cleanup(keymap.bind({
    pageup:()=>jump(at()-columns()),pagedown:()=>jump(at()+columns()),
    "mod+=":()=>scale(zoom()*1.2),"mod+-":()=>scale(zoom()/1.2),"mod+0":()=>scale(1)
  },{when:"notEditing"}));
  cleanup(()=>{stopped=true;clearTimeout(tap);r.activity.flushBook();cache?.dispose();media.close();});
  return <Dialog open={r.continuous()} onOpenChange={e=>{if(!e.open)close();}}
    style={{alignItems:"center",justifyContent:"center"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="book" onAuxClick={e=>{if(e.button==="back")close();else if(e.button==="forward")r.navigateLink(e.button);}} style={{width:Math.min(windowSize().width-safeArea().left-safeArea().right,1100),height:height(),backgroundColor:r.appearance.background(),
      paddingTop:6,paddingBottom:6}}>
      {!hidden()?<View style={{...row,paddingHorizontal:14,height:44,gap:8}}>
        {!r.phone&&windowSize().width>900?<Button id="pin-toc" selected={pin()} label={pin()?t("收起目录","Hide contents"):t("固定目录","Pin contents")} press={()=>{pin.set(!pin());rememberToc();}}/>:null}
        <Text style={{flex:1,color:c().ink,fontSize:15,fontWeight:"600",numberOfLines:1}}>{name.split(/[\\/]/).pop()}</Text>
        {!r.phone&&windowSize().width>900?(physical?<Button id="book-dual" label={dual()?t("单页","Single"):t("双页","Two pages")} selected={dual()} press={()=>{const i=at();dual.set(!dual());scale(1);jump(i);}}/>:
          <Button id="book-width" label={measure()===800?t("窄栏","Narrow"):measure()===650?t("宽栏","Wide"):t("标准","Standard")} press={()=>measure.set(measure()===800?650:measure()===650?980:800)}/>):null}
        {physical?<Button id="book-fit" label={fit()?t("适宽","Fit width"):t("整页","Fit page")} press={()=>{fit.set(!fit());scale(1);}}/>:null}
        {!r.phone?<Text style={{...small(),fontVariant:"tabular-nums"}}>{at()+1+" / "+total}</Text>:null}
      </View>:null}
      <View style={{flex:1,flexDirection:"row"}}>
      {sidebar()?<List testID="book-sidebar" ref={v=>{toc=v;}} each={rows()} keyExtractor={v=>v.key}
        initialScrollIndex={activeRow()} estimatedItemSize={48} style={{width:rail(),borderRightWidth:1,borderColor:c().line}}>
        {item=><View style={{...row,height:48,paddingLeft:6+Math.min(5,item().depth)*10,paddingRight:8,
          backgroundColor:chapter()>=item().start&&chapter()<=item().end?c().tint:c().surface}}>
          {item().branch?<View role="button" testID={"fold-"+item().key} accessibilityLabel={item().folded?t("展开","Expand"):t("折叠","Collapse")}
            style={{width:28,height:44,cursor:"pointer",justifyContent:"center",alignItems:"center"}} onPress={()=>fold(item().key)}>
            <Text style={{color:c().body,fontSize:16}}>{item().folded?"›":"⌄"}</Text>
          </View>:<View style={{width:12}}/>}
          <View role="button" onPress={()=>jump(physical?pageOf(item().start):item().start)}
            style={{flex:1,height:48,justifyContent:"center",cursor:"pointer"}}>
            <Text style={{fontSize:14,fontWeight:item().branch?"600":"400",color:chapter()>=item().start&&chapter()<=item().end?c().accent:c().body,numberOfLines:2}}>{item().title}</Text>
          </View>
        </View>}
      </List>:null}
      {sidebar()?<View testID="toc-handle" style={{width:9,cursor:"col-resize",backgroundColor:c().line}} hoverStyle={{backgroundColor:c().accent}} onPanEnd={e=>{rail.set(Math.max(160,Math.min(400,rail()+e.translation.x)));rememberToc();}}/>:null}
      <View style={{flex:1,overflow:"hidden"}} onLayout={e=>bounds.set(e.bounds.size)}
        onWheel={e=>{if(physical&&e.modifiers.control)scale(zoom()*(e.delta.y>0?0.85:1.18));}}
        onPinch={e=>{if(physical)scale(zoom()*(1+e.delta));}}>
        <List testID="book-list" ref={node=>{list=node;}} each={pages()} onScroll={measurePosition} scrollEventThrottle={160} keyExtractor={i=>String(i)} style={{flex:1}}
          estimatedItemSize={physical?Math.round(bounds().width/columns()/original.aspectRatio())+12:360}
          initialScrollIndex={initial} viewabilityConfig={physical?{viewAreaCoverageThreshold:0.34}:undefined} onViewableItemsChange={e=>{
            const items=e.viewableItems.map(v=>v.index*columns());
            if(!items.length)return;
            at.set(Math.min(...items));
            if(sidebar())toc?.scrollToIndex({index:activeRow(),animated:false,viewPosition:0.4});
            cache?.show(at()+1,Math.min(total,Math.max(...items)+columns()));
          }}>
          {index=>{
            const n=()=>index()+1;
            const img=()=>cache?.images().get(n());
            const other=()=>columns()===2&&n()<total?cache?.images().get(n()+1):undefined;
            const ratio=()=>img()?.ratio??original.aspectRatio();
            const width=()=>Math.max(1,(fit()?Math.min(bounds().width/columns(),(bounds().height-12)*ratio()):bounds().width/columns())*zoom());
            const card=()=>chapters[index()];
            const body=computed(()=>physical?"":r.sectionText(card().id));
            return physical?<View onLayout={e=>place(index(),e.bounds.size.height)} style={{alignItems:"center",height:width()/Math.min(ratio(),other()?.ratio??ratio())+12,paddingBottom:12}}>
              <Scroll horizontal style={{width:"100%",flex:1}}>
                <View style={{width:Math.max(width()*columns(),bounds().width),flexDirection:"row",alignItems:"flex-start",justifyContent:"center"}} onPress={e=>imageTap(e.clickCount)}>
                  {img()?<Image testID={"book-image-"+n()} src={img()!.url} style={{width:width(),height:width()/ratio()}}/>:
                    <Text style={small()}>{cache?.failed().has(n())?t("无法显示第 "+n()+" 页","Cannot render page "+n()):String(n())}</Text>}
                  {other()?<Image testID={"book-image-"+(n()+1)} src={other()!.url} style={{width:width(),height:width()/other()!.ratio}}/>:null}
                </View>
              </Scroll>
            </View>:<View onLayout={e=>place(index(),e.bounds.size.height)} onPress={r.phone?()=>hidden.set(!hidden()):undefined} style={{width:"100%",maxWidth:measure(),alignSelf:"center",paddingHorizontal:r.phone?18:32,paddingTop:24,paddingBottom:26,
              borderTopWidth:index()?1:0,borderColor:c().line,gap:14}}>
              <Text style={{...small(),color:index()===initial?c().accent:c().muted,numberOfLines:1}}>{n()+"   "+card().trail}</Text>
              <Text style={{fontSize:22,lineHeight:31,fontWeight:"600",color:c().ink,userSelect:"text"}}>{card().title}</Text>
              {markdown?<BookText card={card()} text={body()} r={r} media={media}/>:
                <Text style={{...r.appearance.type(false),color:c().body,userSelect:"text"}}>{body()}</Text>}
              {index()===chapters.length-1?<Related r={r} card={card} body={body}/>:null}
            </View>;
          }}
        </List>
      </View>
      </View>
      {!hidden()?<View style={{...row,gap:6,paddingHorizontal:10,minHeight:48,borderTopWidth:1,borderColor:c().line}}>
        <Chapters r={r} selected={chapter} jump={i=>jump(physical?pageOf(i):i)}/>
        {r.phone?<PagePicker physical={physical} total={total} at={at} jump={jump}/>:<View style={{...row,gap:6}}>
        <Input testID="book-number" ref={node=>{field=node;}} keyboardType="number-pad" returnKeyType="go"
          onSubmit={e=>{if(/^\d+$/.test(e.text))jump(+e.text-1);}} value={number()} placeholder={physical?t("页码","Page"):t("章节","No.")} onChange={e=>number.set(e.value)}
          style={{height:40,width:64,color:c().ink,paddingHorizontal:8,backgroundColor:c().control,borderRadius:6}}/>
        <Button id="book-jump" label={t("跳转","Go")} disabled={!/^\d+$/.test(number())||+number()<1||+number()>total} press={()=>jump(+number()-1)}/>
        </View>}
        <View style={{flex:1}}/>
        {windowSize().width>560?<Button id="book-return" label={t("回到起读处","Starting point")} press={()=>jump(initial)}/>:null}
        {!physical&&windowSize().width>=360?<Button id="book-section" label={t("本节","Section")} press={()=>{
          const selected=chapters[chapter()];
          r.sectionView();
          if(selected&&selected.id!==r.current()?.id)r.jumpChapter(selected);
        }}/>:null}
        <Button id="book-back" label={t("返回","Back")} press={close}/>
      </View>:null}
    </View>
  </Dialog>;
}
