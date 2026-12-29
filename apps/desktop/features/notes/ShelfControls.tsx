import {computed,keyboardFrame,List,safeArea,Scroll,signal,Text,View,windowSize} from "nsh";
import {Input} from "nsh/base";
import {Icon,type Glyph} from "../../Art";
import {clickable,Button,IconButton,focusRing,palette as c,row,small} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t} from "../i18n";
import {ReaderPopup} from "../reader/ReaderPopup";

export type Reader=ReturnType<typeof createReader>;
export const field=()=>({height:42,borderRadius:9,fontSize:15,paddingHorizontal:12,backgroundColor:c().raised,color:c().ink,placeholderColor:c().muted});
export function ShelfDialog(p:{r:Reader;title:string;height:number;menuWidth?:number;heading?:boolean;children?:ReturnType<typeof View>}){
  const phone=p.r.phone,panel=p.r.shelf.panel();
  const close=()=>{if(panel===p.r.shelf.panel())p.r.shelf.panel.set("");};
  const height=()=>Math.min(p.height+(phone?safeArea().bottom:0),Math.max(172,windowSize().height-safeArea().top-(phone?keyboardFrame().height+44:42)));
  if(!phone&&p.menuWidth)return <View testID={"shelf-panel-"+panel}
    style={{width:Math.min(p.menuWidth,windowSize().width-30),height:Math.min(p.height,Math.max(166,windowSize().height-176)),padding:p.menuWidth<290?7:14,gap:8}}>
    {p.heading?<Text style={{fontSize:15,fontWeight:"600",color:c().ink,numberOfLines:1}}>{p.title}</Text>:null}
    {p.children}
  </View>;
  return <ReaderPopup phone={phone} label={p.title} panelHeight={height()} close={close}>
    <View testID={"shelf-panel-"+p.r.shelf.panel()} style={{width:"100%",maxWidth:500,height:height(),paddingHorizontal:phone?16:20,
      paddingTop:phone?4:12,paddingBottom:phone?safeArea().bottom+12:16,borderRadius:phone?0:15,gap:8,backgroundColor:c().surface}}>
      <View style={row}>
        <Text style={{color:c().ink,fontWeight:"600",fontSize:18,flex:1,numberOfLines:1}}>{p.title}</Text>
        <IconButton id="shelf-dismiss" icon="close" label={t("关闭","Close")} press={close}/>
      </View>
      {p.children}
    </View>
  </ReaderPopup>;
}

export function Choice(p:{id:string;title:string;icon?:Glyph;hint?:string;danger?:boolean;active?:boolean;press:()=>void}){
  return <View testID={p.id} role="button" accessibilityLabel={p.title} accessibilityState={{selected:p.active}} onPress={p.press}
    hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}} focusVisibleStyle={focusRing()}
    style={{...row,...clickable,height:46,borderRadius:8,gap:12,paddingHorizontal:10,backgroundColor:p.active?c().tint:"transparent"}}>
    {p.icon?<Icon name={p.icon} color={p.danger?c().danger:p.active?c().accent:c().muted} size={17}/>:null}
    <Text style={{flex:1,color:p.danger?c().danger:p.active?c().accent:c().ink,fontSize:15,numberOfLines:1}}>{p.title}</Text>
    {p.hint?<Text style={small()}>{p.hint}</Text>:null}
    {p.active?<Icon name="tick" size={16} color={c().accent}/>:null}
  </View>;
}

export function filterNames(){
  return {
    status:[t("全部","All"),t("未读","Unread"),t("在读","Reading"),t("读完","Finished")],
    source:[t("全部","All"),t("本地笔记","Notes"),t("订阅文章","Feeds")],
    age:[t("不限","Any time"),t("近 7 天","7 days"),t("近 30 天","30 days")]
  };
}

export function ShelfFilters(p:{r:Reader;count:()=>number;dirs:string[];reset:()=>void;saveFolders:()=>void}){
  const v=p.r.shelf,labels=p.r.study.data().labels;
  const page=signal<"folders"|"labels"|"">(""),query=signal(""),advanced=signal(!!v.age()||!!v.tag());
  const names=filterNames(),folders=()=>page()==="folders";
  function change(to:ReturnType<typeof page>){query.set("");page.set(to);}
  const options=(id:string,title:string,values:string[],value:typeof v.status)=><View style={{gap:6}}>
    <Text style={small()}>{title}</Text>
    <View style={{...row,flexWrap:"wrap",gap:4}}>
      {values.map((label,i)=><View role="button" testID={"shelf-"+id+"-"+i} accessibilityLabel={label} accessibilityState={{selected:value()===i}}
        onPress={()=>{value.set(i);p.reset();}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
        style={{borderRadius:8,backgroundColor:value()===i?c().tint:"transparent",...clickable,paddingHorizontal:10,justifyContent:"center",height:p.r.phone?40:34}}>
        <Text style={{fontSize:14,color:value()===i?c().accent:c().body,fontWeight:value()===i?"600":"400"}}>{label}</Text>
      </View>)}
    </View>
  </View>;
  const rows=computed(()=>{
    const list=folders()?p.dirs.map(name=>({name,id:0})):labels.map(l=>({name:l[2],id:l[0]}));
    return list.filter(item=>item.name.toLowerCase().includes(query().trim().toLowerCase()));
  });
  function toggle(item:{name:string;id:number}){
    if(item.id)v.tag.set(item.id===v.tag()?0:item.id);
    else{
      const next=new Set(v.folders());
      if(!next.delete(item.name))next.add(item.name);
      v.folders.set(next);
    }
    p.reset();
  }
  const updates=()=>p.r.paths.current(),clips=()=>p.r.paths.collected();
  const toggleSpecial=(kind:"updates"|"clips")=>{v.special.set(v.special()===kind?"":kind);p.reset();};
  const extra=()=>Number(!!updates().list.length)+Number(!!clips().length);
  return <ShelfDialog r={p.r} menuWidth={356} heading={!!page()} title={folders()?t("选择文件夹","Choose folders"):page()?t("标签与收藏夹","Labels"):t("筛选笔记","Filter notes")} height={page()?454:(advanced()?460:326)+(p.r.phone?76:0)+extra()*50}>
    <View style={{flex:1,gap:10}}>
      {page()?<View style={{flex:1,gap:6}}>
        <Input testID="shelf-filter-query" value={query()} placeholder={t("输入名称查找","Find by name")} onChange={e=>query.set(e.value)} style={field()}/>
        {!rows().length?<Text style={small()}>{t("没有匹配项","No matches")}</Text>:null}
        <List style={{flex:1}} each={rows()} estimatedItemSize={46}>
          {(item,i)=><Choice id={(folders()?"folder-filter-":"shelf-tag-")+i()} title={item().name} icon={folders()?"folder":"tag"}
            active={folders()?v.folders().has(item().name):item().id===v.tag()} press={()=>toggle(item())}/>}
        </List>
        <View style={row}>
          <Button quiet id="clear-folders" label={t("清除","Clear")} press={()=>{if(folders())v.folders.set(new Set());else v.tag.set(0);p.reset();}}/>
          <View style={{flex:1}}/>
          {folders()&&v.folders().size?<Button quiet id="save-folders" label={t("存为组合","Save collection")} press={p.saveFolders}/>:null}
          <Button primary id="filter-done" label={t("完成","Done")} press={()=>change("")}/>
        </View>
      </View>:<View style={{flex:1,gap:8}}>
        <Scroll style={{flex:1}}>
          <View style={{gap:10}}>
            {options("status",t("阅读进度","Progress"),names.status,v.status)}
            {options("source",t("来源","Source"),names.source,v.source)}
            {p.dirs.length?<Choice id="filter-folders" icon="folder" title={t("文件夹","Folders")} hint={v.folders().size?String(v.folders().size):t("全部","All")} press={()=>change("folders")}/>:null}
            {updates().list.length?<Choice id="latest-changes" icon="clock" title={t("最近更新","Recent changes")}
              hint={t("新增 ","New ")+updates().added+t(" · 修改 "," · Changed ")+updates().edited}
              active={v.special()==="updates"} press={()=>toggleSpecial("updates")}/>:null}
            {clips().length?<Choice id="clip-list" icon="memo" title={t("随手收集","Clips")} hint={String(clips().length)}
              active={v.special()==="clips"} press={()=>toggleSpecial("clips")}/>:null}
            <Choice id="filter-advanced" title={t("高级筛选","Advanced")} icon={advanced()?"up":"down"} press={()=>advanced.set(!advanced())}/>
            {advanced()?<View style={{gap:4}}>
              {options("age",t("导入时间","Imported"),names.age,v.age)}
              {labels.length?<Choice id="filter-labels" icon="tag" title={t("标签与收藏夹","Labels")} hint={labels.find(l=>l[0]===v.tag())?.[2]} press={()=>change("labels")}/>:null}
            </View>:null}
          </View>
        </Scroll>
        <View style={{...row,justifyContent:"space-between"}}>
          <Button quiet id="filter-reset" label={t("重置","Reset")} press={()=>{v.reset();p.reset();}}/>
          {p.r.phone?<Button primary id="filter-results" label={t("查看 ","Show ")+p.count()+t(" 份资料"," notes")} press={()=>v.panel.set("")}/>:<Text style={small()}>{p.count()+t(" 份笔记"," notes")}</Text>}
        </View>
      </View>}
    </View>
  </ShelfDialog>;
}
