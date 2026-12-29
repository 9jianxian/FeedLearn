import {computed,keyboardFrame,safeArea,Scroll,Text,View,windowSize} from "nsh";
import type {Glyph} from "../../Art";
import {Button,IconButton,palette as c,row,small} from "../../Ui";
import {showMenu} from "../ActionMenu";
import {Choice,type Reader} from "../notes/ShelfControls";
import {ReaderPopup} from "../reader/ReaderPopup";
import {local as t,tr} from "../i18n";
import type {Flag} from "./cardManagement";

type Props={r:Reader};
type Part="flags"|"labels"|"more"|"card";
type Action={id:string;label:string;glyph:Glyph;group:string;onSelect:()=>void};
export const restoreName=(status:Flag)=>({favorite:tr("取消收藏"),later:t("移出稍后","Remove"),dismissed:tr("恢复显示"),
  mastered:tr("取消掌握"),excluded:t("恢复随机","Restore")})[status];
const flags=()=>[
  ["favorite","bookmark",tr("收藏"),tr("取消收藏")],["later","clock",tr("稍后再看"),tr("移出稍后再看")],
  ["mastered","check",tr("掌握"),tr("取消掌握")],["dismissed","hide",tr("隐藏"),tr("恢复显示")],
  ["excluded","shuffle",t("不参与随机阅读","Skip in shuffle"),t("恢复随机阅读","Include in shuffle")]
] as const;

function actions(r:Reader,part:Part):Action[]{
  const s=r.study,m=s.manage,targets=m.targets(),out:Action[]=[];
  if(!targets.length)return out;
  if(part==="labels"){
    const counts=new Map<number,number>();
    for(const card of targets)for(const key of s.selectedLabels().get(card.id)??[])counts.set(key,(counts.get(key)??0)+1);
    for(const [id,kind,name] of s.data().labels){
      const count=counts.get(id)??0,folder=kind==="folder",title=(folder?"▸ ":"# ")+name;
      if(count<targets.length)out.push({id:"assign-"+id,label:title,glyph:folder?"folder":"tag",group:"add",
        onSelect:()=>m.apply(id,true,t("已加入 ","Added to ")+name)});
      if(count)out.push({id:"unassign-"+id,label:t("移出 ","Remove from ")+title,glyph:"restore",group:"remove",
        onSelect:()=>m.apply(id,false,t("已移出 ","Removed from ")+name)});
    }
    out.sort((a,b)=>Number(a.group==="remove")-Number(b.group==="remove"));
    if(!out.length)out.push({id:"create-category",label:t("新建标签或收藏夹","Create a tag or folder"),glyph:"tag",group:"add",
      onSelect:()=>{m.dismiss();if(s.opened())s.show("labels");else s.open("labels");}});
    return out;
  }
  flags().forEach(([key,glyph,yes,no],i)=>{
    if(part==="more"&&i<3||part==="flags"&&i>=3)return;
    const group=i<2?"save":i===2?"study":"visibility";
    for(const value of [true,false]){
      if(!targets.some(card=>m.has(card,key)!==value))continue;
      const label=value?yes:no;
      out.push({id:"batch-choice-"+(2*i+Number(!value)),label,glyph:value?glyph:"restore",group,
        onSelect:()=>m.apply(key,value,label)});
    }
  });
  if(part==="card")out.push({id:"open-card-labels",label:t("标签与收藏夹","Tags & folders"),glyph:"tag",
    group:"labels",onSelect:()=>{if(!s.opened())s.prepareShelf();m.panel.set("labels");}});
  return out;
}

export function openActions(r:Reader,part:Part,id=0,point?:{x:number;y:number}){
  const m=r.study.manage;
  m.one.set(id);
  if(r.phone)m.panel.set(part);
  else showMenu(actions(r,part),point);
}

export function DirectAction(p:Props&{id:number;status:Flag}){
  return <Button quiet id={(p.status==="excluded"?"include-shuffle-":"card-restore-")+p.id} label={restoreName(p.status)}
    press={()=>{const m=p.r.study.manage;m.one.set(p.id);m.apply(p.status,false,restoreName(p.status));}}/>;
}

function ActionPanel(p:Props){
  const r=p.r,s=r.study,m=s.manage;
  const part=()=>m.panel() as Part;
  const choices=computed(()=>actions(r,part()));
  const title=()=>part()==="card"?m.targets()[0]?.title??tr("整理此卡"):part()==="labels"?t("标签与收藏夹","Tags & folders"):
    (part()==="flags"?t("标记","Mark"):t("更多操作","More actions"))+" · "+m.targets().length+t(" 张"," cards");
  const height=()=>Math.min(windowSize().height-safeArea().top-keyboardFrame().height-48,
    (r.phone?90+safeArea().bottom:84)+choices().length*48+(s.error()?44:0));
  return <ReaderPopup phone={r.phone} panelHeight={height()} label={title()} close={m.dismiss}>
    <View testID="card-action-panel" style={{height:Math.max(156,height()),width:r.phone?"100%":Math.min(378,windowSize().width-32),
      borderRadius:16,paddingHorizontal:14,paddingTop:r.phone?2:10,paddingBottom:r.phone?safeArea().bottom+12:12,backgroundColor:c().surface,gap:4}}>
      <View style={row}>
        {part()==="labels"&&m.one()?<IconButton id="back-card-actions" icon="back" label={tr("返回")} press={()=>m.panel.set("card")}/>:null}
        <Text style={{flex:1,fontWeight:"600",fontSize:16,color:c().ink,numberOfLines:1,paddingLeft:6}}>{title()}</Text>
        <IconButton id="batch-cancel" icon="close" label={tr("关闭")} press={m.dismiss}/>
      </View>
      {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
      <Scroll style={{flex:1}}>
        {choices().map((a,i)=><View style={{borderTopWidth:i&&a.group!==choices()[i-1]?.group?1:0,borderColor:c().line}}>
          <Choice id={a.id} title={a.label} icon={a.glyph} press={a.onSelect}/>
        </View>)}
      </Scroll>
    </View>
  </ReaderPopup>;
}

// Hosts outside the library (quick edit) and in the card list share the same commands.
export function CardOverlays(p:Props&{inList?:boolean}){
  const s=p.r.study,m=s.manage;
  const here=()=>!!p.inList===s.opened()&&(!s.opened()||s.tab()==="cards");
  return <View style={{position:"absolute",left:0,right:0,bottom:0,zIndex:42}}>
    {here()&&m.panel()&&m.panel()!=="filter"?<ActionPanel r={p.r}/>:null}
    {here()&&m.undo()&&!m.panel()&&(!s.opened()||!m.picking())?<View testID="card-result" style={{...row,alignSelf:"center",maxWidth:"96%",marginBottom:p.inList?6:p.r.phone?106:72,
      paddingLeft:16,paddingRight:4,backgroundColor:c().ink,borderRadius:12}}>
      <Text style={{fontSize:14,color:c().surface,flexShrink:1,numberOfLines:1}}>{m.undo()?.label}</Text>
      <View role="button" testID="card-undo" onPress={m.revert} style={{padding:12,cursor:"pointer"}}>
        <Text style={{color:c().surface,fontSize:14,fontWeight:"600"}}>{t("撤销","Undo")}</Text>
      </View>
    </View>:null}
  </View>;
}
