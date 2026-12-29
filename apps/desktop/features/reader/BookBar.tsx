import {linkedSignal,signal,Text,View,fontScale} from "nsh";
import {Input} from "nsh/base";
import {Icon,type Glyph} from "../../Art";
import {feedback,focusRing,IconButton,inlineRow as row,palette as c,Tip} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t} from "../i18n";
import {Chapters} from "./Chapters";
import {PagePicker} from "./PagePicker";

export function OriginalNoteAction(p:{r:ReturnType<typeof createReader>;book?:boolean}){
  const r=p.r;
  const missing=()=>r.phone?r.missingPhoneNote():r.missingNote()===r.current()?.name;
  const changed=()=>!p.book&&!r.phone&&r.changedNote()===r.current()?.name;
  function open(){
    const card=r.current();
    if(!card||r.launching())return;
    if(r.phone){
      if(missing())void r.repairPhoneNote();
      else if(r.phoneOriginal())r.viewOriginal(card.name);
    }else if(changed())r.refreshNote(card.name,card.id);
    else r.openNote(missing());
  }
  return r.canOpenNote()||r.phone&&(r.phoneOriginal()||missing())?
    <IconButton id={p.book?"book-open-note":changed()?"preview-changed":"open-note"} icon={changed()?"review":"external"}
      label={changed()?t("原件已修改 · 预览更新","Review changes"):missing()?t("重新关联原件…","Relink original…"):t("打开原始笔记","Open original note")}
      active={changed()||missing()} disabled={r.launching()} press={open}/>:null;
}

export function BookAction(p:{id:string;icon:Glyph;label:string;press:()=>void;compact?:boolean;phone?:boolean}){
  return <View testID={p.id} role="button" accessibilityLabel={p.label} tooltip={<Tip label={p.label}/>}
    onPress={p.press} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
    pressedStyle={{backgroundColor:c().control,opacity:0.76}}
    style={{...row,...feedback,cursor:"pointer",gap:6,justifyContent:"center",height:p.phone?44:34,minWidth:p.phone?44:34,
      paddingHorizontal:p.compact?0:10,borderRadius:8,backgroundColor:"transparent"}}>
    <Icon name={p.icon} color={c().body} size={p.phone?18:16}/>
    {!p.compact?<Text style={{color:c().body,fontSize:p.phone?14:13,fontWeight:"500",numberOfLines:1}}>{p.label}</Text>:null}
  </View>;
}

export function BookNavigation(p:{r:ReturnType<typeof createReader>;section?:boolean;physical:boolean;at:()=>number;total:number;chapter:()=>number;
  pinned:()=>boolean;toggle:()=>void;jump:(i:number)=>void;select:(i:number)=>void}){
  const phone=p.r.phone,editing=signal(false);
  // A typed jump target should not mask a newly selected chapter.
  const number=linkedSignal<string>(()=>{p.at();return "";});
  const valid=()=>/^\d+$/.test(number())&&+number()>0&&+number()<=p.total;
  const label=()=>p.physical?t("跳转到页码","Go to page"):t("跳转到章节","Go to section");
  let field:{blur():void}|undefined;
  function submit(){
    if(!valid())return;
    p.jump(+number()-1);number.set("");field?.blur();
  }
  return <View style={{...row,borderRadius:9,borderWidth:phone?0:1,borderColor:editing()?c().strongBorder:c().line,
    backgroundColor:phone?"transparent":c().raised}}>
    {phone?<Chapters r={p.r} selected={p.chapter} jump={p.select}/>:
      <View testID={p.section?"chapters":"book-chapters"} role="button" accessibilityLabel={t("目录","Contents")} accessibilityState={{expanded:p.pinned()}}
        focusVisibleStyle={focusRing()} tooltip={<Tip label={p.pinned()?t("收起目录","Hide contents"):t("展开目录","Show contents")}/>}
        onPress={()=>{number.set("");p.toggle();}} pressedStyle={{opacity:0.75}} hoverStyle={{backgroundColor:c().hover}}
        style={{...row,...feedback,height:34,gap:7,paddingHorizontal:11,cursor:"pointer",borderRadius:8,backgroundColor:p.pinned()?c().tint:"transparent"}}>
        <Icon name="contents" size={17} color={p.pinned()?c().accent:c().body}/>
        <Text style={{fontSize:14,color:p.pinned()?c().accent:c().body}}>{t("目录","Contents")}</Text>
      </View>}
    <View style={{height:15,width:1,backgroundColor:c().border}}/>
    {phone?<PagePicker physical={p.physical} total={p.total} at={p.at} jump={p.jump}/>:
      <View style={{...row,paddingLeft:3,paddingRight:valid()?1:12}}>
        <Input testID={p.section?"section-number":"book-number"} ref={v=>{field=v;}} accessibilityLabel={label()} tooltip={<Tip label={label()}/>}
          keyboardType="number-pad" returnKeyType="go" value={number()} placeholder={String(p.at()+1)}
          onSubmit={submit} onFocus={()=>editing.set(true)} onBlur={()=>editing.set(false)} onChange={e=>number.set(e.value)}
          style={{height:32,width:Math.max(28,Math.ceil(String(p.total).length*8*fontScale())+12),textAlign:"center",
            color:number()&&!valid()?c().danger:c().ink,placeholderColor:c().ink,backgroundColor:"transparent",fontSize:14}}/>
        <Text style={{color:c().muted,fontSize:13,fontVariant:"tabular-nums"}}>{"/  "+p.total}</Text>
        {valid()?<BookAction id={p.section?"section-jump":"book-jump"} icon="arrow" compact label={label()} press={submit}/>:null}
      </View>}
  </View>;
}
