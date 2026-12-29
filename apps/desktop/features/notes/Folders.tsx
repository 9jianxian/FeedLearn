import {computed,List,signal,Text,View,keyboardFrame,windowSize} from "nsh";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import {Button,IconButton,focusRing,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";
import type {RangeRule} from "../reader/paths";
import {Choice,field,ShelfDialog,type Reader} from "./ShelfControls";

export function Collections(p:{r:Reader;library:string[];add:string[];directories:string[];reset:()=>void}){
  const x=p.r.paths,v=p.r.shelf,adding=!!(p.add.length||p.directories.length);
  const query=signal(""),draft=signal(""),deleting=signal(false);
  const edit=signal<RangeRule|null>(null),chosen=signal(new Set(p.add)),dirs=signal(new Set(p.directories));
  const editing=signal(false),over=signal(-1);
  const tight=()=>p.r.phone&&windowSize().height-keyboardFrame().height<440;
  const search=()=>query().trim().toLowerCase();
  const available=computed(()=>p.library.filter(name=>name.toLowerCase().includes(search())));
  const matches=computed(()=>x.rules().filter(item=>item.name.toLowerCase().includes(search())));
  const dynamic=(name:string)=>{for(const path of dirs())if(name.startsWith(path))return true;return false;};
  const count=computed(()=>p.library.reduce((n,name)=>n+Number(chosen().has(name)||dynamic(name)),0));
  function begin(rule?:RangeRule){
    edit.set(rule??null);query.set("");draft.set(rule?.name??"");deleting.set(false);x.error.set("");
    chosen.set(new Set(rule?.files??p.add));dirs.set(new Set(rule?.folders??p.directories));editing.set(true);
  }
  function show(name:string){
    v.collection.set(name);v.cancel();p.reset();
  }
  function finish(rule:RangeRule,oldName:string,remove=false){
    if(!x.change(rule,remove,oldName))return;
    if(v.collection()===oldName&&oldName)show(remove?"":rule.name);
    else if(adding)v.cancel();
    else show(remove?v.collection():rule.name);
  }
  function pick(rule:RangeRule){
    if(!adding){show(rule.name);return;}
    finish({...rule,files:[...new Set([...rule.files,...p.add])],folders:[...new Set([...rule.folders,...p.directories])]},rule.name);
  }
  function save(){
    const old=edit(),name=draft().trim();
    if(!name||name.length>Math.max(128,old?.name.length??0)){x.error.set(t("请检查组合名称","Check the name"));return;}
    finish({...old,name,files:[...chosen()],folders:[...dirs()]},old?.name??"");
  }
  function toggle(name:string){
    if(dynamic(name))return;
    const next=new Set(chosen());
    if(!next.delete(name))next.add(name);
    chosen.set(next);deleting.set(false);
  }
  const title=()=>editing()?(edit()?t("编辑组合","Edit collection"):t("新建组合","New collection")):
    adding?t("加入常用组合","Add to collection"):t("常用组合","Collections");
  const searching=()=>editing()?p.library.length>8:x.rules().length>7;
  return <ShelfDialog r={p.r} title={title()} menuWidth={editing()?426:278} heading={editing()||adding}
    height={editing()?534:Math.min(495,(p.r.phone?216:adding?91:126)+(searching()?50:0)+48*Math.max(1,x.rules().length))}>
    <View style={{flex:1,gap:8}}>
      {editing()?<Input testID="range-name" value={draft()} placeholder={t("组合名称，例如「运维知识」","Collection name")} onChange={e=>{draft.set(e.value);deleting.set(false);}} style={field()}/>:null}
      {searching()?<Input testID="group-query" placeholder={editing()?t("搜索笔记","Find notes"):t("搜索组合","Find collection")} value={query()} onChange={e=>query.set(e.value)} style={field()}/>:null}
      {editing()?<View style={{flex:1,gap:5}}>
        {!tight()?<Text style={small()}>{dirs().size?t("文件夹包含今后新增的笔记","Folders include future notes"):t("同一份笔记可加入多个组合","A note can belong to several collections")}</Text>:null}
        {!tight()?<Text style={{...small(),color:c().accent}}>{t("已选 ","Selected ")+count()+t(" 份资料"," notes")}</Text>:null}
        <List style={{flex:1}} each={[...[...dirs()].map(name=>({name,folder:true})),...available().map(name=>({name,folder:false}))]} estimatedItemSize={52}>
          {(item,i)=><View>
            {item().folder?<Choice id={"group-folder-"+i()} title={item().name} icon="folder" active press={()=>{
              const next=new Set(dirs());next.delete(item().name);dirs.set(next);
            }}/>:<View testID={"group-note-"+i()} role="button" accessibilityLabel={item().name}
              accessibilityState={{selected:chosen().has(item().name)||dynamic(item().name),disabled:dynamic(item().name)}}
              focusVisibleStyle={focusRing()} onPress={()=>toggle(item().name)} hoverStyle={{backgroundColor:c().hover}} pressedStyle={{backgroundColor:c().control}}
              style={{...row,minHeight:52,gap:12,paddingHorizontal:8,borderRadius:8,userSelect:"none",cursor:dynamic(item().name)?"default":"pointer"}}>
              <View style={{flex:1,gap:3}}>
                <Text style={{fontSize:15,color:c().ink,numberOfLines:1}}>{item().name.split("/").pop()}</Text>
                {item().name.includes("/")?<Text style={{...small(),numberOfLines:1}}>{item().name.slice(0,item().name.lastIndexOf("/"))}</Text>:null}
              </View>
              {dynamic(item().name)?<Text style={small()}>{t("随文件夹","In folder")}</Text>:null}
              <View style={{height:18,width:18,borderRadius:5,borderWidth:1,borderColor:chosen().has(item().name)||dynamic(item().name)?c().accent:c().strongBorder,alignItems:"center",justifyContent:"center"}}>
                {chosen().has(item().name)||dynamic(item().name)?<Icon name="tick" size={14} color={c().accent}/>:null}
              </View>
            </View>}
          </View>}
        </List>
      </View>:<View style={{flex:1,gap:4}}>
        {adding?<Text style={small()}>{p.directories.length?t("包含文件夹今后新增的笔记","Includes future notes"):t("已选 ","Selected ")+p.add.length+t(" 份资料"," notes")}</Text>:null}
        {!adding?<Choice id="group-all" title={t("全部资料","All notes")} icon="library" active={!v.collection()} press={()=>show("")}/>:null}
        {!matches().length?<Text style={small()}>{query()?t("没有匹配组合","No matches"):t("把经常一起读的笔记放在这里","Keep notes you read together here")}</Text>:null}
        <List style={{flex:1}} each={matches()} estimatedItemSize={48}>
          {(rule,i)=><View onMouseEnter={()=>over.set(i())} onMouseLeave={()=>over.set(-1)} style={{...row,height:48}}>
            <View style={{flex:1}}><Choice id={"group-path-"+i()} title={rule().name} icon="book" active={!adding&&v.collection()===rule().name} press={()=>pick(rule())}/></View>
            {!adding?<IconButton reveal={p.r.phone||over()===i()} id={"edit-group-"+i()} label={t("编辑组合","Edit collection")} icon="edit" press={()=>begin(rule())}/>:null}
          </View>}
        </List>
      </View>}
      {x.error()?<Text style={{...small(),color:c().danger}}>{x.error()}</Text>:null}
      {deleting()?<Text style={small()}>{t("只移除组合，笔记和阅读记录都会保留","Notes and history will stay in your library")}</Text>:null}
      {editing()?<View style={row}>
        {edit()?<Button id="delete-collection" quiet label={deleting()?t("确认移除","Confirm"):t("移除组合","Remove collection")} press={()=>deleting()?finish(edit()!,edit()!.name,true):deleting.set(true)}/>:null}
        <View style={{flex:1}}/>
        <Button primary id="range-save" disabled={!draft().trim()||!x.ready()||(!edit()&&!chosen().size&&!dirs().size)} label={t("保存","Save")} press={save}/>
      </View>:<Button id="group-new" primary={p.r.phone} quiet={!p.r.phone} disabled={!x.ready()} label={adding?t("新建组合并加入","Create and add"):t("新建组合","New collection")} press={()=>begin()}/>}
    </View>
  </ShelfDialog>;
}
