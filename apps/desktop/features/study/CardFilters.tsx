import {signal,Text,View,windowSize,safeArea,keyboardFrame,Scroll} from "nsh";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import {Button,IconButton,palette as c,row,small} from "../../Ui";
import {BarAction,BarMenu,BarTab} from "../BarControls";
import {Choice,field,type Reader} from "../notes/ShelfControls";
import {ReaderPopup} from "../reader/ReaderPopup";
import {local as t,tr} from "../i18n";
import type {CardStatus} from "./cardManagement";

type Props={r:Reader};
function FilterMenu(p:Props){
  const r=p.r,s=r.study,m=s.manage;
  const query=signal("");
  const labels=()=>s.data().labels;
  const find=()=>labels().length>7;
  const matches=()=>labels().filter(l=>l[2].toLowerCase().includes(query().trim().toLowerCase()));
  const height=()=>Math.min(506,188+labels().length*46+(r.phone?20:0),
    Math.max(184,windowSize().height-(r.phone?keyboardFrame().height+safeArea().top+48:186)));
  const pick=(key:CardStatus)=>{s.scroll.cards.reset();s.cardStatus.set(s.cardStatus()===key?"all":key);};
  return <View testID="card-filter-body" style={{width:r.phone?"100%":Math.min(332,windowSize().width-26),height:height(),
    paddingHorizontal:r.phone?16:10,paddingTop:8,paddingBottom:r.phone?10+safeArea().bottom:8,gap:6}}>
    {find()?<Input testID="card-label-find" placeholder={t("搜索标签或收藏夹","Find a label or folder")} value={query()} onChange={e=>query.set(e.value)} style={field()}/>:null}
    <Scroll style={{flex:1}}>
      <Choice id="study-favorites" title={tr("我的收藏")} icon="bookmark" active={s.cardStatus()==="favorite"} press={()=>pick("favorite")}/>
      <Choice id="status-later" title={tr("稍后再看")} icon="clock" active={s.cardStatus()==="later"} press={()=>pick("later")}/>
      {labels().length?<Text style={{...small(),paddingLeft:10,paddingVertical:7,borderTopWidth:1,borderColor:c().line}}>{t("标签与收藏夹","Labels & folders")}</Text>:null}
      {find()&&!matches().length?<Text style={small()}>{t("没有匹配项","No matches")}</Text>:null}
      {matches().map(l=><Choice id={"filter-label-"+l[0]} icon={l[1]==="folder"?"folder":"tag"} title={l[2]}
        active={s.filters().has(l[0])} press={()=>{s.scroll.cards.reset();s.toggle(s.filters,l[0]);}}/>)}
    </Scroll>
    <View style={{...row,paddingHorizontal:6}}>
      {s.filters().size||s.cardStatus()==="later"||s.cardStatus()==="favorite"?<Button quiet id="card-filter-reset" label={tr("重置")}
        press={()=>{s.scroll.cards.reset();s.filters.set(new Set());if(["favorite","later"].includes(s.cardStatus()))s.cardStatus.set("all");}}/>:null}
      <View style={{flex:1}}/>
      <Text style={small()}>{s.rows().length+t(" 张卡片"," cards")}</Text>
      {r.phone?<Button id="filter-done" primary label={t("完成","Done")} press={m.dismiss}/>:null}
    </View>
  </View>;
}

export function CardFilters(p:Props){
  const r=p.r,s=r.study,m=s.manage,phone=r.phone;
  const status=s.cardStatus;
  const options=[["all",tr("全部")],["mastered",tr("已掌握")],["dismissed",tr("已隐藏")],["excluded",t("不参与随机","Skip shuffle")]] as const;
  const extra=()=>!!s.filters().size||status()==="favorite"||status()==="later";
  const condition=()=>!!s.query()||!!s.cardSource()||extra()||status()!=="all";
  const description=()=>[s.cardSource(),status()==="favorite"?tr("我的收藏"):status()==="later"?tr("稍后再看"):"",
    ...s.data().labels.filter(v=>s.filters().has(v[0])).map(v=>v[2])].filter(Boolean).join(" · ");
  const browse=()=>{
    const mode=status();
    if(mode==="excluded")r.showReferences();
    else if(mode==="mastered"||mode==="dismissed"){s.close();r.choose(mode);}
  };
  const canBrowse=()=>!m.picking()&&!s.query()&&!s.filters().size&&!s.cardSource()&&
    (status()==="mastered"||status()==="dismissed"||status()==="excluded"&&s.rows().some(c=>!c.dismissed));
  const showFilter=(open:boolean)=>{if(open)m.panel.set("filter");else if(m.panel()==="filter")m.dismiss();};
  return <View style={{gap:5}}>
    <View style={{...row,gap:phone?2:8}}>
      <View style={{...row,flex:1,height:phone?46:42,paddingLeft:12,paddingRight:3,gap:6,borderRadius:10,backgroundColor:c().raised}}>
        <Icon name="search" size={17} color={c().muted}/>
        <Input testID="study-find" value={s.query()} placeholder={phone?t("搜索卡片或来源","Find cards"):tr("按标题、章节或来源筛选")}
          onChange={e=>{s.scroll.cards.reset();s.query.set(e.value);}}
          style={{...field(),flex:1,paddingHorizontal:0,backgroundColor:"transparent"}}/>
        {s.query()?<IconButton icon="close" id="clear-card-query" label={t("清空搜索","Clear search")} press={()=>{s.query.set("");s.scroll.cards.reset();}}/>:null}
      </View>
      {phone?<BarAction touch id="card-filter" icon="filter" compact={windowSize().width<380} label={t("筛选","Filter")} selected={extra()} press={()=>showFilter(true)}/>:
        <BarMenu id="card-filter" icon="filter" label={t("筛选","Filter")} selected={extra()} open={m.panel()==="filter"} change={showFilter} content={()=><FilterMenu r={r}/>}/>}
      <BarAction touch={phone} id="card-multi" icon={m.picking()?"close":"check"} selected={m.picking()}
        label={m.picking()?tr("取消"):t("多选","Select")} press={()=>{if(m.picking())m.cancel();else{m.dismiss();m.picking.set(true);}}}/>
    </View>
    <View style={{...row,gap:4}}>
      <Scroll horizontal style={{flex:1,height:phone?44:38}}>
        <View style={{...row,gap:phone?10:20}}>
          {options.map(([key,label])=><BarTab touch={phone} id={"status-"+key} selected={status()===key||key==="all"&&(status()==="favorite"||status()==="later")} label={label}
            press={()=>{s.scroll.cards.reset();status.set(key);}}/>)}
        </View>
      </Scroll>
      {canBrowse()&&!phone?<BarAction id={status()==="excluded"?"reference-only":"nav-"+status()} icon="book" label={t("阅读这些卡片","Read cards")} press={browse}/>:null}
    </View>
    {condition()?<View style={{...row,gap:3,minHeight:phone?42:34}}>
      <Text style={{...small(),color:description()?c().accent:c().muted,flex:1,numberOfLines:1}}>
        {[description(),s.rows().length+t(" 张"," cards"),status()==="excluded"?t("仅本机","This device"):""].filter(Boolean).join(" · ")}
      </Text>
      {canBrowse()&&phone?<BarAction touch id={status()==="excluded"?"reference-only":"nav-"+status()} icon="book" label={t("阅读","Read")} press={browse}/>:null}
      <BarAction touch={phone} id="study-reset" icon="close" compact={phone} label={tr("清除筛选")} press={s.clearCards}/>
    </View>:null}
    {phone&&m.panel()==="filter"?<ReaderPopup phone label={t("筛选","Filter")} close={m.dismiss}><FilterMenu r={r}/></ReaderPopup>:null}
  </View>;
}
