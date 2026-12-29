import { Chapters } from "./Chapters";
import { BookAction,BookNavigation,OriginalNoteAction } from "./BookBar";
import { type BookLayout,barStyle,ColumnButton } from "./BookLayout";
import { Modes } from "./Modes";
import { effect,PanResponder,signal,Text,View,windowSize } from "nsh";
import { clickable, Button,row,hint,palette,HintView } from "../../Ui";
import type { createReader } from "../../reader";
import { displayTrail,tr } from "../i18n";
import { captureKey,commands,labels,type Command,type Controls } from "./controls";
type Reader=ReturnType<typeof createReader>;

export function SidebarGrip(p:{controls:Controls;size:()=>number}){
  let start=0;
  const drag=PanResponder.create({
    onStartShouldSetPanResponder:()=>true,
    onPanResponderGrant:()=>{start=p.size();},
    onPanResponderMove:(_,g)=>p.controls.sidebar.set(Math.round(Math.min(460,Math.max(190,start+g.dx)))),
    onPanResponderRelease:p.controls.save,
    onPanResponderTerminate:p.controls.save,
  }).panHandlers;
  return <View {...drag} testID="sidebar-grip" style={{width:5,cursor:"col-resize",backgroundColor:palette().side}} hoverStyle={{backgroundColor:palette().accent}}/>;
}

export function KeyOptions(p:{controls:Controls;phone?:boolean}){
  const c=p.controls, recording=signal<Command|null>(null), conflict=signal("");
  effect(()=>{
    const cmd=recording();
    if(!cmd)return;
    return captureKey(stroke=>{
      const other=commands.find(k=>k!==cmd&&c.keys()[k]===stroke);
      if(other){
        conflict.set(tr("已用于「{0}」，请换一个组合",tr(labels[other])));
        return;
      }
      if(c.setKey(cmd,stroke)){recording.set(null);conflict.set("");}
    });
  });
  function select(cmd:Command|null){conflict.set("");recording.set(cmd);}
  return <View style={{gap:10}}>
    <View style={row}>
      <Text style={{...hint(),flex:1}}>{tr("点击按键后按下新组合，自动保存。编辑文字时暂停快捷键。")}</Text>
      <Button id="keys-default" label={tr("恢复默认")} press={()=>{select(null);c.reset();}}/>
    </View>
    {!p.phone?<Text style={hint()}>{tr("F11 仍可全屏。系统保留的按键不能录制。")}</Text>:null}
    {commands.filter(k=>!p.phone||k!=="fullscreen"&&k!=="sidebar").map(k=><View style={{gap:5}}>
      <View style={{...row,minHeight:40,paddingBottom:5,borderBottomWidth:1,borderColor:palette().line}}>
        <Text style={{flex:1,color:palette().ink,fontSize:14}}>{tr(labels[k])}</Text>
        {recording()===k?<Button id="key-cancel" label={tr("取消")} press={()=>select(null)}/>:null}
        <View testID={"key-"+k} role="button" accessibilityLabel={tr(labels[k])+" · "+c.label(k)}
          onPress={()=>select(recording()===k?null:k)}
          hoverStyle={{backgroundColor:palette().tint}}
          style={{minWidth:122,alignItems:"center",paddingVertical:7,paddingHorizontal:12,borderWidth:1,
            borderColor:recording()===k?palette().accent:palette().border,backgroundColor:recording()===k?palette().tint:palette().raised,borderRadius:7,...clickable}}>
          <Text style={{fontSize:13,color:recording()===k?palette().accent:palette().ink}}>{recording()===k?tr("请按新快捷键"):c.label(k)}</Text>
        </View>
      </View>
      {recording()===k&&conflict()?<Text style={{...hint(),color:palette().danger}}>{conflict()}</Text>:null}
    </View>)}
  </View>;
}

export function ReadingTools(p:{r:Reader;tight:()=>boolean}){
  const r=p.r;
  return <View style={{...row,flex:1,gap:p.tight()?0:4}}>
    <View style={{flex:1}}/>
    {r.chapterIndex()>=0 && r.chapterList().length>1?<View style={{...row,gap:0}}>
      <Chapters r={r}/>
    </View>:null}
    <View style={{flex:1}}/>
    <AnnotationTools r={r}/>
  </View>;
}

function AnnotationTools(p:{r:Reader}){
  const s=p.r.study;
  return <View style={{...row,gap:4}}>
    <Button quiet id="add-memo" selected={s.drawer()} label={tr("批注")+(s.marks().length?" "+s.marks().length:"")}
      press={()=>{s.tools.dismiss();s.selection.set(null);if(s.drawer())s.hideDrawer();else s.showDrawer();}}/>
  </View>;
}

export function SectionBar(p:{r:Reader;layout:BookLayout;tight:()=>boolean;pinned:()=>boolean;toggle:()=>void;canPin:()=>boolean}){
  const r=p.r;
  const file=()=>r.current()?.name.split(/[\\/]/).pop()??"";
  const source=()=>[r.current()?.name,displayTrail(r.current())].filter(Boolean).join("   /   ");
  const jump=(i:number)=>{if(i!==r.chapterIndex())r.chapter(i-r.chapterIndex());};
  return <View style={barStyle(false)}>
    <View style={{...row,flex:1,gap:p.tight()?2:12}}>
      {!r.fromSearch()?<BookAction id="close" icon="back" label={r.backLabel()} compact={p.tight()} press={r.close}/>:null}
      {!p.tight()&&!r.fromSearch()?<View style={{width:1,height:16,backgroundColor:palette().border}}/>:null}
      <HintView testID="reading-source" role="button" onPress={()=>r.study.context.source(r.study.readingId())}
        hint={source()} accessibilityLabel={source()} style={{flexShrink:1,...clickable}}
        hoverStyle={{opacity:0.78}}>
        <Text style={{color:palette().body,fontSize:14,fontWeight:"500",numberOfLines:1}}>{file()}</Text>
      </HintView>
      {!r.controls.focus()?<OriginalNoteAction r={r}/>:null}
    </View>
    {r.chapterIndex()>=0&&r.chapterList().length>1?<View style={{...row,gap:4}}>
      {p.canPin()?<BookNavigation r={r} section physical={false} at={r.chapterIndex} total={r.chapterList().length} chapter={r.chapterIndex}
        pinned={p.pinned} toggle={p.toggle} jump={jump} select={jump}/>:<Chapters r={r}/>}
    </View>:null}
    <View style={{...row,flex:p.tight()?undefined:1,justifyContent:"flex-end",gap:p.tight()?0:6}}>
      <AnnotationTools r={r}/>
      <BookAction id="detail-actions" compact icon="more" label={tr("阅读操作")} press={()=>r.readingMenu()}/>
      {!r.pdfReading()&&!p.tight()&&windowSize().width>900?<ColumnButton section layout={p.layout}/>:null}
      <Modes r={r}/>
    </View>
  </View>;
}
