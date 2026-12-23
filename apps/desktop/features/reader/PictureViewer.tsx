import { Image, PanResponder, signal, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { IconButton, inlineRow, palette, small } from "../../Ui";
import { tr } from "../i18n";

type Photo = { url: string; width: number; height: number; title?: string };
const clamp = (v: number, bound: number) => Math.max(-bound, Math.min(v, bound));

export function createViewer() {
  const photo = signal<Photo | null>(null);
  const position = signal({ scale: 1, x: 0, y: 0 });
  const dragging = signal(false);
  let area = { width: 0, height: 0 };
  let fitting = true;
  function fitScale() {
    const p = photo();
    return p && area.width && area.height ? Math.min(1, area.width / p.width, area.height / p.height) : 1;
  }
  function place(scale: number, x: number, y: number) {
    const p = photo();
    if (!p) return;
    // Keep enough of the image in the frame to grab it again.
    const limit = (size: number, view: number) => (size * scale + view) / 2 - Math.min(64, size * scale / 2);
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
  function start() {
    dragBase = position();
    dragging.set(true);
  }
  function move(dx: number, dy: number) {
    if (dragging() && (dx || dy)) {
      fitting = false;
      place(dragBase.scale, dragBase.x + dx, dragBase.y + dy);
    }
  }
  const stop = () => dragging.set(false);
  const panHandlers = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: start,
    onPanResponderMove: (_e, gesture) => move(gesture.dx, gesture.dy),
    onPanResponderRelease: stop,
    onPanResponderTerminate: stop,
  }).panHandlers;
  const close = () => { stop(); photo.set(null); };
  const open = (p: Photo) => { stop(); photo.set(p); fit(); };
  return { photo, position, dragging, panHandlers, resize, zoom, open, close, fit,
    actual: () => { fitting = false; place(1,0,0); } };
}

export function PictureViewer(p: {viewer: ReturnType<typeof createViewer>;phone?:boolean}) {
  const v = p.viewer;
  const width = () => (v.photo()?.width ?? 1) * v.position().scale;
  const height = () => (v.photo()?.height ?? 1) * v.position().scale;
  return (
    <Dialog open={!!v.photo()} onOpenChange={e => { if (!e.open) v.close(); }} animation="fade"
      style={{alignItems:"center",justifyContent:"center",padding:p.phone?4:22}} backdropStyle={{backgroundColor:"#050b10bf"}}>
      <View testID="picture-viewer" style={{width:p.phone?"100%":"94%",maxWidth:1180,height:Math.min(820, windowSize().height - 60),flexShrink:0,borderRadius:12,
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
        <View testID="zoom-stage" style={{flex:1,overflow:"hidden",backgroundColor:"#171b20",
          cursor:v.dragging() ? "grabbing" : "grab",alignItems:"center",justifyContent:"center"}}
          {...v.panHandlers}
          onLayout={e => v.resize(e.bounds.size)}
          onWheel={e => { if (e.delta.y) v.zoom(Math.exp(-clamp(e.delta.y * (e.deltaMode === "lines" ? 0.09 : 0.004),0.5)),e.position); }}
          onPinch={e => v.zoom(1 + e.delta,e.position)}>
          {v.photo() ? <View testID="zoom-image" style={{width:width(),height:height(),flexShrink:0,
            left:v.position().x,top:v.position().y,pointerEvents:"none",
            backgroundColor:v.photo()?.title==="Mermaid" ? "#fff" : "transparent"}}>
            <Image src={v.photo()!.url} style={{width:"100%",height:"100%"}} />
          </View> : null}
        </View>
        <Text style={{...small(),padding:9,textAlign:"center"}}>{p.phone?tr("双指缩放 · 拖动平移"):tr("滚轮缩放 · 拖动平移")+" · Esc"}</Text>
      </View>
    </Dialog>
  );
}
