import {cleanup,computed,safeArea,Scroll,signal,Text,View,windowSize,type ViewRef} from "nsh";
import {Footnotes,FootnotePage,footnoteColor} from "./Footnotes";
import {Dialog,Sheet} from "nsh/base";
import {clickable,Button,inlineRow as row,palette as c,popupSurface,small,PointerHint} from "../../Ui";
import {local as t,tr} from "../i18n";
import type {Study} from "../study/study";
import type {NoteLink,NoteContext} from "./noteContext";
import type {Card,createReader} from "../../reader";

export function InlineLink(p:{s:Study;id:number;link:NoteLink;label:string;size:number}){
  const ctx=p.s.context,foot=p.link.kind==="footnote";
  const nav=foot?Footnotes():undefined,key=p.link.target.toLowerCase();
  const page=FootnotePage();
  const point=signal({x:0,y:0});
  const number=()=>nav?.entries().get(key)?.number??(Object.keys(ctx.info(p.id).meta?.footnotes??{}).indexOf(key)+1||p.link.target);
  let node:ViewRef|undefined,untrack:(()=>void)|undefined;
  let held=false,timer:ReturnType<typeof setTimeout>|undefined;
  function leave(){
    clearTimeout(timer);
    if(ctx.panel()?.point===point)ctx.dismiss();
  }
  cleanup(()=>{leave();untrack?.();});
  return <View ref={n=>{node=n;untrack?.();untrack=nav?.track(key,n,false,page);}} copyText={p.label}
    accessibilityLabel={foot?t("脚注 ","Footnote ")+number():p.label} testID={(foot?"footnote-":"note-link-")+p.link.target} role="link"
    style={{verticalAlign:foot?"super":"middle",paddingHorizontal:foot?1:0,...clickable,maxWidth:windowSize().width*.66,borderRadius:3}}
    hoverStyle={{backgroundColor:c().tint}}
    onMouseEnter={p.s.phone?undefined:e=>{
      if(e.pressedButton)return;
      point.set(e.pagePosition);
      clearTimeout(timer);
      timer=setTimeout(()=>{if(!ctx.panel()&&!p.s.tools.popup())ctx.follow(p.id,p.link,true,point);},260);
    }} onMouseMove={p.s.phone?undefined:e=>e.pressedButton?leave():point.set(e.pagePosition)}
    onMouseLeave={p.s.phone?undefined:leave}
    onPressDown={()=>{held=false;}}
    onLongPress={p.s.phone?()=>{held=true;p.s.dismissPassage();ctx.follow(p.id,p.link,true);}:undefined}
    onPress={()=>{if(held)return;leave();p.s.dismissPassage();if(!nav?.visit(key,node,page))ctx.follow(p.id,p.link);}}>
    <Text style={{...clickable,fontSize:foot?Math.max(11,Math.round(p.size*.72)):p.size,color:foot?footnoteColor():c().accent,textDecorationLine:foot?"none":"underline",
      textDecorationColor:c().strongBorder,numberOfLines:1}}>{foot?String(number()):p.label}</Text>
  </View>;
}

function stamp(time:number){
  const d=new Date(time*1000),pad=(x:number)=>String(x).padStart(2,"0");
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes());
}
export function SourceFacts(p:{ctx:NoteContext;id:number}){
  const ctx=p.ctx,info=computed(()=>ctx.info(p.id));
  const times=computed(()=>{
    const card=ctx.card(p.id),data=info();
    const rows:[string,number|undefined][]=[
      [t("原文修改","Original modified"),card&&ctx.modified(card)],
      [t("首次导入","First imported"),data.imported],
      [t("库内更新","Library updated"),data.updated]
    ];
    return rows.flatMap(([label,v])=>typeof v==="number"&&v>0?[[label,stamp(v)]]:[]);
  });
  const checks=()=>info().checks;
  const labels:Record<string,string>={"标题":"Title","日期":"Date","作者":"Author","实验环境":"Environment","软件版本":"Software version","适用系统":"Platform","作者更新日期":"Author updated","标签":"Tags"};
  const field=(key:string,value:string)=><View style={{...row,alignItems:"flex-start",gap:14}}>
    <Text style={{...small(),width:100,lineHeight:21}}>{key}</Text>
    <Text style={{flex:1,fontSize:14,color:c().body,lineHeight:21,userSelect:"text"}}>{value}</Text>
  </View>;
  return <View testID="source-facts" style={{gap:8}}>
    {checks().map(mark=><View style={{padding:12,gap:6,borderRadius:8,backgroundColor:c().control}}>
      <Text style={{...small(),color:c().warning}}>{mark.revision!==info().revision?t("资料版本已变 · 请重新核实","Updated · verify again"):t("需要核实","Needs verification")}</Text>
      <Text style={{fontSize:15,lineHeight:22,color:c().body,userSelect:"text"}}>{mark.quote}</Text>
      <View style={{...row,justifyContent:"flex-end"}}><Button id={"verified-"+mark.id} quiet label={t("已核实","Verified")} press={()=>ctx.check({...mark,card:p.id},true)}/></View>
    </View>)}
    {Object.entries(info().meta?.fields??{}).map(([key,value])=>field(t(key,labels[key]??key),value))}
    {times().length?<View style={{gap:6,marginTop:4,paddingTop:12,borderTopWidth:1,borderColor:c().line}}>
      {times().map(([key,value])=>field(key,value))}
    </View>:null}
  </View>;
}

export function Pending(p:{s:Study;id:number}){
  return <>{p.s.context.pending(p.id)?<Text testID={"needs-check-"+p.id} onPress={()=>p.s.context.source(p.id)}
    style={{...small(),color:c().warning,...clickable,numberOfLines:1}}>{t("需要核实","Needs verification")}</Text>:null}</>;
}

function Preview(p:{ctx:NoteContext;card:Card;compact:boolean;index:number}){
  const summary=computed(()=>p.ctx.summary(p.card));
  return <View testID={"linked-note-"+p.index} role={p.compact?undefined:"button"} onPress={p.compact?undefined:()=>p.ctx.open(p.card)}
    style={{gap:5,padding:p.compact?0:11,borderRadius:9,...clickable}} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}}>
    <Text style={{...small(),numberOfLines:2}}>{[p.card.name,p.card.trail].filter(Boolean).join("  /  ")}</Text>
    <Text style={{color:c().ink,fontSize:16,fontWeight:"600",lineHeight:23}}>{p.card.title}</Text>
    <Text style={{color:c().body,fontSize:14,lineHeight:22,numberOfLines:p.compact?3:4}}>{summary()}</Text>
  </View>;
}

export function NotePanel(p:{s:Study;reader?:ReturnType<typeof createReader>}){
  const ctx=p.s.context,v=ctx.panel,phone=p.s.phone;
  const card=()=>ctx.card(v()?.id??0);
  const choices=()=>v()?.choices??[];
  const title=()=>v()?.kind==="source"?t("来源详情","Source details"):v()?.kind==="copy"?t("复制并附带出处","Copy with source"):
    v()?.kind==="footnote"?t("脚注","Footnote"):choices().length>1?t("选择笔记","Choose a note"):t("笔记预览","Note preview");
  const limit=signal(12);
  cleanup(ctx.dismiss);
  const content=(compact:boolean)=><View style={{gap:8}}>
    {v()?.kind==="source"&&card()?<View style={{gap:12}}>
      <Text style={{color:c().ink,fontSize:17,fontWeight:"600",userSelect:"text"}}>{card()!.title}</Text>
      <Text style={{...small(),userSelect:"text"}}>{[card()!.name,card()!.trail].filter(Boolean).join("  /  ")}</Text>
      {p.reader?.pdfReading()&&p.reader.current()?.name===card()!.name?<View style={{...row,gap:6}}>
        <Text testID="pdf-source-state" style={{...small(),flex:1}}>{p.reader.original.stored()?(p.reader.original.linked()?t("已关联原件并保存副本","Linked with saved copy"):t("已保存完整 PDF 副本","Full PDF saved")):
          p.reader.original.linked()?t("已关联本机原件","Linked on this device"):p.reader.original.available()?t("本次可用","Available this session"):t("原页需要关联本机文件","Link a local PDF to read pages")}</Text>
        {p.reader.original.stored()&&!p.reader.original.linked()&&!p.reader.original.url()?<Button id="pdf-source-locate" quiet label={t("关联原件","Locate PDF")} press={()=>{ctx.dismiss();p.reader?.paperView(true);}}/>:null}
        {p.reader.phoneOriginal()&&p.reader.original.linked()?<Button id="external-note" quiet label={t("外部打开","Open file")} press={()=>{const file=card()!.name;ctx.dismiss();p.reader?.viewOriginal(file);}}/>:null}
      </View>:null}
      <SourceFacts ctx={ctx} id={v()!.id}/>
    </View>:v()?.kind==="copy"?<View style={{gap:8}}>
      <Button id="source-copy-text" label={t("纯文本","Plain text")} press={()=>void ctx.copy(v()!.id,false)}/>
      <Button id="source-copy-md" label="Markdown" press={()=>void ctx.copy(v()!.id,true)}/>
    </View>:v()?.kind==="footnote"?<Text style={{color:c().body,fontSize:15,lineHeight:24,numberOfLines:compact?5:undefined,userSelect:"text"}}>{v()?.note}</Text>:
      choices().length?<View style={{gap:6}}>
        {choices().slice(0,compact?2:limit()).map((c,i)=><Preview ctx={ctx} index={i} card={c} compact={compact}/>)}
        {!compact&&choices().length>limit()?<Button id="more-targets" label={t("更多结果","More results")} press={()=>limit.set(limit()+12)}/>:null}
      </View>:<Text style={{color:c().muted,fontSize:14,lineHeight:22}}>{t("已导入的笔记中找不到这一节","No matching note or section in this library")}</Text>}
  </View>;
  const peekWidth=()=>Math.min(windowSize().width-32,340);
  const body=()=><View testID="note-panel" style={{width:Math.min(windowSize().width-(phone?16:36),490),maxHeight:windowSize().height*.68,
        backgroundColor:c().raised,padding:18,paddingBottom:18+(phone?safeArea().bottom:0),borderRadius:14,gap:12}}>
        <View style={{...row,justifyContent:"space-between"}}>
          <Text style={{fontSize:15,fontWeight:"600",color:c().ink}}>{title()}</Text>
          <Button id="dismiss-note-panel" quiet label={tr("关闭")} press={ctx.dismiss}/>
        </View>
        <Scroll style={{flexShrink:1,maxHeight:windowSize().height*.68-110-(phone?safeArea().bottom:0)}}>{content(false)}</Scroll>
      </View>;
  return <View style={{position:"absolute",width:0,height:0}}>
    {v()?.point?<PointerHint id="note-hint" point={v()!.point!()}>
      <View testID="note-peek" style={{...popupSurface(),pointerEvents:"none",width:peekWidth(),padding:15,borderRadius:12,backgroundColor:c().raised}}>
        {content(true)}
      </View>
    </PointerHint>:v()&&phone?<Sheet open closeOnSwipe onOpenChange={e=>{if(!e.open)ctx.dismiss();}} accessibilityLabel={title()}
      backdropStyle={{backgroundColor:c().dim}} popupStyle={{alignItems:"center",backgroundColor:c().raised,borderTopLeftRadius:20,borderTopRightRadius:20}}>
      <View style={{marginTop:8,width:36,height:4,borderRadius:2,backgroundColor:c().border}}/>
      {body()}
    </Sheet>:v()?<Dialog open closeOnBackdropPress animation="none" onOpenChange={e=>{if(!e.open)ctx.dismiss();}}
      backdropStyle={{backgroundColor:c().dim}} style={{alignItems:"center",paddingTop:Math.max(16,windowSize().height*.16)}}>
        {body()}
    </Dialog>:null}
  </View>;
}
