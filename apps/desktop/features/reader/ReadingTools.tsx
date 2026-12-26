import { Chapters } from "./Chapters";
import { effect,PanResponder,signal,Text,View,windowSize } from "nsh";
import { Button,IconButton,row,hint,palette,Tip } from "../../Ui";
import type { createReader } from "../../reader";
import { tr } from "../i18n";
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
            borderColor:recording()===k?palette().accent:palette().border,backgroundColor:recording()===k?palette().tint:palette().raised,borderRadius:7,cursor:"pointer"}}>
          <Text style={{fontSize:13,color:recording()===k?palette().accent:palette().ink}}>{recording()===k?tr("请按新快捷键"):c.label(k)}</Text>
        </View>
      </View>
      {recording()===k&&conflict()?<Text style={{...hint(),color:palette().danger}}>{conflict()}</Text>:null}
    </View>)}
  </View>;
}

export function ReadingTools(p:{r:Reader;tight:()=>boolean}){
  const r=p.r,s=r.study,c=r.controls;
  const narrow=()=>p.tight()||windowSize().width<1020;
  return <View style={{...row,gap:narrow()?2:6,flexWrap:"wrap",justifyContent:"center"}}>
    {s.selection()?<View style={{...row,gap:3}}>
      <Button id="highlight" primary label={s.match()?tr("取消高亮"):tr("高亮")} press={()=>s.match()?s.unhighlight(s.match()!):s.annotate(true)}/>
      <Button id="cover-answer" label={s.coverLabel()} press={()=>s.toggleCover()}/>
      <View role="button" onPress={()=>s.selection.set(null)} style={{padding:3,cursor:"pointer"}} tooltip={<Tip label={tr("取消选区")}/>}>
        <Text style={hint()}>×</Text>
      </View>
    </View>:null}
    {narrow()?<IconButton id="add-memo" icon="memo" label={tr("批注")} press={()=>s.drawer()?s.hideDrawer():s.selection()?s.annotate():s.showDrawer()}/>:
    <Button id="add-memo" label={tr("批注")+(s.marks().length?" "+s.marks().length:"")} primary={s.drawer()} press={()=>s.drawer()?s.hideDrawer():s.selection()?s.annotate():s.showDrawer()}/>}
    {!(p.tight()&&s.selection()) && r.chapterIndex()>=0 && r.chapterList().length>1?<View style={{...row,gap:4}}>
      <Button id="prev-chapter" label={narrow()?"‹":tr("上一章")} disabled={r.chapterIndex()===0} press={()=>r.chapter(-1)}/>
      <Chapters r={r}/>
      <Button id="next-chapter" label={narrow()?"›":tr("下一章")} disabled={r.chapterIndex()===r.chapterList().length-1} press={()=>r.chapter(1)}/>
    </View>:null}
    {narrow()?<IconButton id="focus" icon="focus" label={c.focus()?tr("退出专注"):tr("专注")} press={()=>c.focus.set(!c.focus())}/>:
      <Button id="focus" label={c.focus()?tr("退出专注"):tr("专注")} primary={c.focus()} press={()=>c.focus.set(!c.focus())}/>}
    {r.phone?null:narrow()?<IconButton id="fullscreen" icon="fullScreen" label={tr("全屏")+" · "+c.label("fullscreen")} press={c.fullscreen}/>:
      <View tooltip={<Tip label={c.label("fullscreen")}/>}><Button id="fullscreen" label={tr("全屏")} press={c.fullscreen}/></View>}
  </View>;
}
