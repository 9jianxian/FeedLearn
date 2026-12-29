import {computed,effect,List,signal,Text,View,windowSize,type ListRef} from "nsh";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import {Button,feedback,focusRing,inlineRow as row,small,palette as c} from "../../Ui";
import type {Card} from "../../reader";
import {local as t} from "../i18n";
import {noteTree,outlineRows} from "../notes/outline";

export function BookSidebar(p:{section?:boolean;cards:Card[];heading:(index:number)=>string;at:()=>number;select:(i:number)=>void;
  width:number;closed:Set<string>;fold:(id:string)=>void;resize:(width:number)=>void}){
  const query=signal("");
  const needle=computed(()=>query().trim().toLowerCase());
  const width=()=>Math.min(p.width,Math.max(160,Math.floor(windowSize().width*0.36)));
  const tree=computed(()=>noteTree(p.cards,p.cards[0]?.name??""));
  const indices=computed(()=>new Map(p.cards.map((card,i)=>[card.id,i])));
  const rows=computed(()=>{
    const q=needle();
    // Search the whole note, including chapters inside a folded branch.
    if(q)return p.cards.flatMap((card,i)=>(p.heading(i)+" "+card.trail).toLowerCase().includes(q)?
      [{key:"hit-"+card.id,title:p.heading(i),start:i,end:i,depth:0,branch:false,folded:false}]:[]);
    return outlineRows(tree(),indices(),p.closed).map(v=>v.branch?v:{...v,title:p.heading(v.start)});
  });
  const active=computed(()=>rows().findIndex(v=>v.start<=p.at()&&v.end>=p.at()));
  let toc:ListRef|undefined;
  effect(()=>{
    const i=active();
    if(i>=0||needle())toc?.scrollToIndex({index:Math.max(0,i),animated:false,viewPosition:0.4});
  });
  const clear=()=>query.set("");
  return <View style={{...row,alignItems:"stretch"}}>
    <View testID={p.section?"section-sidebar":"book-sidebar"} style={{width:width(),borderRightWidth:1,borderColor:c().line,backgroundColor:c().surface}}>
      <View style={{...row,gap:6,margin:12,paddingLeft:10,borderRadius:8,backgroundColor:c().raised}}>
        <Icon name="search" size={15} color={c().faint}/>
        <Input testID={p.section?"toc-query":"book-toc-query"} value={query()} placeholder={t("搜索章节","Find chapter")} onChange={e=>query.set(e.value)}
          style={{flex:1,height:36,color:c().ink,placeholderColor:c().muted,fontSize:13,backgroundColor:"transparent"}}/>
        {query()?<View testID="book-toc-clear" role="button" accessibilityLabel={t("清空搜索","Clear search")} onPress={clear}
          style={{width:30,height:34,cursor:"pointer",alignItems:"center",justifyContent:"center"}} focusVisibleStyle={focusRing()}>
          <Icon name="close" size={14} color={c().muted}/>
        </View>:null}
      </View>
      {rows().length?<List testID="book-outline" ref={v=>{toc=v;}} each={rows()} keyExtractor={v=>v.key}
        initialScrollIndex={Math.max(0,active())} estimatedItemSize={48} style={{flex:1}}>
        {item=>{
          const current=()=>p.at()>=item().start&&p.at()<=item().end;
          return <View style={{...row,...feedback,height:46,marginVertical:1,marginHorizontal:8,borderRadius:current()?6:0,paddingRight:8,
            borderBottomWidth:current()?0:1,borderColor:c().line,
            paddingLeft:Math.min(4,item().depth)*10,backgroundColor:current()?c().tint:"transparent"}}
            hoverStyle={{backgroundColor:current()?c().tint:c().hover}}>
            {item().branch?<View role="button" testID={"fold-"+item().key} accessibilityLabel={item().folded?t("展开","Expand"):t("折叠","Collapse")}
              style={{width:26,height:44,cursor:"pointer",justifyContent:"center",alignItems:"center"}} focusVisibleStyle={focusRing()} onPress={()=>p.fold(item().key)}>
              <Icon name={item().folded?"right":"down"} size={14} color={c().muted}/>
            </View>:<View style={{width:12}}/>}
            <View role="button" testID={p.section&&!item().branch?"toc-"+item().start:"book-toc-"+item().key} onPress={()=>p.select(item().start)}
              focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.72}} accessibilityState={{selected:current()}}
              style={{flex:1,height:46,justifyContent:"center",cursor:"pointer"}}>
              <Text style={{fontSize:14,lineHeight:20,fontWeight:item().branch||current()?"600":"400",
                color:current()?c().accent:c().body,numberOfLines:2}}>{item().title}</Text>
            </View>
          </View>;
        }}
      </List>:<View style={{gap:8,alignItems:"center",paddingTop:16}}>
        <Text style={small()}>{t("没有匹配的章节","No matching chapters")}</Text>
        <Button id={p.section?"toc-reset":"book-toc-reset"} label={t("清空搜索","Clear search")} press={clear}/>
      </View>}
    </View>
    <View testID="toc-handle" style={{width:7,cursor:"col-resize"}} hoverStyle={{backgroundColor:c().tint}}
      onPanEnd={e=>p.resize(width()+e.translation.x)}/>
  </View>;
}
