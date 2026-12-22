import { PanResponder,signal,Text,View,windowSize } from "nsh";
import { Input } from "nsh/base";
import { Button,IconButton,row,hint,palette,Tip } from "../../Ui";
import type { createReader } from "../../reader";
import { tr } from "../i18n";
import { commands,type Controls } from "./controls";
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

export function KeyOptions(p:{controls:Controls}){
  const c=p.controls,conflict=signal(false);
  const labels=["收藏","稍后再看","掌握","隐藏"] as const;
  return <View style={{gap:12}}>
    <Text style={hint()}>{tr("输入单个英文字母更改快捷键。编辑文字时暂停阅读快捷键。")}</Text>
    {commands.map((k,i)=><View style={row}>
      <Text style={{flex:1,color:palette().ink}}>{tr(labels[i])}</Text>
      <Input testID={"key-"+k} value={c.keys()[k].toUpperCase()} onChange={e=>{
        const letter=e.value.slice(-1);conflict.set(!c.setKey(k,letter));
      }} style={{width:58,height:32,paddingHorizontal:12,color:palette().ink,backgroundColor:palette().side,borderRadius:6}}/>
    </View>)}
    {conflict()?<Text style={{...hint(),color:palette().danger}}>{tr("请使用尚未分配的英文字母")}</Text>:null}
    <Button id="keys-default" label={tr("恢复默认")} press={()=>{conflict.set(false);c.reset();}}/>
    <Text style={hint()}>{tr("↑ ↓ 翻页 · Enter 全文 · Esc 返回 · ← → 切换章节 · F11 全屏")}</Text>
    <Text style={hint()}>{tr("回顾时按 1、2、3 可快速反馈。")}</Text>
    <Text style={hint()}>{tr("Ctrl+B 侧栏 · Ctrl+K 搜索 · Ctrl+O 导入 · Ctrl+, 设置")}</Text>
    <Text style={hint()}>{tr("Ctrl+Shift+K 知识管理 · Ctrl+Shift+T 后台任务")}</Text>
  </View>;
}

export function ReadingTools(p:{r:Reader;tight:()=>boolean}){
  const r=p.r,s=r.study,c=r.controls;
  const narrow=()=>p.tight()||windowSize().width<1020;
  return <View style={{...row,gap:6}}>
    {s.selection()?<View style={{...row,gap:3}}>
      <Button id="highlight" primary label={s.match()?tr("取消高亮"):tr("高亮")} press={()=>s.match()?s.unhighlight(s.match()!):s.annotate(true)}/>
      <View role="button" onPress={()=>s.selection.set(null)} style={{padding:3,cursor:"pointer"}} tooltip={<Tip label={tr("取消选区")}/>}>
        <Text style={hint()}>×</Text>
      </View>
    </View>:null}
    <Button id="add-memo" label={tr("批注")+(s.marks().length?" "+s.marks().length:"")} primary={s.drawer()} press={()=>s.drawer()?s.hideDrawer():s.showDrawer()}/>
    {!(p.tight()&&s.selection()) && r.chapterIndex()>=0 && r.chapterList().length>1?<View style={{...row,gap:4}}>
      <Button id="prev-chapter" label={narrow()?"‹":tr("上一章")} disabled={r.chapterIndex()===0} press={()=>r.chapter(-1)}/>
      <Button id="next-chapter" label={narrow()?"›":tr("下一章")} disabled={r.chapterIndex()===r.chapterList().length-1} press={()=>r.chapter(1)}/>
    </View>:null}
    {p.tight()?<IconButton id="focus" icon="focus" label={c.focus()?tr("退出专注"):tr("专注")} press={()=>c.focus.set(!c.focus())}/>:
      <Button id="focus" label={c.focus()?tr("退出专注"):tr("专注")} primary={c.focus()} press={()=>c.focus.set(!c.focus())}/>}
    {p.tight()?<IconButton id="fullscreen" icon="fullScreen" label={tr("全屏")+" · F11"} press={c.fullscreen}/>:
      <View tooltip={<Tip label="F11"/>}><Button id="fullscreen" label={tr("全屏")} press={c.fullscreen}/></View>}
  </View>;
}
