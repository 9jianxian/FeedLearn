import { Answers } from "./Answers";
import {FormulaQuote} from "../reader/Formula";
import type {createReader} from "../../reader";
import { PanResponder,signal,Scroll,Text,View,windowSize } from "nsh";
import { IconButton,Button,hint,row,palette,popupSurface } from "../../Ui";
import { Icon } from "../../Art";
import {markStyle} from "./MarkStyle";
import {displayMemo,quoteRange,replacement,passageBlock,markKind} from "./Practice";
import { tr,local as t } from "../i18n";
import { Drafts,Editor } from "./StudyPanel";
import type { Study,Mark } from "./study";

export function RelinkBar(p:{s:Study}){
  const s=p.s;
  return <View style={{padding:10,gap:6,backgroundColor:palette().surface}}>
    <Text style={{...hint(),numberOfLines:2}}>{t("原摘录 · ","Previous · ")+s.binding()?.quote}</Text>
    <View style={{...row,gap:8}}>
      <Text style={{flex:1,color:palette().ink,numberOfLines:2}}>{s.selection()?.quote||t("请在本节重新选字","Select a passage here")}</Text>
      <Button id="cancel-relink" label={tr("取消")} press={()=>s.bind(null)}/>
      <Button id="apply-relink" primary disabled={!s.selection()} label={t("确认关联","Relink")} press={()=>s.relink(s.binding()!,s.selection())}/>
    </View>
  </View>;
}

function PassageRepair(p:{s:Study;r:ReturnType<typeof createReader>;m:Mark}){
  const m=p.m;
  const text=()=>p.r.noteBlocks()?.(passageBlock(m))??"";
  const match=()=>quoteRange(text(),m);
  const next=()=>replacement(text(),m);
  return m.anchor&&m.quote&&!match()?<View style={{gap:6,paddingVertical:8}}>
    <Text style={hint()}>{next()?t("核对新原文 · ","Check new text · ")+next()!.quote:t("找不到原位置，已保留摘录。","Original passage unavailable. Excerpt kept.")}</Text>
    <View style={{...row,gap:6,flexWrap:"wrap"}}>
      {next()?<Button id={"accept-link-"+m.id} label={t("使用这段","Use passage")} press={()=>p.s.relink(m,next())}/>:null}
      <Button id={"select-link-"+m.id} label={t("重新选字","Reselect")} press={()=>p.s.bind(m)}/>
    </View>
  </View>:null;
}

export function CardNotes(p:{s:Study;r:ReturnType<typeof createReader>;phone?:boolean;passageOnly?:boolean;height?:number}){
  const s=p.s,shown=signal(false);
  const formula=(m:Mark)=>p.r.noteBlocks()?.formula(m);
  const editingFormula=()=>s.editing()?formula(s.editing()!):undefined;
  const width=()=>Math.min(windowSize().width-24,Math.max(326,Math.min(392,Math.round(windowSize().width*.32))));
  const height=()=>p.height??Math.min(windowSize().height-88,Math.max(282,Math.min(480,Math.round(windowSize().height*.43))));
  const compact=()=>p.phone&&height()<280;
  const landscape=()=>p.phone&&height()<170&&!!s.editing();
  const point=signal<{x:number;y:number}|null>(null);
  const position=()=>{
    const x=windowSize().width-width(),y=windowSize().height-height();
    return {x:Math.min(x-12,Math.max(12,point()?.x??x-20)),y:Math.min(y-12,Math.max(62,point()?.y??y-20))};
  };
  let start={x:0,y:0};
  const drag=PanResponder.create({
    onStartShouldSetPanResponderCapture:e=>{
      const pos=position();start={x:pos.x-e.pageX,y:pos.y-e.pageY};return false;
    },
    onMoveShouldSetPanResponderCapture:(_,g)=>!p.phone&&g.numberActiveTouches===1&&Math.hypot(g.dx,g.dy)>4,
    onPanResponderMove:e=>point.set({x:e.pageX+start.x,y:e.pageY+start.y}),
  }).panHandlers;
  const sorted=()=>{
    const id=s.focus()?.id;
    return id?[...s.marks()].sort((a,b)=>Number(b.id===id)-Number(a.id===id)):s.marks();
  };
  return <View testID="card-notes" style={{...popupSurface(),position:"absolute",zIndex:12,height:height(),flexDirection:landscape()?"row":"column",
    backgroundColor:palette().raised,borderColor:palette().border,borderRadius:p.phone?18:14,
    boxShadow:p.phone?"0 -4px 20px #00000022":"0 8px 32px #00000038",
    ...(p.phone?{bottom:0,left:8,right:8}:{width:width(),left:position().x,top:position().y})}}>
    <View style={{...row,height:compact()?44:52,paddingLeft:landscape()?4:16,paddingRight:landscape()?0:8,gap:4}}>
      {!landscape()?<View {...drag} testID="notes-header" style={{...row,flex:1,height:"100%",cursor:p.phone?"default":"move"}}>
        <Icon name="memo" size={17} color={palette().note}/>
        <Text style={{fontSize:16,color:palette().ink,fontWeight:"600",flexShrink:1,numberOfLines:1}}>{editingFormula()?t("公式批注","Formula note"):s.editing()?.quote?t("选文批注","Passage note"):s.editing()?tr("写下批注"):s.covers().length?t("批注与遮挡","Notes and answers"):tr("本卡批注")+(s.marks().length?"  "+s.marks().length:"")}</Text>
        {s.editing()&&s.hasDraft(s.editing()!)?<Text style={{...hint(),fontSize:12,numberOfLines:1,flexShrink:1}}>{t("草稿已暂存","Draft saved")}</Text>:null}
      </View>:null}
      <IconButton id="drawer-close" label={tr("关闭")} icon="close" press={s.hideDrawer}/>
    </View>
    <View style={{flex:1,paddingHorizontal:p.phone?10:14,paddingTop:landscape()?8:0,paddingBottom:compact()?8:12,gap:compact()?4:10}}>
      {s.error()?<Text style={{...hint(),color:palette().danger,numberOfLines:compact()?2:undefined}}>{s.error()}</Text>:null}
      {s.previewAnswer()?<View style={{flex:1,gap:12}}>
        <Answers r={p.r} shown={shown} reveal={()=>shown.set(true)}/>
        <Button id="try-reveal" primary label={shown()?t("再试一次","Try again"):t("显示答案","Show answers")} press={()=>shown.set(!shown())}/>
        <Button id="try-back" label={t("返回批注","Back to notes")} press={()=>{shown.set(false);s.previewAnswer.set(false);}}/>
      </View>:s.editing()?<Editor s={s} formula={editingFormula()} phone={p.phone} dismissOnFinish={p.passageOnly} floating compact={compact()}/>:<View style={{flex:1,gap:10}}>
        <Scroll style={{flex:1}}>
          <Drafts s={s} card={s.marks()[0]?.card??s.readingId()}/>
          {s.covers().length?<Text style={{...hint(),marginVertical:8}}>{t("回顾时遮挡","Hidden in review")+"  "+s.covers().length}</Text>:null}
          {s.covers().length&&p.r.prompts().count?<Button id="preview-answer" label={t("试一试","Preview answers")} press={()=>s.previewAnswer.set(true)}/>:null}
          {s.covers().map(m=><View><View style={{...row,gap:10,paddingVertical:8,borderBottomWidth:1,borderColor:palette().line}}>
            <Icon name="hide" size={16} color={palette().cover}/>
            {formula(m)?<View style={{flex:1}}><FormulaQuote span={formula(m)!}/></View>:
              <Text style={{flex:1,color:palette().ink,fontSize:15,lineHeight:23,numberOfLines:3}}>{(p.r.prompts().missing.has(m.id)?t("原文已变，请重新选字 · ","No match. Select again · "):"")+m.quote}</Text>}
            <Button id={"uncover-"+m.id} label={t("取消遮挡","Remove")} press={()=>s.removeCover(m)}/>
          </View><PassageRepair r={p.r} s={s} m={m}/></View>)}
          {s.covers().length&&s.marks().length?<Text style={{...hint(),marginTop:20,marginBottom:6}}>{tr("本卡批注")+"  "+s.marks().length}</Text>:null}
          {sorted().map(m=><View style={{paddingVertical:12,gap:8,borderBottomWidth:1,borderColor:palette().line,
            backgroundColor:s.focus()?.id===m.id?palette().tint:palette().raised}}>
            {m.quote?<View role="button" testID={"excerpt-"+m.id} onPress={()=>{if(p.phone)s.hideDrawer();s.focus.set({...m});}}
              style={{borderLeftWidth:3,borderColor:markStyle(markKind(m)).ink,paddingLeft:10,userSelect:"none",cursor:m.anchor?"pointer":"default"}}>
              {formula(m)?<FormulaQuote span={formula(m)!}/>:<Text style={{fontWeight:"600",fontSize:14,lineHeight:22,color:palette().ink,numberOfLines:5}}>{m.quote}</Text>}
            </View>:null}
            <PassageRepair r={p.r} s={s} m={m}/>
            {m.memo?<Text style={{fontSize:14,lineHeight:22,color:palette().body,userSelect:"text"}}>{displayMemo(m.memo)}</Text>:null}
            <View style={{...row,gap:2}}>
              <View style={{flex:1}}/>
              {markKind(m)==="highlight"?<IconButton id={"unmark-"+m.id} label={tr("取消高亮")} icon="eraser" press={()=>s.unhighlight(m)}/>:null}
              {s.hasDraft(m)?<Button id={"edit-"+m.id} label={tr("继续草稿")} press={()=>s.edit(m)}/>:<IconButton id={"edit-"+m.id} label={tr("编辑")} icon="edit" press={()=>s.edit(m)}/>}
              {markKind(m)==="highlight"?null:s.remove()==="m"+m.id?<Button id={"remove-"+m.id} danger label={tr("确认删除")} press={()=>s.erase("m"+m.id,{op:"remove",id:m.id,card:m.card})}/>:
                <IconButton id={"delete-"+m.id} label={tr("删除")} icon="trash" press={()=>s.remove.set("m"+m.id)}/>}
            </View>
          </View>)}
        </Scroll>
        <Button id="new-memo" label={tr("新建批注")} primary press={()=>{if(!p.phone)s.selection.set(null);s.newMemo();}}/>
        <Button id="all-memos" label={t("我的摘录","My excerpts")} press={()=>s.open("marks")}/>
      </View>}
    </View>
  </View>;
}
