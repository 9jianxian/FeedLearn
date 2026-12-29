import {computed,List,signal,Text,View} from "nsh";
import {Input} from "nsh/base";
import {Icon,type Glyph} from "../../Art";
import {clickable,Button,IconButton,focusRing,row,palette as c,small} from "../../Ui";
import {BarAction,BarTab} from "../BarControls";
import {SidePanel} from "../SidePanel";
import {showMenu} from "../ActionMenu";
import {Choice,field} from "../notes/ShelfControls";
import {tr,local as t} from "../i18n";
import {colors,Tones} from "./Tags";
import {leaf,parentPath,type Label} from "./labelTree";
import type {Study} from "./study";

type Props={s:Study;phone:boolean};
type Item=ReturnType<ReturnType<Study["tree"]>["rows"]>[number];
type Command={id:string;label:string;glyph:Glyph;group:string;onSelect:()=>void};

function LabelRow(p:Props&{item:Item;menu:(l:Label,point?:{x:number;y:number})=>void}){
  const s=p.s,hover=signal(false),l=()=>p.item.label,key=()=>l()[0],folder=()=>l()[1]==="folder";
  const expanded=()=>!s.folded().has(key());
  return <View onMouseEnter={()=>hover.set(true)} onMouseLeave={()=>hover.set(false)}
    onContextMenu={e=>{if(!p.phone)p.menu(l(),e.pagePosition);}} hoverStyle={{backgroundColor:c().hover}}
    style={{...row,gap:2,height:p.phone?58:52,paddingLeft:Math.min(p.item.depth,5)*(p.phone?12:20)+4,paddingRight:4,borderRadius:10}}>
    {p.item.branch?<IconButton id={"label-toggle-"+key()} icon={expanded()?"down":"right"} label={p.item.title}
      press={()=>s.toggle(s.folded,key())}/>:folder()&&!s.query()?<View style={{width:p.phone?44:34}}/>:null}
    <View testID={"label-open-"+key()} role="button" accessibilityLabel={l()[2]} focusVisibleStyle={focusRing()}
      onPress={()=>s.selectLabel(key())} onLongPress={()=>{if(p.phone)p.menu(l());}}
      pressedStyle={{backgroundColor:c().tint}} style={{...row,flex:1,gap:12,height:"100%",...clickable,borderRadius:9,paddingHorizontal:8}}>
      {folder()?<Icon name="folder" color={colors[l()[3]]} size={19}/>:<View style={{width:11,height:11,borderRadius:6,backgroundColor:colors[l()[3]]}}/>}
      <Text style={{fontSize:15,color:c().ink,flex:1,numberOfLines:1}}>{p.item.title}</Text>
      <Text style={{...small(),fontVariant:"tabular-nums"}}>{s.tree().members.get(key())?.size??0}</Text>
    </View>
    <IconButton id={"label-more-"+key()} icon="more" label={t("更多操作","More")} reveal={p.phone||hover()} press={()=>p.menu(l())}/>
  </View>;
}

export function Labels(p:Props){
  const s=p.s,panel=s.labelPanel,folder=()=>s.labelMode()==="folder",parent=signal(""),target=signal(0),search=signal("");
  const active=()=>s.data().labels.find(l=>l[0]===s.id());
  const rows=computed(()=>s.tree().rows(s.labelMode(),s.query(),s.folded()));
  const name=()=>folder()?tr("收藏夹"):tr("标签");
  function change(kind:Label[1]){
    s.scroll.labels.reset();s.query.set("");s.labelMode.set(kind);s.error.set("");
  }
  const close=()=>{s.error.set("");panel.set("");s.resetLabel();};
  function edit(label?:Label,under=""){
    s.error.set("");s.resetLabel(label);s.kind.set(s.labelMode());parent.set(under);
    if(label&&folder()){parent.set(parentPath(label[2]));s.name.set(leaf(label[2]));}
    panel.set("edit");
  }
  function commands(l:Label):Command[]{
    const actions:Command[]=[{id:"label-edit-"+l[0],label:folder()?t("编辑或移动","Edit or move"):tr("编辑"),glyph:"edit",group:"edit",onSelect:()=>edit(l)}];
    if(folder()&&l[2].split("/").length<8)actions.push({id:"label-child",label:t("新建子收藏夹","New subfolder"),glyph:"plus",group:"edit",onSelect:()=>edit(undefined,l[2])});
    if(!folder()&&s.data().labels.some(v=>v[1]==="tag"&&v[0]!==l[0]))actions.push({id:"label-merge",label:t("合并到其他标签","Merge into another tag"),glyph:"tag",group:"edit",
      onSelect:()=>{s.resetLabel(l);target.set(0);search.set("");panel.set("merge");}});
    actions.push({id:"label-del-"+l[0],label:tr("删除"),glyph:"trash",group:"delete",onSelect:()=>{s.resetLabel(l);panel.set("remove");}});
    return actions;
  }
  function menu(l:Label,point?:{x:number;y:number}){
    if(p.phone){s.resetLabel(l);panel.set("menu");}
    else showMenu(commands(l),point);
  }
  function save(){
    if(folder()&&s.name().includes("/")){s.error.set(t("请用上级收藏夹选择层级，名称中不能包含 /","Choose the parent separately. Names cannot contain /"));return;}
    const path=parent();
    s.saveLabel(path);
    if(!s.error()){
      const next=new Set(s.folded());
      for(const [id,kind,title] of s.data().labels)if(kind==="folder"&&(title===path||path.startsWith(title+"/")))next.delete(id);
      s.folded.set(next);s.query.set("");close();
    }
  }
  function confirm(){
    if(panel()==="merge")s.mergeTags(target());
    else s.erase("l"+s.id(),{op:"deleteLabel",id:s.id()},true);
    if(!s.error())close();
  }
  const candidates=()=>s.data().labels.filter(l=>l[1]===s.labelMode()&&l[0]!==s.id()&&
    (!folder()||!l[2].startsWith((active()?.[2]??"")+"/")&&l[2].split("/").length<8));
  const choices=()=>candidates().filter(l=>l[2].toLowerCase().includes(search().toLowerCase().trim()));
  const title=()=>panel()==="menu"?s.name():panel()==="parent"?t("上级收藏夹","Parent folder"):panel()==="merge"?t("合并标签","Merge tags"):
    (panel()==="remove"?tr("删除"):s.id()?tr("编辑"):tr("新建"))+name();
  const destination=()=>s.data().labels.find(l=>l[0]===target())?.[2]??"";
  const top=t("顶层","Top level");
  return <View style={{flex:1,gap:10}}>
    <View style={{...row,gap:18}}>
      <BarTab touch={p.phone} id="label-tag" label={tr("标签")} selected={!folder()} press={()=>change("tag")}/>
      <BarTab touch={p.phone} id="label-folder" label={tr("收藏夹")} selected={folder()} press={()=>change("folder")}/>
      <View style={{flex:1}}/>
      <BarAction touch={p.phone} id="label-new" icon="plus" label={tr("新建")} press={()=>edit()}/>
    </View>
    <View style={{...row,gap:4,backgroundColor:c().raised,borderRadius:10,paddingHorizontal:12}}>
      <Icon name="search" size={17} color={c().muted}/>
      <Input testID="label-query" value={s.query()} onChange={e=>{s.scroll.labels.reset();s.query.set(e.value);}}
        placeholder={folder()?t("搜索收藏夹","Find folders"):t("搜索标签","Find tags")} style={{...field(),flex:1,backgroundColor:"transparent"}}/>
      {s.query()?<IconButton id="label-clear" icon="close" label={t("清空","Clear")} press={()=>{s.query.set("");s.scroll.labels.reset();}}/>:null}
    </View>
    {rows().length?<List testID="label-list" contentOffset={s.scroll.labels.start()} onScroll={s.scroll.labels.scroll}
      style={{flex:1}} each={rows()} estimatedItemSize={p.phone?58:52} keyExtractor={v=>String(v.label[0])}>
      {v=><LabelRow s={s} item={v()} phone={p.phone} menu={menu}/>}
    </List>:<View style={{flex:1,alignItems:"center",justifyContent:"center",gap:12}}>
      <Icon name={folder()?"folder":"tag"} size={26} color={c().muted}/>
      <Text style={small()}>{s.query()?t("没有匹配项","No matches"):folder()?t("新建收藏夹，整理已收藏的卡片","Create a folder for saved cards"):t("阅读时也可以给卡片加标签","You can also tag cards while reading")}</Text>
    </View>}
    {panel()?<SidePanel id="label-panel" phone={p.phone} title={title()} close={close}
      height={panel()==="edit"?folder()?310:252:panel()==="menu"?232:panel()==="remove"?222:436}>
      <View style={{gap:14}}>
        {s.error()?<Text style={{...small(),color:c().danger}}>{s.error()}</Text>:null}
        {panel()==="menu"&&active()?<View>{commands(active()!).map(a=><Choice id={a.id} title={a.label} icon={a.glyph} press={a.onSelect}/>)}</View>:null}
        {panel()==="edit"?<View style={{gap:16}}>
          <Input testID="label-name" value={s.name()} onChange={e=>s.name.set(e.value)} placeholder={folder()?t("收藏夹名称","Folder name"):tr("标签名称")} style={field()}/>
          {folder()?<Choice id="label-parent" title={t("上级收藏夹","Parent folder")} hint={parent()?leaf(parent()):top}
            press={()=>{search.set("");panel.set("parent");}}/>:null}
          <Tones s={s}/>
          <View style={{...row,justifyContent:"flex-end"}}>
            <Button id="label-cancel" quiet label={tr("取消")} press={close}/>
            <Button id="label-save" primary label={s.id()?tr("保存"):tr("新建")} disabled={!s.name().trim()} press={save}/>
          </View>
        </View>:null}
        {panel()==="remove"?<View style={{gap:18}}>
          <Text style={{fontSize:15,lineHeight:23,color:c().body}}>{t("删除「"+s.name()+"」？将解除关联，保留卡片、收藏和子分类。","Remove “"+s.name()+"”? Cards, favorites and subfolders are kept.")}</Text>
          <View style={{...row,justifyContent:"flex-end"}}><Button id="label-cancel" quiet label={tr("取消")} press={close}/>
            <Button id="label-confirm" danger label={tr("确认删除")} press={confirm}/></View>
        </View>:null}
        {panel()==="parent"||panel()==="merge"?<View style={{gap:8}}>
          {panel()==="merge"?<Text style={{...small(),lineHeight:21}}>{t("将「"+s.name()+"」合并到"+(target()?"「"+destination()+"」":"所选标签")+"，保留所有关联并移除原标签。","Move all links from “"+s.name()+"” to the chosen tag, then remove the old tag.")}</Text>:null}
          {candidates().length>7?<Input testID="label-target-search" value={search()} onChange={e=>search.set(e.value)} placeholder={t("搜索","Search")} style={field()}/>:null}
          {folder()?<Choice id="label-root" title={top} active={!parent()} press={()=>{parent.set("");panel.set("edit");}}/>:null}
          {choices().map(l=><Choice id={"label-target-"+l[0]} title={l[2]} icon={l[1]} active={folder()?parent()===l[2]:target()===l[0]}
            press={()=>{if(folder()){parent.set(l[2]);panel.set("edit");}else target.set(l[0]);}}/>)}
          {panel()==="merge"?<Button id="label-confirm" danger disabled={!target()} label={t("确认合并","Confirm merge")} press={confirm}/>:null}
        </View>:null}
      </View>
    </SidePanel>:null}
  </View>;
}
