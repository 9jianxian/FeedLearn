import {View,type Point} from "nsh";
import {clickable,PointerHint,focusRing} from "../../Ui";
import {tr} from "../i18n";
import type {createPictures} from "./pictures";

// A large illustration may extend past both viewport edges. Keep the hint
// at a window coordinate and let the enclosing scroll view own the wheel.
export function ZoomTarget(p:{
  pictures:ReturnType<typeof createPictures>;id:string;label?:string;open:()=>void;
  style:Parameters<typeof View>[0]["style"];children?:ReturnType<typeof View>;
}){
  const hint=p.pictures.zoomTip;
  const position=()=>hint()?.owner===owner?hint()!.point:null;
  const owner={};
  const hide=()=>{if(position())hint.set(null);};
  function move(point:Point){hint.set({owner,point});}
  return <View role="button" testID={p.id} accessibilityLabel={p.label??tr("放大")}
    focusVisibleStyle={focusRing()} style={[p.style,clickable]}
    onMouseMove={p.pictures.touch?undefined:e=>e.pressedButton?hide():move(e.pagePosition)}
    onMouseLeave={hide} onPress={()=>{hide();p.open();}}>
    {p.children}
    {position()?<PointerHint id="zoom-hint" point={position()!} label={tr("放大")}/>:null}
  </View>;
}
