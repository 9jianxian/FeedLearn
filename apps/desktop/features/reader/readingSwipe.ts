import {PanResponder,reduceMotion,signal,windowSize,type GestureResponderEvent} from "nsh";
import type {HorizontalEdges} from "./HorizontalBlock";

// A drag belongs either to the block under the finger or to the current
// surface. Reaching a block's edge mid-drag must never start navigation.
export function readingSwipe(mode:"cards"|"section"|"book"|"middle",edges:HorizontalEdges,
  allowed:()=>boolean,turn:(step:number)=>void,phone=true){
  const offset=signal(0);
  let cancelled=false,started=false,scrolling=false,x=0,y=0;
  const direction=(dx:number)=>mode==="cards"||mode==="middle"||(mode==="section"?dx<0:dx>0);
  const outward=(dx:number)=>!edges.touch||(dx<0?edges.touch.right:edges.touch.left);
  const handlers=PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>{
      if(g.numberActiveTouches!==1||Math.abs(g.dy)>12&&Math.abs(g.dy)>Math.abs(g.dx))cancelled=true;
      if(!started||cancelled||Math.abs(g.dx)<=10||Math.abs(g.dx)<=1.35*Math.abs(g.dy))return false;
      scrolling=!!edges.touch&&(!outward(g.dx)||!direction(g.dx)||!allowed());
      return scrolling||direction(g.dx)&&allowed();
    },
    onPanResponderMove:(e,g)=>{
      if(g.numberActiveTouches>1||(!scrolling&&Math.abs(g.dy)>24&&Math.abs(g.dy)>Math.abs(g.dx)))cancelled=true;
      if(scrolling){if(!cancelled)edges.touch?.pan(e.pageX-x);return;}
      if(!reduceMotion())offset.set(cancelled||!direction(g.dx)?0:Math.max(-170,Math.min(170,g.dx*0.82)));
    },
    onPanResponderTerminate:()=>{cancelled=true;offset.set(0);},
    onPanResponderRelease:e=>{
      offset.set(0);
      const dx=e.pageX-x,dy=e.pageY-y;
      if(scrolling){if(!cancelled)edges.touch?.pan(dx);return;}
      if(started&&!cancelled&&direction(dx)&&allowed()&&outward(dx)&&
        Math.abs(dx)>=(edges.touch?64:44)&&Math.abs(dx)>1.35*Math.abs(dy))turn(dx<0?1:-1);
    },
  }).panHandlers;
  return {offset,handlers:{...handlers,
    onTouchStartCapture:()=>{started=false;scrolling=false;edges.touch=undefined;},
    onTouchStart:(e:GestureResponderEvent)=>{
      x=e.pageX;y=e.pageY;
      started=phone?x>=14&&x<=windowSize().width-14:e.pointerType==="touch";
      cancelled=e.touches.length!==1;
    },
  }};
}
