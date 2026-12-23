import {computed,signal,Text,Scroll,View} from "nsh";
import {Input} from "nsh/base";
import {Button,hint,palette,row} from "../../Ui";
import type {Card,createReader} from "../../reader";
import type {Mark,Study} from "./study";
import {tr,local as t} from "../i18n";

export function mask(text:string){
  return text.replace(/\{\{([^{}]+)\}\}/g,"〔　　　　〕");
}
export function reference(card:Card){
  return "[["+card.id+"|"+(card.name+" · "+card.title).replace(/\]/g,"］")+"]]";
}
export function neighbors(id:number,marks:Mark[],cards:Map<number,Card>){
  const found=new Set<number>();
  for(const mark of marks){
    for(const match of mark.memo.matchAll(/\[\[(\d+)\|[^\]]+\]\]/g)){
      const target=cards.get(Number(match[1]));
      if(!target||reference(target)!==match[0])continue;
      if(id===target.id)found.add(mark.card);
      if(id===mark.card)found.add(target.id);
    }
  }
  found.delete(id);
  return [...found].map(key=>cards.get(key)).filter((c):c is Card=>!!c&&!c.dismissed);
}
export function markdown(marks:Mark[],cards:Map<number,Card>){
  const plain=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/([\\*_`#\[\]!])/g,"\\$1");
  return "# FeedLearn\n\n"+marks.map(m=>{
    const card=cards.get(m.card);
    return ["## "+plain(card?.title??""),plain(card?.name??""),m.quote?"> "+plain(m.quote).replace(/\n/g,"\n> "):"",plain(m.memo)].filter(Boolean).join("\n\n");
  }).join("\n\n---\n\n")+"\n";
}

export function PromptTools(p:{s:Study;mark:Mark;done:()=>void}){
  const s=p.s,q=signal(""),picker=signal(false);
  const matches=computed(()=>picker()?[...s.byId().values()].filter(c=>!c.dismissed&&c.id!==p.mark.card&&
    (c.name+" "+c.title).toLowerCase().includes(q().toLowerCase())).slice(0,6):[]);
  function append(text:string){
    const memo=s.draftText(p.mark);
    s.writeDraft(p.mark,memo+(memo?"\n":"")+text);
    picker.set(false);
    p.done();
  }
  return <View style={{gap:6}}>
    <View style={{...row,flexWrap:"wrap"}}>
      <View style={{flex:1}}><Button id="insert-blank" label={t("插入填空","Insert blank")} press={()=>append("{{"+(p.mark.quote||t("答案","Answer"))+"}}")}/></View>
      <View style={{flex:1}}><Button id="insert-link" label={t("关联卡片","Link card")} selected={picker()} press={()=>picker.set(!picker())}/></View>
    </View>
    <Text style={hint()}>{picker()?t("选择另一张卡片，可在“双向链接”中相互跳转。","Choose a card to navigate between the two in Links."):t("回想练习会隐藏双花括号里的答案。","Recall hides the answer inside double braces.")}</Text>
    {picker()?<View style={{gap:4}}>
      <Input testID="link-query" value={q()} onChange={e=>q.set(e.value)} placeholder={t("输入标题或来源","Title or source")} style={{height:36,paddingHorizontal:8,backgroundColor:palette().control,color:palette().ink}}/>
      {!matches().length?<Text style={hint()}>{t("没有匹配的其他卡片","No matching cards")}</Text>:null}
      <Scroll style={{maxHeight:132}}>{matches().map((c,i)=>
        <View role="button" testID={"link-pick-"+i} onPress={()=>append(reference(c))} style={{height:44,justifyContent:"center",cursor:"pointer"}}>
          <Text style={{...hint(),color:palette().accent,numberOfLines:1}}>{c.title+" · "+c.name}</Text>
        </View>)}</Scroll>
    </View>:null}
  </View>;
}

export function Related(p:{s:Study}){
  const s=p.s,id=signal(s.readingId());
  const choices=computed(()=>[...new Set(s.data().marks.map(m=>m.card))].filter(i=>s.byId().has(i)));
  const links=computed(()=>neighbors(id(),s.data().marks,s.byId()));
  return <Scroll style={{flex:1}}>
    <View style={{gap:10}}>
      <Text style={{color:palette().ink,fontSize:17,fontWeight:"600"}}>{s.byId().get(id())?.title}</Text>
      <Text style={hint()}>{t("此卡引用和引用此卡的笔记","Incoming and outgoing links")}</Text>
      {links().map(c=><View role="button" testID={"linked-"+c.id} onPress={()=>s.locate(c.id)} style={{paddingVertical:10,cursor:"pointer"}}>
        <Text style={{fontSize:16,color:palette().accent}}>{c.title+" · "+c.name}</Text>
      </View>)}
      {!links().length?<Text style={hint()}>{t("编辑批注时，点“更多”再选“关联卡片”。","In the editor, choose More, then Link card.")}</Text>:null}
      <Text style={{...hint(),paddingTop:12,borderTopWidth:1,borderColor:palette().line}}>{t("切换笔记","Choose another note")}</Text>
      {choices().slice(0,100).map(i=><View role="button" onPress={()=>id.set(i)} style={{paddingVertical:10,cursor:"pointer"}}>
        <Text style={{color:palette().body,fontSize:15}}>{s.byId().get(i)?.title}</Text>
      </View>)}
    </View>
  </Scroll>;
}

export function Practice(p:{s:Study;close:()=>void}){
  const s=p.s;
  const deck=s.results().filter(m=>!s.byId().get(m.card)?.dismissed&&(mask(m.memo)!==m.memo||m.quote&&m.memo));
  const index=signal(0),shown=signal(false);
  const current=()=>deck[index()];
  const prompt=()=>mask(current().memo)!==current().memo?mask(current().memo):current().quote;
  const answer=()=>current().memo.replace(/\{\{([^{}]+)\}\}/g,"$1");
  function rate(i:number){
    if(!shown()||!current()||!s.practice(current().card,i))return;
    shown.set(false);index.set(index()+1);
  }
  return <View style={{flex:1,gap:12}}>
    {current()?<View style={{flex:1,gap:10}}>
      <Text style={hint()}>{(index()+1)+" / "+deck.length+"   "+s.byId().get(current().card)?.title}</Text>
      <Scroll style={{flex:1}}>
        <Text style={{color:palette().ink,fontSize:19,lineHeight:32,backgroundColor:palette().raised,padding:18,borderRadius:10}}>{prompt()}</Text>
        {shown()?<Text style={{color:palette().accent,fontSize:18,lineHeight:30,padding:18,borderRadius:10,marginTop:12,backgroundColor:palette().tint}}>{answer()}</Text>:null}
      </Scroll>
      {shown()?<View style={{gap:8}}>
        <Text style={hint()}>{t("评分会更新原卡的复习时间。","Rating updates the original card’s schedule.")}</Text>
        <View style={{...row,flexWrap:"wrap"}}>{(["忘记了","有印象","已掌握"] as const).map((title,i)=>
          <Button id={"practice-rate-"+i} label={tr(title)} press={()=>rate(i)}/>)}</View>
      </View>:<Button id="practice-show" primary label={t("查看答案","Show answer")} press={()=>shown.set(true)}/>}
    </View>:<Text style={hint()}>{deck.length?t("本轮练习完成","Session complete"):t("编辑批注时，点“更多”插入填空，或为摘录写下批注。","Use {{answer}} in a note, or annotate an excerpt.")}</Text>}
    <Button id="practice-close" label={t("返回批注","Back to notes")} press={p.close}/>
  </View>;
}
