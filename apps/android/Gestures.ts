import {batch,PanResponder,reduceMotion,signal,Storage,windowSize} from "nsh";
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

export function readingGesture(p:Phone,full=false){
  const r=p.r,offset=signal(0);
  const allowed=()=>p.tab()!=="review"&&r.mode()!=="smart"&&!p.sheet()&&!p.tasks.opened()&&!r.study.tagging()&&!r.study.drawer()
    &&!r.pictures.viewer.photo()&&!r.study.opened()&&(full?r.overlay()==="detail"&&!r.study.binding()&&!r.study.selection()&&!r.original.url()&&!r.continuous():!r.overlay());
  function turn(step:number){
    if(!full)return r.move(step);
    const next=r.index()+step;
    if(r.visible().length<2||r.sequential()&&!r.shuffled()&&(next<0||next>=r.visible().length))return;
    const focused=r.controls.focus();
    batch(()=>{
      r.dismiss();
      r.move(step);
      if(!r.overlay()){r.openDetail();r.controls.focus.set(focused);}
    });
  }
  const edges=r.horizontal!;
  let cancelled=false,started=false,x=0,y=0;
  let scrolling=false;
  const outward=(dx:number)=>!edges.touch||(dx<0?edges.touch.right:edges.touch.left);
  const handlers=PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>{
      if(g.numberActiveTouches!==1||Math.abs(g.dy)>12&&Math.abs(g.dy)>Math.abs(g.dx))cancelled=true;
      if(Math.abs(g.dx)<=10||Math.abs(g.dx)<=1.35*Math.abs(g.dy))return false;
      if(r.study.selection())return false;
      scrolling=!!edges.touch&&(!outward(g.dx)||!allowed());
      return started&&!cancelled&&(scrolling||allowed());
    },
    onPanResponderMove:(e,g)=>{
      if(g.numberActiveTouches>1||(!scrolling&&Math.abs(g.dy)>24&&Math.abs(g.dy)>Math.abs(g.dx)))cancelled=true;
      if(scrolling){if(!cancelled)edges.touch?.pan(e.pageX-x);return;}
      if(!reduceMotion())offset.set(cancelled?0:clamp(g.dx*0.82+170,340)-170);
    },
    onPanResponderTerminate:()=>{cancelled=true;offset.set(0);},
    onPanResponderRelease:e=>{
      offset.set(0);
      // The responder is granted after a few pixels. Count those pixels on quick swipes too.
      const dx=e.pageX-x,dy=e.pageY-y;
      if(scrolling){if(!cancelled)edges.touch?.pan(dx);return;}
      if(started&&!cancelled&&allowed()&&outward(dx)&&Math.abs(dx)>=(edges.touch?64:44)&&Math.abs(dx)>1.35*Math.abs(dy))turn(dx<0?1:-1);
    },
  }).panHandlers;
  return {offset,handlers:{...handlers,
    // A horizontal child snapshots its boundaries before the touch bubbles back up.
    onTouchStartCapture:()=>{started=false;scrolling=false;edges.touch=undefined;},
    onTouchStart:(e:{pageX:number;pageY:number;touches:unknown[]})=>{
      x=e.pageX;y=e.pageY;
      // Leave the two screen edges to Android's back gesture.
      started=x>=14&&x<=windowSize().width-14;
      cancelled=e.touches.length!==1;
    },
  }};
}
