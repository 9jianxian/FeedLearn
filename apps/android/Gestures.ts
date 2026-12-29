import {batch,PanResponder,signal,Storage,windowSize} from "nsh";
import {readingSwipe} from "../desktop/features/reader/readingSwipe";
import type {Phone} from "./reader";

const clamp=(n:number,limit:number)=>Math.max(0,Math.min(limit,n));
const key="feedlearn.android.dock.v1";

export function createDock(){
  const port=savedDock(key),wide=savedDock(key+".wide");
  const current=()=>windowSize().width>windowSize().height?wide:port;
  return {anchor:()=>current().anchor(),snap:(right:boolean,fraction:number)=>current().snap(right,fraction)};
}

function savedDock(key:string){
  const anchor=signal({right:true,fraction:1});
  let touched=false;
  void Storage.getItem(key).then(raw=>{
    if(!raw||touched)return;
    const saved=JSON.parse(raw);
    if(typeof saved?.right==="boolean"&&Number.isFinite(saved.fraction))
      anchor.set({right:saved.right,fraction:clamp(saved.fraction,1)});
  }).catch(()=>{}); // A missing display preference must never block reading.
  function snap(right:boolean,fraction:number){
    touched=true;
    anchor.set({right,fraction});
    void Storage.setItem(key,JSON.stringify(anchor())).catch(()=>{});
  }
  return {anchor,snap};
}

// Coordinates are relative to the reading area, excluding the app bars and system insets.
export function draggable(dock:ReturnType<typeof createDock>){
  const size=signal({width:112,height:50});
  const area=signal({width:0,height:0});
  const rail=()=>dock.anchor().fraction<0.94&&area().height>=240;
  // Leave Android's back gesture outside the center of both drag targets.
  const margin=()=>rail()?16:8;
  const available=()=>({x:Math.max(0,area().width-size().width-margin()*2),y:Math.max(0,area().height-size().height-16)});
  const drag=signal<{x:number;y:number}|null>(null);
  const position=()=>drag()??{x:dock.anchor().right?available().x:0,y:dock.anchor().fraction*available().y};
  let start={x:0,y:0},moved=false,cancelled=false;
  const point=(x:number,y:number)=>({x:clamp(start.x+x,available().x),y:clamp(start.y+y,available().y)});
  const handlers=PanResponder.create({
    onStartShouldSetPanResponderCapture:(e,g)=>{
      moved=false;cancelled=g.numberActiveTouches>1;
      start={x:position().x-e.pageX,y:position().y-e.pageY};
      return false;
    },
    onMoveShouldSetPanResponderCapture:(_,g)=>!cancelled&&g.numberActiveTouches===1&&Math.hypot(g.dx,g.dy)>7,
    onPanResponderGrant:()=>{moved=true;},
    onPanResponderMove:(e,g)=>{
      if(g.numberActiveTouches>1)cancelled=true;
      if(!cancelled)drag.set(point(e.pageX,e.pageY));
    },
    onPanResponderTerminationRequest:()=>false,
    onPanResponderTerminate:()=>{drag.set(null);cancelled=true;},
    onPanResponderRelease:e=>{
      const end=point(e.pageX,e.pageY),space=available();
      batch(()=>{
        if(!cancelled)dock.snap(end.x>=space.x/2,space.y?end.y/space.y:1);
        drag.set(null);
      });
    },
  }).panHandlers;
  return {handlers,area,size,position,rail,margin,canPress:()=>!moved&&!cancelled};
}

// Only claim a deliberate horizontal drag. Leave edge gestures to Android and
// never turn a vertical scroll or a two-finger gesture into a tab change.
export function libraryGesture(allowed:()=>boolean,turn:(step:number)=>void){
  let x=0,y=0,cancelled=true;
  const horizontal=(dx:number,dy:number)=>Math.abs(dx)>1.5*Math.abs(dy);
  return PanResponder.create({
    onStartShouldSetPanResponderCapture:(e,g)=>{
      x=e.pageX;y=e.pageY;
      cancelled=g.numberActiveTouches!==1||x<18||x>windowSize().width-18||!allowed();
      return false;
    },
    onMoveShouldSetPanResponderCapture:(_,g)=>{
      if(g.numberActiveTouches!==1||Math.abs(g.dy)>10&&!horizontal(g.dx,g.dy))cancelled=true;
      return !cancelled&&Math.abs(g.dx)>12&&horizontal(g.dx,g.dy);
    },
    onPanResponderMove:(_,g)=>{
      if(g.numberActiveTouches>1||Math.abs(g.dy)>24&&!horizontal(g.dx,g.dy))cancelled=true;
    },
    onPanResponderTerminate:()=>{cancelled=true;},
    onPanResponderRelease:e=>{
      const dx=e.pageX-x,dy=e.pageY-y;
      if(!cancelled&&Math.abs(dx)>=48&&horizontal(dx,dy)&&allowed())turn(dx<0?1:-1);
      cancelled=true;
    },
  }).panHandlers;
}

export function readingGesture(p:Phone,section=false){
  const r=p.r,edges=r.horizontal!;
  const clear=()=>!p.sheet()&&!p.tasks.opened()&&!r.study.selection();
  if(section)return readingSwipe("section",edges,()=>clear()&&r.canExpandSection(),r.expandSection);
  const allowed=()=>clear()&&p.tab()!=="review"&&r.mode()!=="smart"&&!r.study.tagging()&&!r.study.drawer()
    &&!r.pictures.viewer.photo()&&!r.study.opened()&&!r.overlay();
  return readingSwipe("cards",edges,allowed,step=>{
    const before=r.current()?.id,touch=edges.touch;
    r.move(step);
    if(touch&&step>0&&before!==r.current()?.id)touch.pan(Number.MAX_SAFE_INTEGER);
  });
}
