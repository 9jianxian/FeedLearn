import {NotePanel} from "../reader/NotePanel";
import {clickable,Button} from "../../Ui";
import {computed,effect,Overlay,safeArea,signal,Text,View,windowSize} from "nsh";
import {Icon,type Glyph} from "../../Art";
import {feedback,focusRing,inlineRow,palette,popupSurface} from "../../Ui";
import {local as t,tr} from "../i18n";
import {markStyle} from "./MarkStyle";
import {displayMemo} from "./Practice";
import type {Study} from "./study";

export function PassageBar(p:{s:Study;reader?:ReturnType<typeof import("../../reader").createReader>;book?:boolean;home?:boolean;prepareNote?:()=>void}){
  const s=p.s,tools=s.tools,phone=s.phone;
  effect(()=>{
    const v=tools.popup();
    if(v&&!v.book&&v.mark.card!==s.readingId())s.dismissPassage();
  });
  const target=computed(()=>{
    const v=tools.popup();
    return v&&(v.book||v.mark.card===s.readingId())&&v.book===!!p.book&&!s.binding()&&!s.opened()&&!s.editing()?v:null;
  });
  // Desktop overlays can extend beyond the app window. Keep both the
  // pointer and the selected lines clear, even on a larger monitor.
  const expanded=signal(false);
  effect(()=>{target();expanded.set(false);});
  function extra(kind:"text"|"markdown"|"verify"){
    const m=target()?.mark;
    if(!m)return;
    s.dismissPassage();
    if(kind==="verify")s.context.check(m);
    else void s.context.copy(m.card,kind==="markdown",m.quote);
  }
  const size=signal({width:250,height:44});
  const position=computed(()=>{
    const v=target();
    if(!v)return;
    const {origin,size:range}=v.anchor,{width,height}=size(),win=windowSize();
    const margin=10,gap=phone?28:6,bottom=origin.y+range.height;
    const edge=origin.x+range.width+(v.hover?width/2:0);
    const x=Math.max(margin+width,Math.min(win.width-margin,edge));
    const limit=win.height-(phone?safeArea().bottom:0);
    const above=bottom+gap+height+margin>limit&&origin.y>limit-bottom;
    const y=above?Math.max(margin+height+gap,origin.y):Math.min(limit-margin-height-gap,bottom);
    return {anchor:{x,y},side:above?"top" as const:"bottom" as const};
  });
  const match=computed(()=>s.matching(target()?.mark??null));
  const note=computed(()=>s.noteAt(target()?.mark??null));
  const covered=computed(()=>s.covering(target()?.mark??null));
  function apply(action:"highlight"|"cover"|"note"){
    const v=target();
    if(!v)return;
    if(action==="note"&&p.prepareNote){s.dismissPassage();p.prepareNote();}
    s.applyPassage(v.mark,action);
  }
  const button=(id:string,glyph:Glyph,label:string,action:Parameters<typeof apply>[0],active=false)=>{
    const tone=()=>markStyle(action==="note"?"memo":action);
    return <View testID={id} role="button" accessibilityLabel={label} accessibilityState={{selected:active}} onPress={()=>apply(action)}
      focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:tone().bg}} pressedStyle={{backgroundColor:tone().bg,opacity:0.78}}
      style={{...inlineRow,...feedback,gap:phone?4:6,flexShrink:phone?1:0,height:phone?44:34,paddingHorizontal:phone?6:10,borderRadius:8,...clickable}}>
      {!phone||windowSize().width>=375?<Icon name={glyph} color={tone().ink} size={16}/>:null}
      <Text style={{fontSize:phone?14:13,fontWeight:active?"600":"500",numberOfLines:1,flexShrink:1,color:active||phone&&windowSize().width<375?tone().ink:palette().ink}}>{label}</Text>
    </View>;
  };
  const divider=()=><View style={{width:1,height:16,marginHorizontal:2,backgroundColor:palette().border}}/>;
  return <View style={{position:"absolute",width:0,height:0}}>
    <NotePanel s={s} reader={p.reader}/>
    {position()?<Overlay anchor={position()!.anchor} placement={position()!.side} align="end" offset={phone?28:6} onPressOutside={phone||p.home?s.dismissPassage:undefined}
      margin={10} onCancel={s.dismissPassage}>
      <View testID="passage-tools" role="toolbar"
        onLayout={e=>{const next=e.bounds.size;if(next.height!==size().height||next.width!==size().width)size.set(next);}}
        onTouchStart={e=>e.stopPropagation()} onMouseEnter={tools.enterBar} onMouseLeave={tools.leaveBar}
        style={{...popupSurface(),maxWidth:windowSize().width-20,backgroundColor:palette().raised,padding:4,borderRadius:phone?16:13}}>
        {note()?.memo?<View testID="passage-preview" style={{marginHorizontal:7,marginVertical:6,paddingLeft:9,
          maxWidth:Math.min(phone?270:312,windowSize().width-58),borderLeftWidth:2,borderColor:palette().note}}>
          <Text style={{color:palette().body,fontSize:14,lineHeight:21,numberOfLines:2}}>{displayMemo(note()!.memo)}</Text>
        </View>:null}
        <View style={{...inlineRow,justifyContent:"center"}}>
        {button("highlight",match()?"eraser":"marker",match()?tr("取消高亮"):tr("高亮"),"highlight",!!match())}
        {divider()}
        {button("cover-answer","hide",covered()?t("取消遮挡","Remove cover"):t("遮住答案","Hide answer"),"cover",!!covered())}
        {divider()}
        {button("passage-memo","memo",note()?.memo?t("编辑批注","Edit note"):t("批注","Note"),"note",!!note()?.memo)}
        <View role="button" testID="passage-more" accessibilityLabel={t("更多","More")} onPress={()=>expanded.set(!expanded())}
          style={{height:phone?44:34,width:phone?34:30,borderRadius:8,alignItems:"center",justifyContent:"center",...clickable}}
          hoverStyle={{backgroundColor:palette().control}}><Text style={{color:palette().body,fontWeight:"600"}}>···</Text></View>
        {phone?<View role="button" testID="clear-selection" accessibilityLabel={tr("取消选区")} onPress={s.dismissPassage}
          style={{...clickable,height:44,width:36,alignItems:"center",justifyContent:"center"}}><Icon name="close" size={15} color={palette().muted}/></View>:null}
        </View>
        {expanded()&&target()?<View style={{borderTopWidth:1,borderColor:palette().line,paddingTop:4}}>
          <Button id="passage-cite" quiet label={t("复制并附带出处","Copy with source")} press={()=>extra("text")}/>
          <Button id="passage-md" quiet label={t("带出处复制为 Markdown","Copy as Markdown with source")} press={()=>extra("markdown")}/>
          {target()!.mark.quote.length<=4096?<Button id="passage-check" quiet label={s.context.find(target()!.mark)?t("已核实","Verified"):t("需要核实","Needs verification")} press={()=>extra("verify")}/>:null}
        </View>:null}
      </View>
    </Overlay>:null}
  </View>;
}
