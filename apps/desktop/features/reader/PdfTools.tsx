import {cleanup,PanResponder,signal,Text,View,type Point,type ListRef} from "nsh";
import {clickable,IconButton,inlineRow as row,palette as c,popupSurface} from "../../Ui";
import {local as t} from "../i18n";
import {BookAction} from "./BookBar";

// Scale around the pointer or midpoint, retaining the top visible page as
// the vertical anchor. One finger is left to the native page scrollers.
export function paperControls(view:()=>{width:number;height:number},list:()=>ListRef|undefined,columns:()=>number,back?:()=>void){
  const zoom=signal(1),fit=signal(false),visible=signal(true),pan=signal({x:0});
  let timer:number|undefined,locked=false,offset=0,stamp=0;
  function wake(){
    visible.set(true);clearTimeout(timer);
    if(!locked)timer=setTimeout(()=>visible.set(false),2200);
  }
  function hold(on:boolean){locked=on;wake();}
  function scale(value:number,point?:Point){
    const next=Math.max(1,Math.min(5,value)),ratio=next/zoom();
    if(ratio===1)return;
    const x=point?.x??view().width/2,y=point?.y??view().height/2;
    const id=++stamp;
    const target=Math.max(0,Math.min((view().width-0.01)*(next-1),(offset+x)*ratio-x));
    const anchor=list()?.measureScrollPosition();
    zoom.set(next);offset=target;pan.set({x:target});wake();
    void anchor?.then(p=>{
      if(!p||id!==stamp)return;
      list()?.scrollToIndex({index:p.index,animated:false,viewOffset:-Math.max(0,(p.offset+y)*ratio-y)});
    }).catch(()=>{});
  }
  function reset(page:number){
    stamp++;zoom.set(1);offset=0;pan.set({x:0});wake();
    list()?.scrollToIndex({index:Math.floor(page/columns()),animated:false,viewPosition:0});
  }
  function toggleFit(page:number){fit.set(!fit());reset(page);}
  type Touch={locationX:number;locationY:number};
  let start=0,base=1,pinched=false;
  function pinch(touches:readonly Touch[]){
    if(touches.length<2){start=0;return;}
    const [a,b]=touches;
    const d=Math.hypot(a.locationX-b.locationX,a.locationY-b.locationY);
    if(d<2)return;
    if(!start){start=d;base=zoom();return;}
    scale(base*d/start,{x:(a.locationX+b.locationX)/2,y:(a.locationY+b.locationY)/2});
  }
  const handlers=PanResponder.create({
    onStartShouldSetPanResponderCapture:e=>e.touches.length>1,
    onMoveShouldSetPanResponderCapture:(e,g)=>e.touches.length>1||
      (!!back&&zoom()===1&&g.dx>10&&g.dx>Math.abs(g.dy)*1.4),
    onPanResponderGrant:e=>{pinched=e.touches.length>1;start=0;pinch(e.touches);},
    onPanResponderMove:e=>{if(e.touches.length>1)pinched=true;pinch(e.touches);},
    onPanResponderRelease:(_,g)=>{
      if(!pinched&&zoom()===1&&g.dx>55&&g.dx>Math.abs(g.dy)*1.4)back?.();
      start=0;
    },
    onPanResponderTerminate:()=>{start=0;}
  }).panHandlers;
  cleanup(()=>{clearTimeout(timer);stamp++;});
  return {zoom,fit,visible,wake,hold,scale,reset,pan,scroll:(x:number)=>{offset=x;},toggleFit,handlers};
}

export function PaperTools(p:{tools:ReturnType<typeof paperControls>;page:number}){
  const v=p.tools;
  const pct=()=>Math.round(v.zoom()*100)+"%";
  return <View testID="paper-tools" onMouseEnter={()=>v.hold(true)} onMouseLeave={()=>v.hold(false)}
    style={{...row,...popupSurface(),alignSelf:"center",position:"absolute",bottom:20,padding:4,gap:4,
      backgroundColor:c().surface,borderRadius:12,borderWidth:1,borderColor:c().line}}>
    <IconButton id="paper-minus" icon="zoomOut" label={t("缩小","Zoom out")} disabled={v.zoom()<=1} press={()=>v.scale(v.zoom()/1.25)}/>
    <View testID="paper-scale" role="button" accessibilityLabel={t("恢复缩放","Reset zoom")} onPress={()=>v.scale(1)}
      style={{width:52,alignItems:"center",...clickable}}>
      <Text style={{color:c().body,fontSize:14,fontVariant:"tabular-nums"}}>{pct()}</Text>
    </View>
    <IconButton id="paper-plus" icon="zoomIn" label={t("放大","Zoom in")} disabled={v.zoom()>=5} press={()=>v.scale(v.zoom()*1.25)}/>
    <View style={{width:1,height:18,backgroundColor:c().border}}/>
    <BookAction id="book-fit" icon="fit" label={v.fit()?t("适宽","Fit width"):t("整页","Fit page")} press={()=>v.toggleFit(p.page)}/>
  </View>;
}
