import {View,signal,effect} from "nsh";
import {palette} from "../../Ui";

export type HorizontalEdges={positions?:Map<string,number>;key?:()=>string;touch?:{left:boolean;right:boolean;pan:(dx:number)=>void}};

// A nested horizontal Scroll cancels its parent's responder even at the end.
// Measure the full block in an unclamped row and clip it to the reading area.
// Keep the starting edges fixed until release, even if this drag reaches one.
export function HorizontalBlock(p:{edges:HorizontalEdges;index:number;identity?:string;table?:boolean;scrollX?:(x:number)=>void;formula?:boolean;column?:()=>number|null;children:ReturnType<typeof View>}){
  const key=(p.edges.key?.()??"")+":"+(p.formula?"formula":p.table?"table":"code")+":"+(p.identity??p.index);
  const positions=p.edges.positions;
  const x=signal(positions?.get(key)??0),width=signal(0),content=signal(0);
  effect(()=>p.scrollX?.(x()));
  const limit=()=>Math.max(0,content()-width());
  effect(()=>{
    const fraction=p.column?.();
    if(fraction==null||!width()||!content())return;
    x.set(Math.max(0,Math.min(limit(),content()*fraction-width()/2)));
  });
  const paper=()=>p.table||p.formula?palette().surface:palette().codePaper;
  const thumb=()=>Math.min(width(),Math.max(24,width()*width()/content()));
  let explored=false;
  function resize(){if(content()&&width())x.set(Math.min(x(),limit()));}
  return <View testID={"horizontal-block-"+p.index} style={{overflow:"hidden",flexDirection:"row"}}
    onLayout={e=>{width.set(e.bounds.size.width);resize();}}
    onTouchStart={()=>{
      const start=x(),max=limit();
      // Keep a short table's first exploratory swipe local.
      const ready=width()>0&&content()>0&&(!p.table||max>2||explored);
      p.edges.touch={left:ready&&start<=2,right:ready&&start>=max-2,pan:dx=>{
        if(Math.abs(dx)>32)explored=true;
        x.set(Math.max(0,Math.min(limit(),start-dx)));
        if(positions){
          positions.delete(key);
          if(positions.size>=96)positions.delete(positions.keys().next().value!);
          if(x())positions.set(key,x());
        }
      }};
    }}>
    <View testID={"horizontal-content-"+p.index} style={{flexShrink:0,minWidth:"100%",position:"relative",left:-x()}}
      onLayout={e=>{content.set(e.bounds.size.width);resize();}}>{p.children}</View>
    {x()>2&&width()>0?<View style={{position:"absolute",left:0,top:0,bottom:0,width:12,pointerEvents:"none",backgroundImage:"linear-gradient(to right, "+paper()+", "+paper()+"00)"}}/>:null}
    {limit()-x()>2&&width()>0?<View style={{position:"absolute",right:0,top:0,bottom:0,width:12,pointerEvents:"none",backgroundImage:"linear-gradient(to right, "+paper()+"00, "+paper()+")"}}/>:null}
    {limit()>2&&width()>0?<View style={{position:"absolute",bottom:p.table?0:2,height:3,borderRadius:2,width:thumb(),
      left:x()/limit()*(width()-thumb()),backgroundColor:palette().accent,opacity:0.62,pointerEvents:"none"}}/>:null}
  </View>;
}
