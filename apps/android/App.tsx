import {cleanup,computed,effect,Image,keymap,lifecycle,mount,safeArea,Text,untracked,View} from "nsh";
import {BackHandler} from "nsh/mobile";
import {TaskButton,TaskToast} from "../desktop/features/Tasks";
import {PictureViewer} from "../desktop/features/reader/PictureViewer";
import {dialogLayout} from "../desktop/features/dialogs";
import {palette as c,feedback,focusRing,small} from "../desktop/Ui";
import {Icon,type Glyph} from "../shared/Art";
import {createLibraries,phone,t,type Props,type Tab,type Libraries} from "./reader";
import {Action,center,compact,row,inset} from "./MobileUi";
import {Full,Reading,RangePicker} from "./Reading";
import {Library,Chapters,Source} from "./Library";
import {Panel,Settings} from "./Panels";
import logo from "./icon.svg";

const tabs=():[Tab,Glyph,string][]=>[["read","book",t("阅读","Read")],["review","review",t("回顾","Review")],
  ["library","library",t("知识库","Library")],["settings","settings",t("设置","Settings")]];

function Bottom(props:Props){
  const p=props.p;
  return <View style={{...row,paddingVertical:4,borderTopWidth:1,borderColor:c().line}}>
    {tabs().map(([id,icon,label])=><View testID={"tab-"+id} role="button" accessibilityLabel={label}
      accessibilityState={{selected:p.tab()===id}} focusVisibleStyle={focusRing()} pressedStyle={{opacity:0.64}}
      onPress={()=>p.navigate(id)} style={{...center,...feedback,flex:1,minHeight:48,gap:4}}>
      <Icon name={icon} size={20} color={p.tab()===id?c().accent:c().muted}/>
      <Text style={{fontSize:12,lineHeight:16,fontWeight:p.tab()===id?"600":"400",color:p.tab()===id?c().accent:c().muted}}>{label}</Text>
    </View>)}
  </View>;
}

function Shell(props:Props){
  const p=props.p;
  const r=p.r;
  const main=()=>!p.page()&&!r.overlay()&&!r.study.opened();
  const full=()=>r.overlay()==="detail"&&!r.study.opened();
  const canImport=()=>main()&&(p.tab()==="read"||p.tab()==="library");
  const reading=()=>main()&&(p.tab()==="read"||p.tab()==="review");
  const size=()=>r.appearance.value().size;
  const {dialogTitle}=dialogLayout(r,compact);
  const title=computed(()=>r.study.opened()?dialogTitle():full()?t("全文","Full text"):
    r.overlay()==="settings"?({reading:t("阅读排版","Typography"),images:t("图片与缓存","Images and cache"),data:r.transfer.dav.visible()?"WebDAV":t("数据管理","Data"),mix:t("来源配额","Source mix"),keys:t("外接键盘快捷键","Keyboard shortcuts"),general:t("外观与语言","Appearance and language")})[r.settingsPage()]:r.overlay()?dialogTitle():
    p.page()==="source"?t("卡片来源","Source"):p.page()==="chapters"?p.document():
    p.tab()==="read"?"FeedLearn":tabs().find(([id])=>id===p.tab())?.[2]);
  BackHandler.on("press",p.back);
  cleanup(untracked(()=>r.feeds.startSchedule()));
  effect(()=>{
    const active=lifecycle()==="active";
    untracked(()=>{r.study.windowFocus(active);if(!active)r.position.flush();});
  });
  effect(()=>{
    const k=r.controls.keys();
    const action=(fn:()=>void)=>()=>{if(main()&&!p.sheet()&&!p.tasks.opened()&&!r.study.tagging()&&p.tab()==="read")fn();};
    const rate=(n:number)=>()=>{if(main()&&!p.sheet()&&p.tab()==="review"&&p.revealed())p.rate(n);};
    return keymap.bind({
      [k.f]:action(r.actions.f),[k.l]:action(r.actions.l),[k.m]:action(r.actions.m),[k.h]:action(r.actions.h),
      [k.down]:action(r.actions.down),[k.space]:action(r.actions.down),[k.up]:action(r.actions.up),
      [k.enter]:action(r.openDetail),[k.left]:()=>{if(!p.sheet())r.chapter(-1);},[k.right]:()=>{if(!p.sheet())r.chapter(1);},
      [k.again]:rate(0),[k.unsure]:rate(1),[k.known]:rate(2),[k.escape]:()=>{p.back();},
      [k.tasks]:()=>{if(!p.sheet())p.tasks.open();},[k.search]:action(r.search),[k.manage]:action(()=>r.study.open("cards",true)),
      [k.settings]:()=>{if(main()&&!p.sheet())p.navigate("settings");},[k.importFile]:()=>{if(canImport()&&!p.sheet())void r.pick();},
    },{when:"notEditing"});
  });
  return <View style={{flex:1}}>
    {!full()||!r.controls.focus()?<View style={{...row,minHeight:56,paddingLeft:main()?inset():4,paddingRight:8,gap:0,backgroundColor:reading()||full()?r.appearance.background():c().surface}}>
      {!main()?<Action id="back" icon="back" label={t("返回","Back")} press={p.back}/>:reading()?
        <Image src={logo} style={{width:24,height:24,marginRight:8}}/>:null}
      {reading()?<RangePicker p={p}/>:<Text style={{flex:1,fontSize:main()?24:16,fontWeight:"600",color:c().ink,numberOfLines:1}}>{title()}</Text>}
      {main()&&p.tab()==="review"?<Action id="stats" icon="chart" label={t("阅读统计","Statistics")} press={()=>r.study.open("stats")}/>:null}
      {canImport()?<Action id="search" icon="search" label={t("搜索","Search")} press={r.search}/>:null}
      {canImport()?<Action id="import" icon="import" label={t("导入笔记","Import")} press={()=>void r.pick()}/>:null}
      {full()?<Action id="font" label={"Aa "+size()} press={()=>p.sheet.set("font")}/>:null}
      <TaskButton tasks={p.tasks} workspace={p.tasks.inPanel()}/>
    </View>:null}
    {!main()&&!full()?<View style={{height:1,marginBottom:12,backgroundColor:c().line}}/>:null}
    {r.notice()&&main()?<Text style={{...small(),backgroundColor:c().control,padding:8,numberOfLines:2}}>{r.notice()}</Text>:null}
    {full()?<Full p={p}/>:r.study.opened()||r.overlay()?<Panel p={p}/>:
      p.page()==="chapters"?<Chapters p={p}/>:p.page()==="source"?<Source p={p}/>:
      p.tab()==="library"?<Library p={p}/>:p.tab()==="settings"?<Settings p={p}/>:<Reading p={p}/>}
    {main()?<Bottom p={p}/>:null}
    {main()||full()?<TaskToast tasks={p.tasks}/>:null}
    <PictureViewer viewer={r.pictures.viewer} phone/>
  </View>;
}

function Session(a:{libs:Libraries}){
  const p=untracked(()=>phone(a.libs));
  return p.r.failure?<View style={{flex:1,...center,gap:16,padding:20}}>
    <Text style={{color:c().danger}}>{p.r.failure}</Text>
    {["",...a.libs.current()!.copies].filter(name=>name!==a.libs.active()).map((name,i)=>
      <Action id={"recover-"+i} label={name||t("初始知识库","Original library")} press={()=>void a.libs.activate(name)}/>)}
  </View>:<Shell p={p}/>;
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
