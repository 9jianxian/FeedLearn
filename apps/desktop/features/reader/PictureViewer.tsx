import { Image, PanResponder, signal, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { Button,IconButton, inlineRow, palette, small } from "../../Ui";
import { tr,local as t } from "../i18n";
import {FormulaGlyph,FormulaTools} from "./Formula";
import type {FormulaTarget} from "./formulas";
import type {Study} from "../study/study";

type Photo = { url: string; width: number; height: number; title?: string;blob?:Blob;formula?:FormulaTarget };
const clamp = (v: number, bound: number) => Math.max(-bound, Math.min(v, bound));

export function createViewer(write?:(blob:Blob)=>Promise<boolean>,phone=false) {
  const gallery=signal<Photo[]>([]),saving=signal(false),status=signal("");
  const index=()=>gallery().findIndex(item=>item.url===photo()?.url);
  let tap=0,hold:number|undefined,held=false,swiping=false,dismissible=false;
  async function save(){
    const current=photo();
    if(phone||!current?.blob||!write||saving())return;
    saving.set(true);
    try{
      const success=await write(current.blob);
      if(current===photo())status.set(success?t("图片已保存","Image saved"):"");
    }catch{if(current===photo())status.set(t("保存失败，请检查目标文件夹。","Could not save to that location."));}
    finally{saving.set(false);}
  }
  function turn(step:number){
    const item=gallery()[index()+step];
    if(item){photo.set(item);fit();status.set("");tap=0;}
  }
  const photo = signal<Photo | null>(null);
  const position = signal({ scale: 1, x: 0, y: 0 });
  const dragging = signal(false);
  let area = { width: 0, height: 0 };
  let fitting = true;
  function fitScale() {
    const p = photo();
    if(p?.formula&&area.width&&area.height)
      return Math.min(phone?2:2.5,Math.max(1,area.width-24)/p.width,Math.max(1,area.height-24)/p.height);
    return p && area.width && area.height ? Math.min(1, area.width / p.width, area.height / p.height) : 1;
  }
  function place(scale: number, x: number, y: number) {
    const p = photo();
    if (!p) return;
    // Clamp the long axis to the image edges. Keep the fitted axis centred.
    const limit = (size: number, view: number) => Math.max(0,(size*scale-view)/2);
    position.set({scale, x: clamp(x,limit(p.width,area.width)), y: clamp(y,limit(p.height,area.height))});
  }
  const fit = () => { fitting = true; place(fitScale(),0,0); };
  function resize(size: {width:number; height:number}) {
    if (!size.width || !size.height || (area.width === size.width && area.height === size.height)) return;
    area = size;
    const {scale,x,y} = position();
    if (fitting) fit();
    else place(scale,x,y);
  }
  function zoom(factor: number, point?: {x:number;y:number}) {
    const old = position();
    fitting = false;
    const scale = Math.min(8, Math.max(Math.min(0.1,fitScale()), old.scale * factor));
    const ratio = scale / old.scale;
    const x = point ? point.x - area.width/2 : 0;
    const y = point ? point.y - area.height/2 : 0;
    place(scale, x + (old.x-x)*ratio, y + (old.y-y)*ratio);
  }
  let dragBase = { scale: 1, x: 0, y: 0 };
  type Touch={locationX:number;locationY:number};
  let pinch:{distance:number;x:number;y:number;scale:number;left:number;top:number}|null=null;
  function stretch(touches:Touch[]){
    if(!phone||touches.length<2)return false;
    clearTimeout(hold);held=true;swiping=false;tap=0;
    const [a,b]=touches;
    const distance=Math.hypot(a.locationX-b.locationX,a.locationY-b.locationY);
    if(distance<2)return true;
    const x=(a.locationX+b.locationX-area.width)/2,y=(a.locationY+b.locationY-area.height)/2;
    if(!pinch){
      const old=position();
      pinch={distance,x,y,scale:old.scale,left:old.x,top:old.y};
      return true;
    }
    const minimum=Math.min(1,fitScale());
    const scale=Math.min(8,Math.max(minimum,pinch.scale*distance/pinch.distance));
    if(scale<=minimum&&!photo()?.formula){fit();return true;}
    fitting=false;
    // The point under the original midpoint follows both fingers.
    place(scale,x+(pinch.left-pinch.x)*scale/pinch.scale,y+(pinch.top-pinch.y)*scale/pinch.scale);
    return true;
  }
  function start() {
    pinch=null;
    clearTimeout(hold);held=false;
    dismissible=phone&&fitting;
    swiping=fitting&&gallery().length>1;
    if(phone||photo()?.blob)hold=setTimeout(()=>{held=true;if(phone)close();else void save();},600);
    dragBase = position();
    dragging.set(true);
  }
  function move(dx: number, dy: number) {
    if (dragging() && (dx || dy)) {
      fitting = false;
      place(dragBase.scale, dragBase.x + dx, dragBase.y + dy);
    }
  }
  const stop = () => { pinch=null;clearTimeout(hold);dragging.set(false); };
  const panHandlers = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: start,
    onPanResponderStart:e=>{stretch(e.touches);},
    onPanResponderEnd:e=>{if(e.touches.length<2)pinch=null;},
    onPanResponderMove: (e,g) => {
      if(stretch(e.touches))return;
      if(g.numberActiveTouches>1){clearTimeout(hold);swiping=false;held=true;return;}
      if(Math.hypot(g.dx,g.dy)>7){clearTimeout(hold);if(!swiping&&!held)move(g.dx,g.dy);}
    },
    onPanResponderRelease: (_,g)=>{
      stop();
      if(held)return;
      if(dismissible&&g.dy>92&&g.dy>1.6*Math.abs(g.dx)){close();return;}
      if(swiping&&Math.abs(g.dx)>48&&Math.abs(g.dx)>1.4*Math.abs(g.dy)){turn(g.dx<0?1:-1);return;}
      if(Math.hypot(g.dx,g.dy)>7){if(dismissible)fit();tap=0;return;}
      const now=Date.now();
      if(now-tap<320){const p=photo();
        if(fitting&&p&&area.width&&p.height/p.width>area.height/area.width){
          fitting=false;const scale=Math.min(8,area.width/p.width);
          place(scale,0,Math.max(0,(p.height*scale-area.height)/2));
        }else if(fitting)zoom(2);else fit();tap=0;}else tap=now;
    },
    onPanResponderTerminate: stop,
  }).panHandlers;
  const close = () => { stop(); photo.set(null);gallery.set([]);tap=0; };
  const open = (p: Photo,items:Photo[]=[p]) => { stop();gallery.set(items);status.set('');tap=0;photo.set(p);fit(); };
  const openFormula=(formula:FormulaTarget)=>open({url:"",width:1,height:1,formula,title:t("数学公式","Formula")});
  function measureFormula(size:{width:number;height:number}){
    const p=photo();
    if(!p?.formula||!size.width||!size.height||p.width===size.width&&p.height===size.height)return;
    p.width=size.width;p.height=size.height;
    if(fitting)fit();
  }
  return { photo,save,status,saving,index,turn,gallery,position, dragging, panHandlers, resize, zoom, open, close, fit,
    openFormula,measureFormula,
    actual: () => { fitting = false; place(1,0,0); } };
}

export function PictureViewer(p: {viewer: ReturnType<typeof createViewer>;phone?:boolean;study:Study;prepareNote?:()=>void}) {
  const v = p.viewer;
  const formula=()=>v.photo()?.formula;
  const heightLimit=()=>Math.min(formula()?p.phone?420:460:820,windowSize().height-60);
  const width = () => (v.photo()?.width ?? 1) * v.position().scale;
  const height = () => (v.photo()?.height ?? 1) * v.position().scale;
  return (
    <Dialog open={!!v.photo()} onOpenChange={e => { if (!e.open) v.close(); }} animation="fade"
      style={{alignItems:"center",justifyContent:"center",padding:p.phone?4:22,
        paddingTop:formula()?Math.max(0,(windowSize().height-heightLimit())/2):p.phone?4:22}} backdropStyle={{backgroundColor:"#050b10bf"}}>
      <View testID="picture-viewer" style={{width:p.phone?"100%":"94%",maxWidth:formula()?900:1180,height:heightLimit(),flexShrink:0,borderRadius:12,
        overflow:"hidden",backgroundColor:palette().surface}}>
        <View style={{...inlineRow,gap:p.phone?3:7,padding:p.phone?6:12,justifyContent:"space-between"}}>
          {!p.phone?<Text style={{color:palette().ink,fontWeight:"600",flex:1,numberOfLines:1}}>{v.photo()?.title || tr("图片查看器")}</Text>:null}
          <IconButton icon="zoomOut" id="zoom-out" label={tr("缩小")} press={() => v.zoom(0.8)} />
          <Text style={{color:palette().ink,width:60,textAlign:"center"}}>{Math.round(v.position().scale * 100) + "%"}</Text>
          <IconButton icon="zoomIn" id="zoom-in" label={tr("放大")} press={() => v.zoom(1.25)} />
          <IconButton icon="fit" id="zoom-fit" label={tr("适应窗口")} press={v.fit} />
          <IconButton icon="actual" id="zoom-actual" label={tr("原始大小")} press={v.actual} />
          <IconButton icon="close" id="zoom-close" label={tr("关闭")} press={v.close} />
        </View>
        <View testID="zoom-stage" style={{flex:1,overflow:"hidden",backgroundColor:formula()?palette().raised:"#171b20",
          cursor:v.dragging() ? "grabbing" : "grab",alignItems:"center",justifyContent:"center"}}
          {...v.panHandlers}
          onLayout={e => v.resize(e.bounds.size)}
          onWheel={e => { if (e.delta.y) v.zoom(Math.exp(-clamp(e.delta.y * (e.deltaMode === "lines" ? 0.09 : 0.004),0.5)),e.position); }}
          onPinch={e => v.zoom(1 + e.delta,e.position)}>
          {formula()?<View testID="zoom-formula" onLayout={e=>v.measureFormula(e.bounds.size)}
            style={{flexShrink:0,flexDirection:"row",left:v.position().x,top:v.position().y,
              transform:[{scale:v.position().scale}],pointerEvents:"none"}}>
            <FormulaGlyph tex={formula()!.tex} display={formula()!.display}/>
          </View>:v.photo() ? <View testID="zoom-image" style={{width:width(),height:height(),flexShrink:0,
            left:v.position().x,top:v.position().y,pointerEvents:"none",
            backgroundColor:v.photo()?.title==="Mermaid" ? "#fff" : "transparent"}}>
            <Image src={v.photo()!.url} style={{width:"100%",height:"100%"}} />
          </View> : null}
        </View>
        {v.photo()?.blob&&(!p.phone||v.gallery().length>1)?<View style={{...inlineRow,gap:6,justifyContent:"center",flexWrap:"wrap",paddingTop:6}}>
          {v.gallery().length>1?<View style={inlineRow}>
            <Button id="photo-prev" label="‹" disabled={!v.index()} press={()=>v.turn(-1)}/>
            <Text style={small()}>{(v.index()+1)+" / "+v.gallery().length}</Text>
            <Button id="photo-next" label="›" disabled={v.index()+1>=v.gallery().length} press={()=>v.turn(1)}/>
          </View>:null}
          {!p.phone?<Button id="photo-save" label={t("保存图片","Save image")} disabled={v.saving()} press={()=>void v.save()}/>:null}
          {v.status()?<Text style={small()}>{v.status()}</Text>:null}
        </View>:null}
        {formula()?<FormulaTools target={formula()!} study={p.study} close={v.close} prepareNote={p.prepareNote}/>:
          <Text style={{...small(),padding:9,textAlign:"center"}}>{p.phone?t("双指缩放 · 双击长图铺满 · 下拉或长按关闭","Pinch · Double tap to fit width · Pull down or hold to close"):v.photo()?.blob?t("双击缩放 · 长按保存","Double tap to zoom · Hold to save"):tr("滚轮缩放 · 拖动平移")+" · Esc"}</Text>}
      </View>
    </Dialog>
  );
}
