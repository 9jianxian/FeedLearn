import {computed,List,signal,Text,View,windowSize} from "nsh";
import {Input} from "nsh/base";
import {Icon} from "../../Art";
import {Button,IconButton,SelectBox,focusRing,row,palette as c,small} from "../../Ui";
import {tr,local as t} from "../i18n";
import {BarAction,BarMenu,BarTab} from "../BarControls";
import {SidePanel} from "../SidePanel";
import {ReaderPopup} from "../reader/ReaderPopup";
import {Choice,field,type Reader} from "./ShelfControls";

type Props={r:Reader};
type Note=ReturnType<Reader["notes"]["imports"]>[number];
const fileName=(item:Note)=>item.relative?.split("/").pop()||(item.name.startsWith("Clips/")?item.name.slice(6):item.name);
const rootName=(root:string)=>root.split(/[\\/]/).filter(Boolean).pop()||root;
const clip=(item:Note)=>item.name.startsWith("Clips/");
const modeName=(value:string)=>value==="manual"?t("手动检查","Manual"):value==="auto"?t("自动更新","Auto-update"):t("仅提醒","Notify only");

function status(r:Reader,item:Note){
  if(clip(item))return t("保存在知识库中，无需关联原件","Stored in this library");
  const v=r.notes.report(item);
  if(!v)return r.notes.checking()?t("正在检查…","Checking…"):t("未检查","Unchecked");
  return {ok:t("原件可用","Available"),denied:r.phone?t("无法读取，请检查授权或存储服务","Check permission or provider"):t("暂时无法读取，请检查设备连接和权限","Check drive and access"),
    offline:t("磁盘未连接，连接后请重新检查","Reconnect the drive and check again"),changed:t("原件有更新","Content changed"),unlinked:t("本机未关联","Not linked here"),
    missing:t("找不到原件，请检查位置和设备连接","Check the original location and drive")}[v.state];
}

function NoteDetail(p:Props&{item:Note}){
  const r=p.r,n=r.notes,item=()=>p.item,close=()=>n.detail.set(null);
  const more=signal(false),info=()=>n.report(item()),state=()=>info()?.state;
  const pdf=()=>/\.pdf$/i.test(item().name),linked=()=>state()==="ok"||state()==="changed";
  const index=()=>n.filtered().findIndex(v=>v.id===item().id);
  const location=()=>info()?.location||(!r.phone&&item().root?item().root+" / "+item().relative:item().relative||"");
  const update=()=>state()==="denied"?(r.phone?t("重新授权","Grant access"):t("重新选择原件","Choose original")):state()==="unlinked"?t("关联本机原件","Link on this device"):
    state()==="missing"?t("查找原件","Find original"):t("预览更新","Preview update");
  function check(){
    const it=item();
    if(it.root)n.folder(it.root,false);
    else if(!linked()){close();n.repairList.set([it]);}
    else n.update(it.name);
  }
  function launch(){
    const name=item().name;
    if(pdf()&&!r.phone)r.readSource(name,true);
    else n.launch(name,false);
  }
  return <SidePanel id="source" phone={r.phone} title={fileName(item())} close={close} height={more()?566:454}>
    <View style={{gap:12}}>
      {location()?<Text style={{...small(),lineHeight:20,userSelect:"text"}}>{location()}</Text>:null}
      <Text style={small()}>{[clip(item())?t("随手收集","Clips"):item().root?rootName(item().root!):tr("单文件导入"),item().active+tr(" 张卡片"),
        info()&&pdf()?(info()?.copy?t("已保存 PDF 副本","PDF saved"):t("未保存 PDF 副本","No PDF copy")):""].filter(Boolean).join(" · ")}</Text>
      <Text testID="source-state" style={{fontSize:14,color:info()&&!linked()&&!clip(item())?c().warning:c().body}}>{status(r,item())}</Text>
      <View style={{paddingTop:6,borderTopWidth:1,borderColor:c().line}}>
        {!clip(item())&&linked()?<Choice id="source-launch" icon="external" title={pdf()&&!r.phone?t("查看 PDF 原页","View PDF pages"):t("打开原件","Open original")} press={launch}/>:null}
        {!clip(item())&&!linked()?<Choice id="source-recheck" icon="review" title={t("重新检查","Recheck")} press={()=>n.audit(item().id)}/>:null}
        {!clip(item())&&state()!=="offline"&&(item().root||info())?<Choice id={item().root?"source-scan":"note-reimport-"+index()} icon={linked()?"review":"restore"}
          title={item().root?t("检查文件夹更新","Check folder updates"):update()} press={check}/>:null}
        {item().active?<Choice id="source-cards" icon="stream" title={t("管理卡片","Manage cards")} press={()=>r.sourceCards(item().name)}/>:null}
        {item().archived?<Choice id={"note-archive-"+index()} icon="archive" title={tr("归档 ")+item().archived} press={()=>n.archive(item().name)}/>:null}
        {!clip(item())&&/\.(pdf|md|markdown)$/i.test(item().name)?<Choice id={"note-images-"+index()} icon="photos" title={pdf()?t("PDF 副本","PDF copy"):tr("插图管理")} press={()=>{const it=item();close();n.manage(it);}}/>:null}
        <Choice id="source-more" icon="more" title={t("更多操作","More actions")} press={()=>more.set(!more())}/>
        {more()?<View style={{borderTopWidth:1,borderColor:c().line}}>
          {!linked()&&info()&&state()!=="offline"&&!item().root&&!clip(item())?<Choice id="source-preview-file" icon="file" title={t("选择文件预览更新","Choose file to update")} press={()=>n.update(item().name)}/>:null}
          {linked()&&!clip(item())?<Choice id="source-recheck" title={t("重新检查","Recheck")} icon="review" press={()=>n.audit(item().id)}/>:null}
          {item().root?<Choice id="source-directory" title={t("所属文件夹","Parent folder")} icon="folder" press={()=>{const path=item().root!;close();n.directory.set(path);}}/>:null}
          {item().active?<Choice id="source-read" title={tr("阅读")} icon="book" press={()=>r.readSource(item().name)}/>:null}
          <Choice id={"note-delete-"+index()} title={t("从知识库删除","Remove from library")} icon="trash" press={()=>{const it=item();close();n.deleting.set([it]);}}/>
        </View>:null}
      </View>
    </View>
  </SidePanel>;
}

function FolderDetail(p:Props&{count:number}){
  const r=p.r,n=r.notes,f=r.folder,w=f.watch,path=n.directory(),more=signal(false),options=signal(false);
  const missing=()=>w.reports().some(v=>v.root===path&&v.unavailable);
  const start=(value:string,repair=false)=>n.folder(value,repair);
  const modes=["manual","notify","auto"] as const;
  return <SidePanel id="directory" phone={r.phone} title={rootName(path)} close={()=>n.directory.set("")} height={options()?536:more()?494:382}>
    <View style={{gap:12}}>
      {!r.phone?<Text style={{...small(),lineHeight:20,userSelect:"text"}}>{path}</Text>:null}
      <Text style={small()}>{p.count+tr(" 份笔记")}</Text>
      {missing()||w.error()?<Text style={{...small(),color:c().warning}}>{w.error()||t("目录暂时不可用，请检查连接或授权","Check drive or permission")}</Text>:null}
      <View style={{paddingTop:6,borderTopWidth:1,borderColor:c().line}}>
        <Choice id="directory-scan" icon="review" title={t("检查更新","Check updates")} press={()=>start(path)}/>
        <Choice id="directory-mode" icon="clock" title={t("更新方式","Updates")} hint={modeName(w.mode(path))} press={()=>{options.set(!options());more.set(false);}}/>
        {options()?<View style={{paddingHorizontal:8,backgroundColor:c().raised,borderRadius:10,paddingBottom:10}}>
          {modes.map(k=><Choice id={"mode-"+k} title={modeName(k)} active={w.mode(path)===k}
            press={()=>{w.configure(path,k);if(!w.error())options.set(false);}}/>)}
          <Text style={{...small(),lineHeight:19,paddingHorizontal:10}}>{t("监测每 5 分钟检查一次。自动更新仅限已导入的纯文字笔记，新增文件、移动、冲突和归档需确认。","Checks every 5 minutes. Only safe text edits are automatic. New files, moves, conflicts and archives require review.")}</Text>
        </View>:null}
        <Choice id="directory-list" icon="file" title={t("查看包含的笔记","View notes")} press={()=>n.openRoot(path)}/>
        {missing()&&r.phone?<Choice id="directory-grant" icon="restore" title={t("重新授权原目录","Grant access again")} press={()=>start("")}/>:null}
        <Choice id="directory-more" icon="more" title={t("更多操作","More actions")} press={()=>{more.set(!more());options.set(false);}}/>
        {more()?<View style={{borderTopWidth:1,borderColor:c().line}}>
          <Choice id="source-move" icon="folder" title={t("迁移原件位置…","Relocate originals…")} press={()=>start(path,true)}/>
          {r.phone&&!missing()?<Choice id="directory-grant" icon="restore" title={t("重新授权原目录","Grant access again")} press={()=>start("")}/>:null}
        </View>:null}
      </View>
    </View>
  </SidePanel>;
}

type Source={path:string;count:number;item?:Note};
function SourceRow(p:Props&{source:Source;i:number}){
  const r=p.r,n=r.notes,w=r.folder.watch,hover=signal(false),path=()=>p.source.path,item=()=>p.source.item;
  const chosen=()=>!!item()&&n.checked().has(item()!.id);
  const warning=()=>{
    const note=item();
    if(note)return !clip(note)&&n.report(note)&&n.report(note)?.state!=="ok"?status(r,note):"";
    const report=w.reports().find(x=>x.root===path());
    return report?.unavailable?tr("目录不可用"):report?.changes?tr("{0} 个文件变化",report.changes):"";
  };
  function hint(){
    const note=item();
    if(!note)return p.source.count+tr(" 份笔记")+" · "+modeName(w.mode(path()))+(r.phone?"":"   ·   "+path());
    return clip(note)?t("随手收集","Clips"):note.relative||n.report(note)?.location||tr("单文件导入");
  }
  const title=()=>item()?fileName(item()!):rootName(path());
  function inspect(){if(item())n.inspect(item()!);else n.directory.set(path());}
  function press(){if(item()&&n.multi())n.select(item()!.id);else inspect();}
  return <View hoverStyle={{backgroundColor:chosen()?c().tint:c().hover}} onMouseEnter={()=>hover.set(true)} onMouseLeave={()=>hover.set(false)}
    onContextMenu={()=>{if(!n.multi()&&!r.phone)inspect();}}
    style={{...row,height:72,borderRadius:10,paddingHorizontal:r.phone?3:10,gap:6,backgroundColor:chosen()?c().tint:"transparent"}}>
    {n.multi()&&item()?<SelectBox id={"note-select-"+p.i} title={title()} checked={chosen()} press={press}/>:null}
    <View testID={(item()?"note-open-":"directory-open-")+p.i} role="button" accessibilityLabel={title()}
      onPress={press} onLongPress={()=>{if(r.phone&&!n.multi()){if(item()){n.multi.set(true);n.select(item()!.id);}else inspect();}}}
      focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().tint}}
      style={{...row,gap:13,paddingHorizontal:6,cursor:"pointer",height:"100%",flex:1,borderRadius:9}}>
      <Icon name={item()?"file":"folder"} size={20} color={item()?c().muted:c().accent}/>
      <View style={{flex:1,gap:6}}>
        <Text style={{fontSize:15,fontWeight:"500",color:c().ink,numberOfLines:1}}>{title()}</Text>
        <Text style={{...small(),color:warning()?c().warning:c().muted,numberOfLines:1}}>{warning()||hint()}</Text>
      </View>
    </View>
    {!n.multi()?<IconButton id={(item()?"note-source-":"directory-more-")+p.i} icon="more" label={t("来源与操作","Source actions")}
      reveal={r.phone||hover()} press={inspect}/>:null}
  </View>;
}

export function Sources(p:Props){
  const r=p.r,n=r.notes,f=r.folder,w=f.watch,phone=r.phone;
  const narrow=()=>phone&&windowSize().width<380;
  const roots=computed(()=>{
    const counts=new Map<string,number>();
    for(const note of n.imports())if(note.root)counts.set(note.root,1+(counts.get(note.root)??0));
    return counts;
  });
  const rows=computed<Source[]>(()=>{
    const all=n.filtered(),grouped=!n.root()&&!n.query().trim()&&!n.multi()&&!n.issues();
    const dirs=grouped&&n.filter()!=="file"?[...roots()].map(([path,count])=>({path,count})):[];
    const files=all.filter(v=>!grouped||!v.root).map(item=>({path:item.name,item,count:1}));
    return [...dirs,...files];
  });
  function change(value:"all"|"file"|"folder"){n.scroll.reset();n.filter.set(value);}
  function add(folder:boolean){n.adding.set(false);if(!folder)n.pick();else{r.close();f.fromSources();}}
  const menu=()=> <View style={{padding:10,width:phone?"100%":222,paddingBottom:phone?28:10}}>
    <Choice id="note-file" icon="file" title={tr("导入文件")} press={()=>add(false)}/>
    <Choice id="source-add-folder" icon="folder" title={t("添加文件夹","Add folder")} press={()=>add(true)}/>
  </View>;
  const multi=()=>{n.scroll.reset();if(n.multi())n.cancelSelection();else n.multi.set(true);};
  const label=t("添加来源","Add source");
  const pending=()=>f.scan()||f.scanning()||f.scanError();
  return <View style={{flex:1,gap:8}}>
    <View style={{...row,gap:phone?7:16}}>
      {n.root()?<BarAction id="root-back" icon="back" maxWidth={phone?148:340} label={rootName(n.root())} press={()=>n.openRoot("")}/>:<View style={{...row,gap:phone?7:16}}>
        <BarTab id="note-filter-all" touch={phone} label={tr("全部")} selected={n.filter()==="all"} press={()=>change("all")}/>
        <BarTab id="note-filter-file" touch={phone} label={tr("单文件")} selected={n.filter()==="file"} press={()=>change("file")}/>
        <BarTab id="note-filter-folder" touch={phone} label={tr("文件夹")} selected={n.filter()==="folder"} press={()=>change("folder")}/>
      </View>}
      <View style={{flex:1}}/>
      {!n.root()&&!n.multi()?(phone?<BarAction id="source-add" touch icon="plus" compact={narrow()} label={label} press={()=>n.adding.set(true)}/>:
        <BarMenu id="source-add" icon="plus" label={label} open={n.adding()} change={v=>n.adding.set(v)} content={menu}/>):null}
    </View>
    {n.imports().length?<View style={{...row,gap:4}}>
      <View style={{...row,backgroundColor:c().raised,borderRadius:10,paddingHorizontal:10,gap:4,flex:1}}>
        <Icon name="search" size={16} color={c().muted}/>
        <Input testID="note-query" placeholder={t("搜索名称或路径","Find name or path")} value={n.query()} onChange={e=>{n.scroll.reset();n.query.set(e.value);}}
          style={{...field(),paddingHorizontal:5,flex:1,backgroundColor:"transparent"}}/>
        {n.query()?<IconButton id="source-clear" icon="close" label={t("清空","Clear")} press={()=>{n.query.set("");n.scroll.reset();}}/>:null}
      </View>
      {!n.multi()?<BarAction id="note-audit" touch={phone} compact={phone} icon={n.checking()?"close":"review"}
        label={n.checking()?t("停止检查","Stop"):t("检查原件","Check originals")} press={()=>{if(n.checking())n.cancel();else{n.audit();if(w.enabled().size)w.check();}}}/>:null}
      <BarAction id="source-multi" touch={phone} icon={n.multi()?"close":"check"} label={n.multi()?tr("取消"):t("多选","Select")} press={multi}/>
    </View>:null}
    {n.imports().length&&!n.multi()&&!n.problemCount()?<Text style={{...small(),paddingHorizontal:6}}>{n.filtered().length+tr(" 份笔记")}</Text>:null}
    {w.error()?<Text style={{...small(),color:c().warning}}>{w.error()}</Text>:null}
    {pending()?<Choice id="pending-scan" title={f.scanning()?t("正在检查文件夹…","Checking…"):f.scanError()?t("查看检查结果","Check details"):t("查看文件夹变更","Review folder changes")}
      icon="folder" press={()=>{r.close();f.fromSources();}}/>:null}
    {n.problemCount()?<View style={row}>
      {!n.multi()?<Text style={{...small(),paddingLeft:6}}>{n.filtered().length+tr(" 份笔记")}</Text>:null}
      <Text style={{...small(),flex:1}}>{t(n.problemCount()+" 份原件需要确认",n.problemCount()+" need attention")}</Text>
      <BarAction id="source-issues" icon="filter" label={n.issues()?t("显示全部","Show all"):t("只看异常","Issues only")} selected={n.issues()}
        press={()=>{n.scroll.reset();n.issues.set(!n.issues());}}/>
    </View>:null}
    {rows().length?<List testID="note-list" contentOffset={n.scroll.start()} onScroll={n.scroll.scroll}
      each={rows()} keyExtractor={v=>v.item?"file-"+v.item.id:"root-"+v.path} estimatedItemSize={72} style={{flex:1}}>
      {(v,i)=><SourceRow r={r} source={v()} i={i()}/>}
    </List>:<View style={{flex:1,justifyContent:"center",alignItems:"center",gap:14}}>
      <Icon name="folder" color={c().muted} size={27}/>
      <Text style={small()}>{!n.imports().length?tr("还没有导入笔记"):tr("没有匹配的笔记")}</Text>
      {n.imports().length?<Button id="note-reset" quiet label={tr("清除筛选")} press={()=>n.openRoot("")}/>:null}
    </View>}
    {n.multi()?<View style={{borderTopWidth:1,borderColor:c().line,gap:5,paddingTop:8}}>
      {n.lost().length&&!n.scope.outside()?<Button id="repair-checked" label={t("逐份关联已选原件","Relink missing files")+" · "+n.lost().length} press={()=>n.repairList.set(n.lost())} disabled={n.checking()}/>:null}
      <View style={{...row,gap:3}}>
        <Text style={{...small(),flex:1}}>{tr("已选 ")+n.checked().size+tr(" 份")}</Text>
        {n.scope.outside()?<Button quiet id="note-keep" label={tr("移除筛选外 {0} 项",n.scope.outside())} press={()=>n.checked.set(new Set(n.scope.within()))}/>:
          <Button quiet id="note-all" label={n.allChecked()?tr("取消全选"):tr("全选结果")} disabled={!n.filtered().length} press={n.toggleAll}/>}
        <Button quiet id="note-remove" label={tr("删除所选")} disabled={!n.checked().size||!!n.scope.outside()} danger press={n.confirm}/>
      </View>
    </View>:null}
    {phone&&n.adding()?<ReaderPopup phone label={label} close={()=>n.adding.set(false)}>{menu()}</ReaderPopup>:null}
    {n.detail()?<NoteDetail r={r} item={n.detail()!}/>:null}
    {n.directory()?<FolderDetail r={r} count={roots().get(n.directory())??0}/>:null}
  </View>;
}
