import {Clipboard,Scroll,signal,Text,View} from "nsh";
import {TextView} from "nsh/base";
import {Icon} from "../../Art";
import {clickable,palette,focusRing,HintView,inlineRow,small} from "../../Ui";
import {local as t,tr} from "../i18n";
import {HorizontalBlock,type HorizontalEdges} from "./HorizontalBlock";
import type {FormulaSpan,FormulaTarget} from "./formulas";
import type {Study} from "../study/study";
import {markStyle} from "../study/MarkStyle";

// Keep the native display/inline typesetting and its verbatim error fallback.
// The parent measures the unconstrained width and owns the gestures.
export function FormulaGlyph(p:{tex:string;display:boolean}){
  const math={type:"math" as const,tex:p.tex};
  return <TextView selectable={false} document={{blocks:[p.display?math:{type:"paragraph",content:[math]}]}}
    styles={{root:{color:palette().ink},math:{color:palette().ink},paragraph:{margin:0},
      mathBlock:{color:palette().ink,margin:0,padding:0}}}/>;
}

export function FormulaQuote(p:{span:FormulaSpan}){
  return <Scroll horizontal style={{flexGrow:0}}>
    <View testID="formula-quote" style={{paddingVertical:3,flexShrink:0}}>
      <FormulaGlyph tex={p.span.tex} display={p.span.display}/>
    </View>
  </Scroll>;
}

export function Formula(p:{span:FormulaSpan;open:()=>void;edges?:HorizontalEdges;identity?:string;
  covered?:boolean;note?:boolean;highlight?:boolean}){
  const f=p.span;
  const label=()=>t("查看公式","View formula");
  const color=()=>p.covered?palette().cover:p.note?palette().note:palette().accent;
  const button=()=><HintView role="button" testID={"formula-"+f.start} onPress={p.open}
    copyText={f.tex} accessibilityLabel={label()+" "+f.tex}
    hint={p.edges?undefined:(label())} focusVisibleStyle={focusRing()}
    style={{flexDirection:"row",alignItems:"center",verticalAlign:"middle",flexShrink:0,...clickable,
      paddingHorizontal:f.display?10:2,paddingVertical:f.display?4:0,borderRadius:f.display?7:3,
      backgroundColor:p.highlight?palette().markerBg:p.covered?palette().coverBg:p.note?palette().noteBg:undefined}}
    hoverStyle={{backgroundColor:palette().hover}} pressedStyle={{opacity:0.72}}>
    <View style={{flexShrink:0,pointerEvents:"none"}}><FormulaGlyph tex={f.tex} display={f.display}/></View>
    {p.covered||p.note?<View style={{marginLeft:4,gap:2,flexDirection:"row"}}>
      {p.covered?<Icon name="hide" size={13} color={color()}/>:null}
      {p.note?<Icon name="memo" size={13} color={palette().note}/>:null}
    </View>:null}
  </HintView>;
  const content=()=><View style={{minWidth:"100%",flexShrink:0,flexDirection:"row",justifyContent:"center",paddingVertical:4}}>{button()}</View>;
  return !f.display?button():p.edges?
    <HorizontalBlock edges={p.edges} formula index={f.start} identity={p.identity}>{content()}</HorizontalBlock>:
    <Scroll horizontal style={{flexGrow:0}}>{content()}</Scroll>;
}

export function FormulaTools(p:{target:FormulaTarget;study:Study;close:()=>void;prepareNote?:()=>void}){
  const s=p.study,copy=signal("");
  async function copyTex(){
    try{copy.set(await Clipboard.writeText(p.target.tex)==="failed"?tr("复制失败"):tr("已复制"));}
    catch{copy.set(tr("复制失败"));}
    setTimeout(()=>copy.set(""),1800);
  }
  const editable=()=>!!p.target.mark&&!s.editing()&&p.target.tex.length<=4096;
  const active=(kind:"cover"|"memo"|"highlight")=>{
    const m=p.target.mark??null;
    return !!(kind==="cover"?s.covering(m):kind==="memo"?s.noteAt(m):s.matching(m));
  };
  function apply(kind:"cover"|"memo"|"highlight"){
    const mark=p.target.mark;
    if(!mark||!editable())return;
    if(kind==="memo"){p.close();p.prepareNote?.();}
    s.applyPassage(mark,kind==="memo"?"note":kind);
  }
  const style=()=>({alignItems:"center" as const,justifyContent:"center" as const,flexDirection:s.phone?"column" as const:"row" as const,
    gap:5,...clickable,minHeight:s.phone?54:38,borderRadius:8,paddingHorizontal:s.phone?2:12,flex:s.phone?1:undefined});
  return <View style={{...inlineRow,justifyContent:"center",padding:s.phone?6:12,gap:s.phone?3:8}}>
    {editable()?(["highlight","memo","cover"] as const).map(kind=>{
      const tone=()=>markStyle(kind);
      const label=()=>!active(kind)?kind==="cover"?t("遮住答案","Hide"):tone().title:
        kind==="cover"?t("取消遮挡","Unhide"):kind==="memo"?t("编辑批注","Edit note"):tr("取消高亮");
      return <View testID={"formula-"+kind} role="button" accessibilityLabel={label()} onPress={()=>apply(kind)}
        accessibilityState={{selected:active(kind)}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}}
        style={{...style(),backgroundColor:active(kind)?tone().bg:undefined}}>
        <Icon name={tone().icon} size={17} color={active(kind)?tone().ink:palette().body}/>
        <Text style={{...small(),fontSize:s.phone?12:14,color:active(kind)?tone().ink:palette().ink}}>{label()}</Text>
      </View>;
    }):null}
    <View testID="formula-copy" role="button" accessibilityLabel={t("复制 LaTeX 源码","Copy LaTeX source")}
      onPress={()=>void copyTex()} style={style()} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}}>
      <Icon name={copy()===tr("已复制")?"tick":"clipboard"} size={17} color={palette().body}/>
      <Text style={{...small(),fontSize:s.phone?12:14,color:palette().ink}}>{copy()||t("复制 LaTeX","Copy LaTeX")}</Text>
    </View>
  </View>;
}
