import {computed,List,Scroll,signal,Text,View,windowSize} from "nsh";
import {Input,Popover} from "nsh/base";
import {Icon} from "../../Art";
import {clickable,Button,IconButton,popupSurface,SelectBox,focusRing,row,palette as c,small} from "../../Ui";
import {tr,local as t} from "../i18n";
import {BarAction,BarMenu,BarTab} from "../BarControls";
import {belongs,copyable,directoryKey,type Directory,type SourceRowData} from "./directories";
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

function MenuBody(p:{id:string;phone:boolean;title:string;close:()=>void;children?:ReturnType<typeof View>}){
  return <View testID={p.id+"-popup"} style={{width:Math.min(370,windowSize().width-32),padding:12,gap:6}}>
    <View style={{...row,paddingLeft:7}}>
      <Text style={{flex:1,fontSize:17,fontWeight:"600",color:c().ink,numberOfLines:2}}>{p.title}</Text>
      <IconButton id={p.id+"-close"} icon="close" label={tr("关闭")} press={p.close}/>
    </View>
    <Scroll testID={p.id+"-scroll"} style={{maxHeight:Math.max(110,Math.min(462,windowSize().height*(p.phone?0.45:0.8)-76))}}>
      <View style={{paddingHorizontal:5,paddingBottom:4}}>{p.children}</View>
    </Scroll>
  </View>;
}

function NoteDetail(p:Props&{item:NonNullable<ReturnType<Reader["notes"]["detail"]>>}){
  const r=p.r,n=r.notes,selected=p.item,item=()=>selected,close=()=>n.detail.set(null);
  const more=signal(false),info=()=>n.report(item()),state=()=>info()?.state;
  const disconnect=signal(false),problem=signal(false);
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
    if(pdf())r.readSource(name,true);
    else n.launch(name,false);
  }
  return <MenuBody id="source" phone={r.phone} title={fileName(item())} close={close}>
    <View style={{gap:12}}>
      {location()?<Text style={{...small(),lineHeight:20,userSelect:"text"}}>{location()}</Text>:null}
      <Text style={small()}>{[clip(item())?t("随手收集","Clips"):item().root?rootName(item().root!):tr("单文件导入"),item().active+tr(" 张卡片"),
        info()&&pdf()?(info()?.copy?t("已保存 PDF 副本","PDF saved"):t("未保存 PDF 副本","No PDF copy")):""].filter(Boolean).join(" · ")}</Text>
      <Text testID="source-state" style={{fontSize:14,color:info()&&!linked()&&!clip(item())?c().warning:c().body}}>{status(r,item())}</Text>
      <View style={{paddingTop:6,borderTopWidth:1,borderColor:c().line}}>
        {!clip(item())&&(linked()||pdf()&&info()?.copy)?<Choice id="source-launch" icon={pdf()?"file":"external"} title={pdf()?t("查看 PDF 原页","View PDF pages"):t("打开原件","Open original")} press={launch}/>:null}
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
          {pdf()&&!item().root&&info()&&state()!=="unlinked"?<>
          <Choice id="pdf-unlink" icon="file" title={t("取消原件关联","Unlink PDF")} press={()=>disconnect.set(!disconnect())}/>
          {disconnect()?<View style={{gap:6}}>
            <Text style={small()}>{t("保留 PDF 文件、已存副本和卡片。","The file, saved copy and cards will be kept.")}</Text>
            <Button id="confirm-pdf-unlink" danger label={t("确认取消关联","Confirm unlink")} press={async()=>{
              const id=item().id;
              if(await r.original.unlink(item().name)){disconnect.set(false);problem.set(false);n.audit(id);}
              else problem.set(true);
            }}/>
            {problem()?<Text style={small()}>{t("无法取消关联，请重试","Could not unlink. Try again.")}</Text>:null}
          </View>:null}
        </>:null}
        {item().root?<Choice id="source-directory" title={t("所属文件夹","Parent folder")} icon="folder" press={()=>{const path=item().root!;close();n.openRoot(path);}}/>:null}
          {item().active?<Choice id="source-read" title={tr("阅读")} icon="book" press={()=>r.readSource(item().name)}/>:null}
          {n.copies.busy()?<Text style={small()}>{t("停止保存副本后可删除笔记","Stop saving copies to remove notes")}</Text>:<Choice danger id={"note-delete-"+index()} title={t("从知识库删除","Remove from library")} icon="trash" press={()=>{const it=item();close();n.deleting.set([it]);}}/>}
        </View>:null}
      </View>
    </View>
  </MenuBody>;
}

function FolderDetail(p:Props&{dir:Directory;count:number}){
  const r=p.r,n=r.notes,w=r.folder.watch,dir=p.dir,path=dir.root,cache=r.imageCache;
  const close=()=>n.directory.set(null);
  const panel=signal<"main"|"mode"|"cache"|"copy"|"more">("main");
  const missing=()=>w.reports().some(v=>v.root===path&&v.unavailable);
  const modes=["manual","notify","auto"] as const;
  const eligible=computed(()=>n.imports().filter(v=>belongs(v,dir)&&copyable(v)));
  const pdfs=()=>eligible().filter(v=>/\.pdf$/i.test(v.name)).length;
  const busy=()=>n.copies.busy()||cache.busy()||cache.scanning();
  const location=()=>[r.phone?rootName(path):path,dir.prefix.slice(0,-1)].filter(Boolean).join(" / ");
  const back=()=>panel.set("main");
  function run(){
    if(busy())return;
    if(panel()==="cache")cache.cacheFolder(path,dir.prefix,dir.label);
    else n.copies.start(dir,n.imports());
    close();
  }
  return <MenuBody id="directory" phone={r.phone} title={dir.label} close={close}>
    <View style={{gap:7}}>
      {!r.phone||dir.prefix?<Text style={{...small(),lineHeight:19,userSelect:"text",numberOfLines:3}}>{location()}</Text>:null}
      <Text style={small()}>{p.count+tr(" 份笔记")}</Text>
      {missing()||w.error()?<Text style={{...small(),color:c().warning}}>{w.error()||t("目录暂时不可用，请检查连接或授权","Check drive or permission")}</Text>:null}
      <View style={{borderTopWidth:1,borderColor:c().line,paddingTop:4}}>
        {panel()!=="main"?<Choice id="directory-back" icon="back" title={tr("返回")} press={back}/>:null}
        {panel()==="main"?<>
          {!dir.prefix?<>
            <Choice id="directory-scan" icon="review" title={t("检查更新","Check updates")} press={()=>n.folder(path,false)}/>
            <Choice id="directory-mode" icon="clock" title={t("更新方式","Updates")} hint={modeName(w.mode(path))} press={()=>panel.set("mode")}/>
            <Choice id="directory-list" icon="search" title={t("在此文件夹中筛选","Filter these notes")} press={()=>n.openRoot(path)}/>
          </>:null}
          {eligible().length?<View style={{borderColor:c().line,borderTopWidth:dir.prefix?0:1,paddingVertical:3}}>
            {eligible().length>pdfs()?<Choice id="directory-cache" icon="photos" title={t("缓存网络图片","Cache remote images")} press={()=>panel.set("cache")}/>:null}
            <Choice id="directory-copy" icon="file" title={t("保存离线副本","Save offline copies")} press={()=>panel.set("copy")}/>
          </View>:null}
          {!dir.prefix?<Choice id="directory-more" icon="more" title={t("更多操作","More actions")} press={()=>panel.set("more")}/>:null}
          <View style={{borderTopWidth:1,borderColor:c().line,paddingTop:5}}>
            {n.copies.busy()?<Text style={small()}>{t("停止保存副本后可移除文件夹","Stop saving copies to remove this folder")}</Text>:<Choice id="directory-remove" danger icon="trash" title={t("从知识库移除文件夹","Remove folder from library")} press={()=>n.confirmDirectory(dir)}/>}
          </View>
        </>:panel()==="mode"?<>
          {modes.map(k=><Choice id={"mode-"+k} title={modeName(k)} active={w.mode(path)===k}
            press={()=>{w.configure(path,k);if(!w.error())back();}}/>)}
          <Text style={{...small(),lineHeight:19,padding:8}}>{t("每 5 分钟检查。自动更新仅限已导入的纯文字笔记，新增、移动、冲突和归档需确认。","Every 5 minutes. Only safe text edits are automatic. New files, moves, conflicts and archives require review.")}</Text>
        </>:panel()==="more"?<>
          <Choice id="source-move" icon="folder" title={t("迁移原件位置…","Relocate originals…")} press={()=>n.folder(path,true)}/>
          {r.phone?<Choice id="directory-grant" icon="restore" title={t("重新授权原目录","Grant access again")} press={()=>n.folder("",false)}/>:null}
        </>:<View style={{padding:8,gap:12}}>
          <Text style={{...small(),lineHeight:22,color:c().body}}>{panel()==="cache"?
            t("将访问此文件夹及子文件夹中的网络图片地址，网站可看到你的 IP。已缓存的图片会复用，缓存可清理。","Contacts image hosts in this folder and subfolders. Hosts see your IP. Cached images can be cleared."):
            t("检查 "+eligible().length+" 份资料，包含 "+pdfs()+" 份完整 PDF。保存本地和已缓存的插图，不联网。清理缓存会保留副本。离开本地来源会停止保存，已完成的副本会保留。","Check "+eligible().length+" files including "+pdfs()+" full PDFs. Save local and cached images offline. Leaving Local sources stops the job. Saved copies survive cache cleanup.")}</Text>
          {busy()?<Text style={small()}>{t("请等待当前任务完成","Wait for the current task to finish")}</Text>:null}
          <Button id="directory-confirm" primary disabled={busy()} label={panel()==="cache"?t("允许联网并缓存","Allow downloads"):t("保存副本","Save copies")} press={run}/>
        </View>}
      </View>
    </View>
  </MenuBody>;
}

function SourceRow(p:Props&{source:SourceRowData;i:number}){
  const r=p.r,n=r.notes,w=r.folder.watch,item=()=>p.source.item,folder=()=>p.source.folder;
  const chosen=()=>!!item()&&n.checked().has(item()!.id);
  const expanded=()=>n.expanded().has(p.source.key);
  const opened=()=>item()?n.detail()?.id===item()!.id:!!n.directory()&&directoryKey(n.directory()!)===p.source.key;
  const warning=()=>{
    const note=item();
    if(note)return !clip(note)&&n.report(note)&&n.report(note)?.state!=="ok"?status(r,note):"";
    const report=w.reports().find(x=>x.root===folder()?.root);
    return report?.unavailable?tr("目录不可用"):!folder()?.prefix&&report?.changes?tr("{0} 个文件变化",report.changes):"";
  };
  function hint(){
    const note=item();
    if(note)return clip(note)?t("随手收集","Clips"):note.relative||n.report(note)?.location||tr("单文件导入");
    const dir=folder()!;
    return p.source.count+tr(" 份笔记")+(dir.prefix?"":" · "+modeName(w.mode(dir.root))+(r.phone?"":"   ·   "+dir.root));
  }
  const title=()=>item()?fileName(item()!):folder()!.label;
  function inspect(){
    if(item()){n.directory.set(null);n.inspect(item()!);}
    else{n.detail.set(null);n.directory.set(folder()!);}
  }
  function close(){if(opened()){n.detail.set(null);n.directory.set(null);}}
  function press(){
    if(!item())n.toggleDirectory(folder()!);
    else if(n.multi())n.select(item()!.id);
    else inspect();
  }
  const more=()=> <View testID={(item()?"note-source-":"directory-more-")+p.i} role="button"
    accessibilityLabel={t("来源与操作","Source actions")+" · "+title()} accessibilityState={{expanded:opened()}}
    focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().control}}
    style={{width:r.phone?44:36,height:r.phone?44:36,alignItems:"center",justifyContent:"center",...clickable,borderRadius:9,backgroundColor:opened()?c().tint:"transparent"}}>
      <Icon name="more" size={18} color={opened()?c().accent:c().muted}/>
    </View>;
  return <View hoverStyle={{backgroundColor:chosen()||opened()?c().tint:c().hover}}
    onContextMenu={()=>{if(!n.multi()&&!r.phone)inspect();}}
    style={{...row,height:68,borderRadius:10,paddingRight:r.phone?2:8,paddingLeft:(r.phone?2:8)+Math.min(p.source.level,r.phone?4:10)*(r.phone?13:18),
      gap:4,backgroundColor:chosen()||opened()?c().tint:"transparent"}}>
    {n.multi()&&item()?<SelectBox id={"note-select-"+p.i} title={title()} checked={chosen()} press={press}/>:null}
    <View testID={(item()?"note-open-":"directory-open-")+p.i} role="button" accessibilityLabel={title()}
      accessibilityState={folder()?{expanded:expanded()}:undefined}
      onPress={press} onLongPress={()=>{if(r.phone&&!n.multi()){if(item()){n.multi.set(true);n.select(item()!.id);}else inspect();}}}
      focusVisibleStyle={focusRing()} pressedStyle={{backgroundColor:c().tint}}
      style={{...row,gap:9,paddingHorizontal:6,...clickable,height:"100%",flex:1,borderRadius:9}}>
      {folder()?<Icon name={expanded()?"down":"right"} size={14} color={c().muted}/>:null}
      <Icon name={item()?"file":"folder"} size={19} color={item()?c().muted:c().accent}/>
      <View style={{flex:1,gap:5}}>
        <Text style={{fontSize:15,fontWeight:folder()?"600":"500",color:c().ink,numberOfLines:1}}>{title()}</Text>
        <Text style={{...small(),color:warning()?c().warning:c().muted,numberOfLines:1}}>{warning()||hint()}</Text>
      </View>
    </View>
    {!n.multi()?<Popover placement={r.phone?"bottom":"left"} align={r.phone?"end":"center"} offset={6} margin={12}
      popupStyle={popupSurface()} open={opened()} onOpenChange={e=>e.open?inspect():close()} trigger={more()}>
      {!opened()?null:item()&&n.detail()?<NoteDetail r={r} item={n.detail()!}/>:folder()?<FolderDetail r={r} dir={folder()!} count={p.source.count}/>:null}
    </Popover>:null}
  </View>;
}

function FolderStatus(p:Props){
  const copies=p.r.notes.copies,cache=p.r.imageCache;
  const result=copies.report,progress=cache.progress;
  const busy=()=>cache.scanning()||cache.busy();
  const caption=()=>cache.scanning()?t("正在查找网络图片…","Finding images…"):cache.error()||
    (progress()?.cancelled?tr("已停止"):cache.busy()?tr("处理中…"):tr("已完成"))+" "+(progress()?.done??0)+"/"+(progress()?.total??0)+
    (progress()?.failed?" · "+tr("失败 {0}",progress()!.failed):"");
  return <>
    {cache.folder()?<View style={{...row,padding:8,borderRadius:9,backgroundColor:c().raised}}>
      <Text style={{...small(),flex:1}}>{cache.folder()+" · "+caption()}</Text>
      <Button quiet id="folder-cache-close" label={busy()?t("停止","Stop"):tr("关闭")} press={()=>cache.busy()?cache.cancel():cache.dismissFolder()}/>
    </View>:null}
    {result()?<View style={{gap:5,padding:9,borderRadius:9,backgroundColor:c().raised}}>
      <View style={row}>
        <Text style={{...small(),flex:1,color:c().ink}}>{result()!.title+" · "+(copies.busy()?t("正在保存","Saving"):result()!.stopped?tr("已停止"):tr("已完成"))+" "+result()!.done+"/"+result()!.total}</Text>
        <Button quiet id="folder-copy-close" label={copies.busy()?t("停止","Stop"):tr("关闭")} press={()=>copies.busy()?copies.stop():copies.clear()}/>
      </View>
      <Text style={small()}>{t("已保存 ","Saved ")+result()!.saved+t(" · 无需保存 "," · Skipped ")+result()!.skipped+" · "+tr("失败 {0}",result()!.failed)}</Text>
      {result()!.examples.length?<Text style={{...small(),color:c().warning,numberOfLines:3}}>{result()!.examples.join("\n")}</Text>:null}
    </View>:null}
  </>;
}

export function Sources(p:Props){
  const r=p.r,n=r.notes,f=r.folder,w=f.watch,phone=r.phone;
  const narrow=()=>phone&&windowSize().width<380;
  const rows=n.rows;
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
    <FolderStatus r={r}/>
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
      each={rows()} keyExtractor={v=>v.key} estimatedItemSize={68} style={{flex:1}}>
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
        <Button quiet id="note-remove" label={tr("删除所选")} disabled={n.copies.busy()||!n.checked().size||!!n.scope.outside()} danger press={n.confirm}/>
      </View>
    </View>:null}
    {phone&&n.adding()?<ReaderPopup phone label={label} close={()=>n.adding.set(false)}>{menu()}</ReaderPopup>:null}
  </View>;
}
