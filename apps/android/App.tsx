import {CardOverlays} from "../desktop/features/study/CardActions";
import {notePage} from "../desktop/features/reader/BookLayout";
import {ActivityBar,Feedback} from "../desktop/features/reader/ActivityBar";
import {catalog} from "../desktop/features/settings/catalog";
import {DataTools} from "../desktop/features/backup/DataTools";
import {Scroll,cleanup,computed,effect,Image,keymap,keyboardFrame,lifecycle,mount,safeArea,signal,Text,untracked,UrlScheme,View} from "nsh";
import {Application} from "nsh/desktop";
import {Sheet} from "nsh/base";
import {BackHandler} from "nsh/mobile";
import {useTaskNotifications} from "./TaskNotifications";
import {TaskCenter} from "../desktop/features/Tasks";
import {PictureViewer} from "../desktop/features/reader/PictureViewer";
import {dialogLayout} from "../desktop/features/dialogs";
import {palette as c,feedback,focusRing} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {createLibraries,phone,t,type Props,type Tab,type Libraries} from "./reader";
import {Action,center,compact,row,inset,Line,Tray,lowWindow} from "./MobileUi";
import {Full,Reading,RangePicker} from "./Reading";
import {Library,Chapters,Source} from "./Library";
import {Panel,Settings} from "./Panels";
import logo from "./icon.svg";

const tabs=():[Tab,Glyph,string][]=>[["read","book",t("阅读","Read")],["review","review",t("回顾","Review")],
  ["library","library",t("知识库","Library")],["settings","settings",t("设置","Settings")]];

function Bottom(props:Props){
  const p=props.p;
  return <View style={{...row,paddingVertical:2,backgroundColor:c().surface,borderTopWidth:1,borderColor:c().line}}>
    {tabs().map(([id,icon,label])=><View testID={"tab-"+id} role="button" accessibilityLabel={label}
      accessibilityState={{selected:p.tab()===id}} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.64}}
      onPress={()=>p.navigate(id)} style={{...center,...feedback,flexDirection:lowWindow()?"row":"column",flex:1,minHeight:lowWindow()?44:52,gap:2}}>
      <View style={{...center,...feedback,width:lowWindow()?32:48,height:28}}>
        {p.tab()===id?<View style={{position:"absolute",top:-4,width:20,height:2,backgroundColor:c().accent,borderRadius:1}}/>:null}
        <Icon name={icon} size={21} color={p.tab()===id?c().accent:c().muted}/>
      </View>
      <Text style={{fontSize:12,lineHeight:16,fontWeight:p.tab()===id?"600":"400",color:p.tab()===id?c().accent:c().muted}}>{label}</Text>
    </View>)}
  </View>;
}

import {ReadingPaths} from "../desktop/features/reader/ReadingPaths";
function ImportSheet(props:Props){
  const p=props.p,r=p.r;
  const select=(fn:()=>void)=>()=>{p.closeSheet();fn();};
  const busy=()=>r.transfer.busy()||r.imageCache.busy()||r.folder.scanning()||r.notes.images.busy();
  return <Tray p={p} kind="import" title={t("导入","Import")}>
    <Line id="import-file" icon="file" label={t("笔记或 PDF","Note or PDF")} hint="MD / TXT / PDF" press={select(()=>void r.pick())}/>
    <Line id="import-text" icon="memo" label={t("随手收集","Save text")} press={select(()=>r.openPaths("collect"))}/>
    <Line id="import-folder" icon="folder" label={t("本地文件夹","Local folder")} press={select(r.folder.open)}/>
    <Line id="import-feed" icon="rss" label={t("添加订阅","Add feed")} hint="RSS / Atom" press={select(r.feeds.open)}/>
    {!r.cards().some(card=>!card.sample)?<Line id="import-backup" icon="backup" label={t("从备份恢复","Restore backup")} hint="ZIP" disabled={busy()}
      press={select(()=>{r.openSettings("data");if(r.overlay()==="settings")r.transfer.dav.local(true);})}/>:null}
  </Tray>;
}

function Shell(props:Props){
  const p=props.p;
  const r=p.r;
  const main=()=>!p.page()&&!r.overlay()&&!r.study.opened();
  const full=()=>r.overlay()==="detail"&&!r.study.opened();
  const canImport=()=>main()&&(p.tab()==="read"||p.tab()==="library");
  const searchSaved=()=>p.tab()==="read"&&r.mode()==="favorite";
  const reading=()=>main()&&(p.tab()==="read"||p.tab()==="review");
  const reviewHeight=signal(0);
  BackHandler.on("press",p.back);
  useTaskNotifications(p);
  cleanup(UrlScheme.on("open",e=>{
    // Widget links can only navigate. Never close an editor or interrupt a preview.
    if(!main()||p.sheet()||p.tasks.opened()||r.study.tagging()||r.pictures.viewer.photo())return;
    if(e.url==="feedlearn://widget/read")p.navigate("read");
    if(e.url==="feedlearn://widget/review")p.navigate("review");
  }));
  type Incoming={path:string}|{subject:string;text:string};
  const inbox=signal<Incoming[]>([]);
  const enqueue=(items:Incoming[])=>inbox.set([...inbox(),...items].slice(0,16));
  cleanup(Application.on("openFiles",e=>enqueue(e.paths.map(path=>({path})))));
  cleanup(Application.on("openText",e=>{if(e.text.trim())enqueue([e]);}));
  function receive(accept:boolean){
    const [item,...rest]=inbox();
    inbox.set(rest);
    if(accept&&item)void r.incoming(item);
  }
  const incomingLabel=()=>{
    const item=inbox()[0];
    return !item?"":"path" in item?item.path.split("/").pop():item.subject||item.text.trim().slice(0,60);
  };
  const size=()=>r.appearance.value().size;
  const section=()=>full()&&notePage(r);
  const expandedFile=signal<number|null>(null);
  const expanded=()=>expandedFile()===r.current()?.id;
  const file=()=>r.current()?.name.split(/[\\/]/).pop()??"";
  const {dialogTitle}=dialogLayout(r,compact);
  const title=computed(()=>r.study.opened()?dialogTitle():full()?t("全文","Full text"):
    r.overlay()==="settings"?r.transfer.dav.log.opened()?t("运行日志","Activity log"):r.transfer.dav.preview()?t("恢复预览","Restore preview"):r.transfer.dav.visible()?"WebDAV":catalog(true).find(page=>page.id===r.settingsPage())?.label??t("设置","Settings"):r.overlay()?dialogTitle():
    p.page()==="source"?t("卡片来源","Source"):p.page()==="chapters"?p.document():
    p.tab()==="read"?"FeedLearn":tabs().find(([id])=>id===p.tab())?.[2]);
  cleanup(untracked(()=>r.feeds.startSchedule()));
  effect(()=>{
    const active=lifecycle()==="active";
    untracked(()=>{r.study.windowFocus(active);if(!active)void r.checkpoint();r.transfer.dav.focus(active);});
  });
  effect(()=>{
    const k=r.controls.keys();
    const action=(fn:()=>void)=>()=>{if(main()&&!p.sheet()&&!p.tasks.opened()&&!r.study.tagging()&&p.tab()==="read")fn();};
    const rate=(n:number)=>()=>{if(main()&&!p.sheet()&&p.tab()==="review"&&!p.r.recalling())p.rate(n);};
    return keymap.bind({
      [k.f]:action(r.actions.f),[k.l]:action(r.actions.l),[k.m]:action(r.actions.m),[k.h]:action(r.actions.h),
      [k.down]:action(r.actions.down),[k.space]:action(r.actions.down),[k.up]:action(r.actions.up),
      [k.enter]:action(r.openDetail),[k.right]:()=>{if(!p.sheet()&&!p.tasks.opened())r.expandSection();},
      [k.again]:rate(0),[k.unsure]:rate(1),[k.known]:rate(2),[k.escape]:()=>{p.back();},
      [k.tasks]:()=>{if(!p.sheet())p.tasks.open();},[k.search]:action(r.search),[k.manage]:action(()=>r.study.organize()),
      [k.settings]:()=>{if(main()&&!p.sheet())p.navigate("settings");},[k.importFile]:()=>{if(canImport()&&!p.sheet())p.sheet.set("import");},
    },{when:"notEditing"});
  });
  return <View style={{flex:1,paddingBottom:r.study.editing()?Math.max(0,keyboardFrame().height-Math.max(12,safeArea().bottom)):0}}>
    {!full()||!r.study.drawer()&&!r.controls.focus()&&!r.barsHidden()?<View style={{...row,minHeight:lowWindow()?44:section()?52:full()?48:56,paddingLeft:main()?inset():4,paddingRight:section()?12:8,gap:0,
      borderBottomWidth:section()?1:0,borderColor:c().line,backgroundColor:section()?c().surface:reading()||full()?r.appearance.background():main()&&p.tab()==="settings"?c().side:c().surface}}>
      {!main()?<Action id="back" icon="back" label={full()?r.backLabel():t("返回","Back")} press={p.back}/>:reading()?
        <Image src={logo} style={{width:24,height:24,marginRight:8}}/>:null}
      {reading()?<RangePicker p={p}/>:section()?
        <View testID="reading-source" role="button" accessibilityLabel={r.current()?.name} onPress={()=>r.pdfReading()?r.study.context.source(r.study.readingId()):expandedFile.set(expanded()?null:r.current()?.id??null)}
          style={{...row,flex:1,minHeight:44,gap:4,paddingRight:4}}>
          <Text style={{flexShrink:1,fontSize:14,fontWeight:"500",numberOfLines:1,color:c().body}}>{file()}</Text>
          {!r.pdfReading()?<Icon name={expanded()?"up":"down"} color={c().muted} size={14}/>:null}
        </View>:<Text style={{flex:1,fontSize:main()&&!lowWindow()?24:18,fontWeight:"600",color:c().ink,numberOfLines:1}}>{title()}</Text>}
      {main()&&p.tab()==="review"?<Action id="stats" icon="chart" label={t("阅读统计","Statistics")} press={()=>r.study.open("stats")}/>:null}
      {canImport()?<Action id="search" icon="search" label={searchSaved()?t("搜索收藏","Search favorites"):t("搜索","Search")}
        press={()=>searchSaved()?r.collectionOptions("search"):r.search()}/>:null}
      {canImport()?<Action id="import" icon="import" label={t("导入笔记","Import")} press={()=>p.sheet.set("import")}/>:null}
      {full()?<Action id="font" label={"Aa "+size()} press={()=>p.sheet.set("font")}/>:null}
    </View>:null}
    {section()&&!r.pdfReading()&&expanded()&&!r.study.drawer()&&!r.controls.focus()&&!r.barsHidden()?<View style={{gap:6,paddingHorizontal:16,paddingVertical:8,backgroundColor:c().surface}}>
      <Text style={{color:c().body,fontSize:14,lineHeight:22,userSelect:"text"}}>{[r.current()?.name,r.current()?.trail].filter(Boolean).join("   /   ")}</Text>
      <Action id="note-facts" label={t("来源详情","Source details")} press={()=>r.study.context.source(r.study.readingId())}/>
      {r.missingPhoneNote()?<Action id="phone-relink" label={t("关联原件","Link file")} disabled={r.launching()} press={()=>void r.repairPhoneNote()}/>:null}
      {r.phoneOriginal()?<Action id="external-note" label={t("外部打开","Open file")} press={()=>r.viewOriginal(r.current()!.name)}/>:null}
    </View>:null}
    {!main()&&!full()?<View style={{height:1,marginBottom:12,backgroundColor:c().line}}/>:null}
    {main()&&inbox().length?<View style={{...row,backgroundColor:c().tint,paddingHorizontal:12}}>
      <Text style={{flex:1,fontSize:14,color:c().ink,numberOfLines:2}}>{incomingLabel()}</Text>
      {"text" in inbox()[0]?<Action id="shared-collect" label={t("存为卡片","Save card")} press={()=>{
        const first=inbox()[0];if("text" in first){r.openPaths("collect",first.text);receive(false);}
      }}/>:null}
      <Action id="shared-preview" label={t("预览导入","Preview")} press={()=>receive(true)}/>
      <Action id="shared-dismiss" icon="close" label={t("忽略","Dismiss")} press={()=>receive(false)}/>
    </View>:null}
    {reading()?<ActivityBar r={r}/>:null}
    {r.notice()&&!r.study.manage.undo()&&(main()||full()||!r.reversal())?
      <Feedback r={r} controlsHeight={main()&&p.tab()==="review"?reviewHeight():0}/>:null}
    {full()?<Full p={p}/>:r.study.opened()||r.overlay()?<Panel p={p}/>:
      p.page()==="chapters"?<Chapters p={p}/>:p.page()==="source"?<Source p={p}/>:
      p.tab()==="library"?<Library p={p}/>:p.tab()==="settings"?<Settings p={p}/>:<Reading p={p} onReviewHeight={h=>reviewHeight.set(h)}/>}
    {main()?<Bottom p={p}/>:null}
    <ImportSheet p={p}/>
    <Sheet open={p.tasks.opened()} onOpenChange={e=>{if(!e.open)p.tasks.close();}}
      closeOnSwipe popupStyle={{backgroundColor:c().surface,borderTopLeftRadius:20,borderTopRightRadius:20,alignItems:"center",paddingBottom:16+safeArea().bottom}}>
      <TaskCenter tasks={p.tasks}/>
    </Sheet>
    <PictureViewer viewer={r.pictures.viewer} study={r.study} phone prepareNote={()=>{if(!r.overlay())r.openDetail();}}/>
    <CardOverlays r={r}/>
    <ReadingPaths r={r}/>
  </View>;
}

function Session(a:{libs:Libraries}){
  const p=untracked(()=>phone(a.libs));
  return p.r.failure?<Scroll style={{flex:1}}><View style={{gap:16,padding:20}}>
    <Text style={{color:c().danger}}>{p.r.failure}</Text>
    <DataTools transfer={p.r.transfer} disabled={p.r.transfer.busy()} recovery/>
    {["",...a.libs.current()!.copies].filter(name=>name!==a.libs.active()).map((name,i)=>
      <Action id={"recover-"+i} label={name||t("初始知识库","Original library")} press={()=>void a.libs.activate(name)}/>)}
  </View></Scroll>:<Shell p={p}/>;
}

mount(()=>{
  const libs=untracked(createLibraries);
  return <View style={{flex:1,backgroundColor:c().surface,paddingTop:safeArea().top,paddingBottom:Math.max(12,safeArea().bottom),
    paddingLeft:safeArea().left,paddingRight:safeArea().right,alignItems:"center"}}>
    <View style={{flex:1,width:"100%",maxWidth:960}}>
      {libs.error()?<View style={{padding:16}}><Text style={{color:c().danger}}>{libs.error()}</Text>
        <Action id="retry" label={t("重试","Retry")} press={()=>void libs.load()}/></View>:null}
      {libs.active()!==undefined?[libs.active()].map(()=> <Session libs={libs}/>):null}
    </View>
  </View>;
});
