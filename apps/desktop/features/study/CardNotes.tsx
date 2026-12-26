import { Answers } from "./Answers";
import type {createReader} from "../../reader";
import { signal,Scroll,Text,View,windowSize } from "nsh";
import { IconButton,Button,hint,row,palette } from "../../Ui";
import {displayMemo} from "./Practice";
import { tr,local as t } from "../i18n";
import { Drafts,Editor } from "./StudyPanel";
import type { Study } from "./study";

export function CardNotes(p:{s:Study;r:ReturnType<typeof createReader>;phone?:boolean}){
  const s=p.s,shown=signal(false);
  return <View testID="card-notes" style={{flex:p.phone?1:undefined,width:p.phone?"100%":Math.min(344,Math.max(226,windowSize().width*.3)),
    backgroundColor:palette().raised,borderLeftWidth:1,borderColor:palette().line}}>
    <View style={{...row,height:56,paddingHorizontal:15,borderBottomWidth:1,borderColor:palette().line}}>
      <Text style={{fontSize:16,color:palette().ink,fontWeight:"700",flex:1}}>{s.editing()?tr("写下批注"):s.covers().length?t("批注与遮挡","Notes and answers"):tr("本卡批注")+(s.marks().length?"  "+s.marks().length:"")}</Text>
      <IconButton id="drawer-close" label={tr("关闭")} icon="close" press={s.hideDrawer}/>
    </View>
    <View style={{flex:1,padding:14,gap:12}}>
      {s.error()?<Text style={{...hint(),color:palette().danger}}>{s.error()}</Text>:null}
      {s.previewAnswer()?<View style={{flex:1,gap:12}}>
        <Answers r={p.r} shown={shown} reveal={()=>shown.set(true)}/>
        <Button id="try-reveal" primary label={shown()?t("再试一次","Try again"):t("显示答案","Show answers")} press={()=>shown.set(!shown())}/>
        <Button id="try-back" label={t("返回批注","Back to notes")} press={()=>{shown.set(false);s.previewAnswer.set(false);}}/>
      </View>:s.editing()?<Editor s={s} phone={p.phone}/>:<View style={{flex:1,gap:10}}>
        <Scroll style={{flex:1}}>
          <Drafts s={s} card={s.marks()[0]?.card??s.readingId()}/>
          {s.covers().length?<Text style={{...hint(),marginVertical:8}}>{t("回顾时遮挡","Hidden in review")+"  "+s.covers().length}</Text>:null}
          {s.covers().length&&p.r.prompts().count?<Button id="preview-answer" label={t("试一试","Preview answers")} press={()=>s.previewAnswer.set(true)}/>:null}
          {s.covers().map(m=><View style={{...row,gap:10,paddingVertical:8,borderBottomWidth:1,borderColor:palette().line}}>
            <Text style={{flex:1,color:palette().ink,fontSize:15,lineHeight:23,numberOfLines:3}}>{(p.r.prompts().missing.has(m.id)?t("原文已变，请重新选字 · ","No match. Select again · "):"")+m.quote}</Text>
            <Button id={"uncover-"+m.id} label={t("取消遮挡","Remove")} press={()=>s.removeCover(m)}/>
          </View>)}
          {s.covers().length&&s.marks().length?<Text style={{...hint(),marginTop:20,marginBottom:6}}>{tr("本卡批注")+"  "+s.marks().length}</Text>:null}
          {s.marks().map(m=><View style={{paddingVertical:12,gap:8,borderBottomWidth:1,borderColor:palette().line}}>
            {m.quote?<View role="button" testID={"excerpt-"+m.id} onPress={()=>s.focus.set({...m})}
              style={{borderLeftWidth:3,borderColor:m.anchor?"#e3b634":palette().border,paddingLeft:10,cursor:m.anchor?"pointer":"default"}}>
              <Text style={{fontWeight:"600",fontSize:14,lineHeight:22,color:palette().ink,numberOfLines:5}}>{m.quote}</Text>
            </View>:null}
            {m.memo?<Text style={{fontSize:14,lineHeight:22,color:palette().body,userSelect:"text"}}>{displayMemo(m.memo)}</Text>:null}
            <View style={{...row,gap:2}}>
              <View style={{flex:1}}/>
              {m.anchor?<IconButton id={"unmark-"+m.id} label={tr("取消高亮")} icon="eraser" press={()=>s.unhighlight(m)}/>:null}
              {s.hasDraft(m)?<Button id={"edit-"+m.id} label={tr("继续草稿")} press={()=>s.edit(m)}/>:<IconButton id={"edit-"+m.id} label={tr("编辑")} icon="edit" press={()=>s.edit(m)}/>}
              {s.remove()==="m"+m.id?<Button id={"remove-"+m.id} danger label={tr("确认删除")} press={()=>s.erase("m"+m.id,{op:"remove",id:m.id,card:m.card})}/>:
                <IconButton id={"delete-"+m.id} label={tr("删除")} icon="trash" press={()=>s.remove.set("m"+m.id)}/>}
            </View>
          </View>)}
        </Scroll>
        <Button id="new-memo" label={"＋  "+tr("新建批注")} primary press={s.newMemo}/>
        <Button id="all-memos" label={tr("高亮与批注")} press={()=>s.open("marks")}/>
      </View>}
    </View>
  </View>;
}
