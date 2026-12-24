import {computed,PanResponder,signal,Text,View} from "nsh";
import {Input} from "nsh/base";
import {Button,small,row,palette as c} from "../../Ui";
import type {PreferencesStore} from "../settings/preferences";
import {local as t} from "../i18n";

type Sort={paths:string[];items:[string,string][]};
export function cleanPath(path:string){
  return path.split("/").map(s=>s.trim()).filter(Boolean).join("/");
}
export function renameTree(sort:Sort,from:string,to:string){
  const inside=(v:string)=>v===from||v.startsWith(from+"/");
  const replace=(v:string)=>inside(v)?to+v.slice(from.length):v;
  const paths=sort.paths.map(replace);
  if(!from||!to||inside(to)||new Set(paths).size!==paths.length||paths.some(v=>v.length>128))return null;
  return {paths,items:sort.items.map(([name,v]):[string,string]=>[name,replace(v)])};
}
export function shelfFolders(prefs:PreferencesStore,scope:string,portable?:{load:()=>string|null;save:(s:string)=>void}){
  const key="feedlearn.shelves.v1:"+scope;
  const sort=signal<Sort>({paths:[],items:[]}),path=signal(""),draft=signal(""),error=signal(""),open=signal(false);
  const map=computed(()=>new Map(sort().items));
  const matches=(name:string)=>!path()||map().get(name)===path()||map().get(name)?.startsWith(path()+"/");
  let dirty=false,writes=Promise.resolve();
  const stored=portable?.load();
  void (stored!=null?Promise.resolve(stored):prefs.getItem(key)).then(raw=>{
    if(!raw||dirty)return;
    const data=JSON.parse(raw);
    if(Array.isArray(data.paths)&&data.paths.every((s:unknown)=>typeof s==="string")&&Array.isArray(data.items)&&data.items.every((e:unknown)=>Array.isArray(e)&&e.length===2&&e.every(s=>typeof s==="string"))){
      sort.set(data);
      if(portable&&stored==null)portable.save(raw);
    }
  }).catch(()=>error.set(t("无法读取本机书架","Cannot read local folders")));
  function save(next:Sort){
    dirty=true;error.set("");
    if(portable){
      try{portable.save(JSON.stringify(next));sort.set(next);}
      catch{error.set(t("未能保存分组","Cannot save folders"));}
      return;
    }
    sort.set(next);
    writes=writes.then(()=>prefs.setItem(key,JSON.stringify(next))).catch(()=>error.set(t("本机书架保存失败","Cannot save local folders")));
  }
  function move(names:string[],target:string){
    const items=new Map(sort().items);
    names.forEach(name=>target?items.set(name,target):items.delete(name));
    const paths=[...sort().paths];
    let part="";
    for(const p of target.split("/")){
      part=part?part+"/"+p:p;
      if(part&&!paths.includes(part))paths.push(part);
    }
    save({paths,items:[...items]});draft.set("");path.set(target);
  }
  function rename(){
    const next=renameTree(sort(),path(),cleanPath(draft()));
    if(!next){error.set(t("请换一个名称或层级","Choose a different name or path"));return;}
    save(next);path.set(cleanPath(draft()));draft.set("");
  }
  function shift(i:number,step:number){
    const paths=sort().paths.slice(),to=Math.min(paths.length-1,Math.max(0,i+step));
    if(to!==i){paths.splice(to,0,paths.splice(i,1)[0]);save({...sort(),paths});}
  }
  return {sort,path,draft,open,error,map,matches,move,rename,shift};
}
type Folders=ReturnType<typeof shelfFolders>;
function Handle(p:{f:Folders;i:number}){
  const y=signal(0);
  const drag=PanResponder.create({
    onStartShouldSetPanResponder:()=>true,onPanResponderMove:(_,g)=>y.set(g.dy),
    onPanResponderRelease:(_,g)=>{y.set(0);p.f.shift(p.i,Math.round(g.dy/46));},
    onPanResponderTerminate:()=>y.set(0)
  }).panHandlers;
  return <View {...drag} testID={"drag-path-"+p.i} style={{width:40,height:42,alignItems:"center",justifyContent:"center",cursor:"move",transform:[{translateY:y()}]}}>
    <Text style={{color:c().accent,fontSize:20}}>{"≡"}</Text>
  </View>;
}
export function FolderPanel(p:{f:Folders;names:string[];done:()=>void}){
  const f=p.f,editing=()=>!!p.names.length;
  function choose(target:string){if(editing()){f.move(p.names,target);p.done();}else f.path.set(target);}
  return <View style={{gap:6}}>
    <Text style={small()}>{editing()?t("选择移入的分组","Move into a group"):t("书架分组 · 拖动左侧把手排序","Folders · Drag the handles to sort")}</Text>
    <View style={{...row,flexWrap:"wrap",gap:4}}>
      <Input testID="path-name" placeholder={t("例如 技术/开发","e.g. Books/Art")} value={f.draft()} onChange={e=>f.draft.set(e.value.slice(0,128))} style={{minWidth:110,height:40,flex:1,color:c().ink,backgroundColor:c().side,paddingHorizontal:8,borderRadius:6}}/>
      <Button id="folder-create" label={editing()?t("新建并移入","Create & move"):t("新建","Create")} disabled={!cleanPath(f.draft())} press={()=>{f.move(p.names,cleanPath(f.draft()));if(editing())p.done();}}/>
      {!editing()&&f.path()?<Button id="folder-rename" label={t("改名","Rename")} disabled={!cleanPath(f.draft())} press={f.rename}/>:null}
    </View>
    {f.error()?<Text style={{...small(),color:c().danger}}>{f.error()}</Text>:null}
    <Button id="folder-all" label={editing()?t("移出分组","Ungroup"):t("所有分组","All folders")} selected={!f.path()} press={()=>choose("")}/>
    {f.sort().paths.map((v,i)=><View style={{...row,height:46,gap:4}}>
      {!editing()?<Handle f={f} i={i}/>:null}
      <View role="button" testID={"path-"+i} onPress={()=>choose(v)} style={{flex:1,justifyContent:"center",height:44,cursor:"pointer",borderBottomWidth:1,borderColor:c().line}}>
        <Text style={{fontSize:15,color:f.path()===v?c().accent:c().ink,numberOfLines:1}}>{v}</Text>
      </View>
    </View>)}
  </View>;
}
