import {signal,type Bounds,type Point} from "nsh";
import type {Mark} from "./study";

type Popup={mark:Mark;anchor:Bounds;hover:boolean;book:boolean;clear?:()=>void};

// Keep hover separate from selection. Moving across a highlight must never
// change which excerpt a keyboard action or an open draft refers to.
export function createPassageTools(){
  const popup=signal<Popup|null>(null);
  // Windows may enter the overlay before delivering leave on the text.
  let overBar=false,overText:Mark|null=null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  function keep(){clearTimeout(timer);}
  function dismiss(){
    keep();
    overBar=false;overText=null;
    popup.set(null);
  }
  function schedule(){
    keep();
    if(!overText&&!overBar&&popup()?.hover)timer=setTimeout(dismiss,270);
  }
  function leave(mark:Mark){if(mark===overText){overText=null;schedule();}}
  function enterBar(){overBar=true;keep();}
  function leaveBar(){overBar=false;schedule();}
  function hover(mark:Mark,point:Point,book:boolean){
    if(popup()&&!popup()?.hover)return;
    keep();
    overText=mark;
    const anchor={origin:{x:point.x,y:point.y-10},size:{width:1,height:20}};
    popup.set({mark,anchor,book,hover:true});
  }
  function show(mark:Mark,anchor:Bounds,book:boolean,clear:()=>void){
    keep();
    popup.set({mark,anchor,book,hover:false,clear});
  }
  return {popup,enterBar,leaveBar,dismiss,leave,hover,show};
}
