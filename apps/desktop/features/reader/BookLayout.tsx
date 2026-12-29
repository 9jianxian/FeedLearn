import {computed,fontScale,signal,Text,View,type Point} from "nsh";
import {clickable,focusRing,inlineRow as row,small,palette as c,HintView,PointerHint} from "../../Ui";
import type {createReader} from "../../reader";
import {language,local as t,pdfTrail} from "../i18n";
import {Icon} from "../../Art";
import {chapterContext} from "./Chapters";
import {BookAction} from "./BookBar";

type Reader=ReturnType<typeof createReader>;
export const notePage=(r:Reader)=>!!r.current()&&!r.current()!.rss;
export const barStyle=(phone:boolean)=>({...row,paddingHorizontal:phone?12:16,height:phone?52:58,gap:8,
  backgroundColor:c().surface,borderBottomWidth:1,borderColor:c().line});
export const columnStyle=(r:Reader,width:number)=>({
  width:"100%",maxWidth:width,alignSelf:"center",paddingHorizontal:(r.phone?21:32)+r.appearance.margin(),
  paddingTop:r.phone?22:30,paddingBottom:r.phone?16:20
} as const);
export const bodyStyle=(phone:boolean)=>({marginTop:phone?10:13,gap:14});

export function FocusLine(p:{id:string;phone:boolean}){
  return <View testID={p.id} style={{position:"absolute",left:p.phone?-13:-22,top:4,bottom:3,width:2,pointerEvents:"none",
    backgroundImage:"linear-gradient(to bottom, "+c().accent+", "+c().accent+"88 75%, "+c().accent+"00)"}}/>;
}
export function SectionHeading(p:{source?:()=>void;n?:number;open?:()=>void;tools?:()=>ReturnType<typeof View>|null;file:string;title:string;heading:string;trail:string;size:number;origin:boolean;phone:boolean;active:boolean}){
  const path=computed(()=>/\.pdf$/i.test(p.file)?pdfTrail(p.trail).replace(/^PDF · /,""):chapterContext(p.file,p.title,p.trail));
  const hint=()=>t("查看卡片","View card");
  const pointer=signal<Point|null>(null);
  const line=()=>Math.ceil(p.size*1.45);
  const prefix=()=>p.title&&p.heading.endsWith(p.title)?p.heading.slice(0,-p.title.length):"";
  const titleStyle=()=>({fontSize:p.size,lineHeight:line(),fontWeight:"600",color:p.active?c().accent:c().ink,
    userSelect:p.open?"none":"text",cursor:p.open?"pointer":"text"} as const);
  const extra=()=>p.open&&p.phone?Math.max(0,(44-line())/2):0;
  return <View testID={p.open?"book-card-"+p.n:undefined} role={p.open?"button":undefined}
    accessibilityLabel={p.open?hint()+" · "+p.heading:undefined}
    onPress={p.open}
    focusVisibleStyle={focusRing()} pressedStyle={p.open?{opacity:0.68}:undefined}
    style={{gap:5,cursor:p.open?"pointer":"default",paddingVertical:extra(),marginVertical:-extra()}}>
    {pointer()?<PointerHint id="book-card-tip" point={pointer()!} label={hint()}/>:null}
    {path()?<HintView hint={p.phone?undefined:(/\.pdf$/i.test(p.file)?pdfTrail(p.trail):p.trail||p.file)}>
      <Text onPress={p.source} hoverStyle={p.source?{color:c().accent}:undefined} testID={p.n?"book-context-"+p.n:"section-context"}
        style={{...small(),lineHeight:19,numberOfLines:1,...(p.source||p.open?clickable:{})}}>{path()}</Text>
    </HintView>:null}
    <View style={{...row,alignItems:"flex-start",gap:p.phone?4:12,marginRight:p.phone?-6:0}}>
      <View testID={p.n?"book-title-"+p.n:"section-title"} role="header" accessibilityLabel={p.heading}
        onMouseMove={p.open&&!p.phone?e=>pointer.set(e.pressedButton?null:e.pagePosition):undefined}
        onMouseLeave={()=>pointer.set(null)}
        style={{...row,flex:1,alignItems:"flex-start",gap:0}}>
        {prefix()?<Text style={titleStyle()}>{prefix()}</Text>:null}
        <Text style={{...titleStyle(),flex:1}}>{prefix()?p.title:p.heading}</Text>
      </View>
      {/* The tag control and starting point must leave the same line length for the heading. */}
      {p.open||p.tools?<View style={{...row,gap:6,justifyContent:"flex-end",height:line(),
        minWidth:p.phone?44:42+Math.ceil((language()==="en"?96:44)*fontScale())}}>
        {p.origin?<View testID="book-origin" accessibilityLabel={t("起读处","Starting point")} style={{...row,gap:5}}>
          <Icon name="bookmark" size={15} color={c().muted}/>
          {!p.phone?<Text style={small()}>{t("起读处","Starting point")}</Text>:null}
        </View>:p.tools?.()}
        {p.open?<Icon name="right" size={16} color={c().muted}/>:null}
      </View>:null}
    </View>
  </View>;
}

// Share the reading column and contents state for both views of a document.
export function bookLayout(r:Reader,viewKey:string){
  const pin=signal(false),rail=signal(282),override=signal(0);
  const measure=()=>override()||r.controls.width()||800;
  const closed=signal(new Set<string>()),key=viewKey+":contents";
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
  if(viewKey&&!r.phone)void r.prefs.getItem(key).then(raw=>{
    if(!raw||touched)return;
    const state=JSON.parse(raw);
    if(Number.isFinite(state.width))rail.set(Math.max(160,Math.min(400,state.width)));
    if(Array.isArray(state.closed))closed.set(new Set<string>(state.closed.filter((v:unknown)=>typeof v==="string")));
    pin.set(state.pin===true);
  }).catch(()=>{});
  function toggle(){pin.set(!pin());rememberToc();}
  function resize(w:number){rail.set(Math.max(160,Math.min(400,w)));rememberToc();}
  function cycle(){override.set(measure()===800?650:measure()===650?980:800);}
  return {pin,rail,closed,measure,cycle,fold,toggle,resize};
}
export type BookLayout=ReturnType<typeof bookLayout>;

export function ColumnButton(p:{layout:BookLayout;section?:boolean}){
  const measure=()=>p.layout.measure();
  return <BookAction id={p.section?"section-width":"book-width"} compact icon="measure"
    label={measure()===800?t("切换到窄栏","Narrow"):measure()===650?t("切换到宽栏","Wide"):t("恢复标准栏宽","Standard")}
    press={()=>p.layout.cycle()}/>;
}
