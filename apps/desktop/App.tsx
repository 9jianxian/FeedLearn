import {CardOverlays} from "./features/study/CardActions";
import { CardTags } from "./features/study/Tags";
import { ImportActions } from "./features/import/ImportActions";
import { CardNotes,RelinkBar } from "./features/study/CardNotes";
import {PassageBar} from "./features/study/PassageBar";
import {droppedPath} from "./features/import/incoming";
import {QuickOpen} from "./features/QuickOpen";
import {menuRows} from "./features/ActionMenu";
import { libraryEntries, Workspace } from "./features/Workspace";
import { dialogLayout } from "./features/dialogs";
import { countsFor } from "./features/reader/queue";
import { EmptyReview } from "./features/study/ReviewTools";
import { PictureViewer } from "./features/reader/PictureViewer";
import { DataTools } from "./features/backup/DataTools";
import { NearbyLibraries } from "./features/backup/NearbyLibraries";
import { linkedSignal,signal,untracked } from "nsh";
import { StudyPanel } from "./features/study/StudyPanel";
import { ReadingTools,SectionBar,SidebarGrip } from "./features/reader/ReadingTools";
import { bookLayout,notePage } from "./features/reader/BookLayout";
import { BookSidebar } from "./features/reader/BookSidebar";
import { chapterTitles } from "./features/reader/Chapters";
import { createTasks,TaskButton,TaskToast,TaskCenter } from "./features/Tasks";
import { language, tr, nativeMessage } from "./features/i18n";
import { ClosePrompt } from "./features/settings/ClosePrompt";
import { createDeviceSettings, type DeviceSettings } from "./features/settings/device";
import { PdfOptions } from "./features/import/PdfOptions";
import { SettingsPanel } from "./features/settings/SettingsPanel";
import { PdfProgress } from "./features/import/PdfPreview";
import {ActivityBar,Feedback} from "./features/reader/ActivityBar";
import { SearchPanel,Results } from "./features/search/SearchPanel";
import { ImportPreview } from "./features/import/ImportPreview";
import { ArchiveList } from "./features/notes/ArchiveList";
import { ArchiveDetail } from "./features/notes/ArchiveDetail";
import { DetailPanel } from "./features/reader/DetailPanel";
import { createOutline, SourceTree } from "./features/notes/SourceTree";
import { ReadingCard } from "./features/reader/ReadingCard";
import { FeedPanel } from "./FeedPanel";
import { FolderPanel } from "./FolderPanel";
import { cleanup, computed, effect, fontScale, Image, keymap, mount, Scroll, Storage, Text, View, windowSize } from "nsh";
import {ReadingPaths} from "./features/reader/ReadingPaths";
import { Dialog } from "nsh/base";
import { Application, Tray, Window, type WindowPlacement } from "nsh/desktop";
import process from "process";
import {Insights} from "./features/notes/Insights";
import {Bookshelf} from "./features/notes/Bookshelf";
import {local} from "./features/i18n";
import { NotesPanel } from "./NotesPanel";
import { Button, Tip, hint, feedback, focusRing, inlineRow as row, box, small, palette } from "./Ui";
import logo from "./icon.svg";
import { Icon, type Glyph } from "./Art";
import { createReader, type Mode } from "./reader";

const nav = (): { mode: Mode; icon: Glyph; label: string }[] => [
  { mode: "feed", icon: "book", label: tr("阅读") },
  { mode: "smart", icon: "review", label: local("回顾","Review") },
  { mode: "later", icon: "clock", label: tr("稍后再看") },
  { mode: "favorite", icon: "bookmark", label: tr("我的收藏") },
  { mode: "history", icon: "history", label: tr("阅读历史") },
];

function Reader(p: { device: DeviceSettings; reader:ReturnType<typeof createReader> }) {
  const r = p.reader;
  if (r.failure) {
    const storage = r.storage;
    const choosing = !r.transfer.directory && storage.nearby().length > 0;
    return (
      <View testID="storage-error" style={{ flex: 1, backgroundColor: palette().raised, alignItems: "center", justifyContent: "center", padding: 32 }}>
        <View style={{ width: 660, height: Math.min(450, windowSize().height - 80), gap: 18 }}>
          <View style={{ ...row, gap: 12 }}>
            <Image src={logo} style={{ width: 32, height: 32 }} />
            <Text style={{ fontSize: 23, fontWeight: "600", color: palette().ink }}>{storage.nearby().length?tr("确认知识库位置"):tr("无法打开知识库")}</Text>
          </View>
          <Scroll style={{ flex: 1 }}>
            <View style={{ gap: 15 }}>
              <Text style={{ ...hint(), userSelect: "text", lineHeight: 22 }}>{nativeMessage(r.failure)}</Text>
              {!choosing ? <DataTools transfer={r.transfer} disabled={r.transfer.busy()||storage.busy()} recovery/> : null}
              <NearbyLibraries storage={storage}/>
              {!choosing || storage.choice() ? <View style={{ gap: 12 }}>
                <View style={{ height: 1, backgroundColor: palette().line }} />
                <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
                  {storage.choice()?.existing ? tr("打开已有知识库") : tr("选择一个可读写的本地文件夹")}
                </Text>
                {storage.choice() ? <Text style={{ ...hint(), color: palette().accent, userSelect: "text" }}>{storage.choice()?.path}</Text> : null}
                <Text style={{ fontSize: 14, lineHeight: 23, color: palette().ink }}>
                  {storage.choice()?.existing
                    ? tr("此位置已有知识库。确认后直接打开它，不合并或覆盖原库。")
                    : tr("请选择专用文件夹。应用会在其中创建 library 子目录，校验迁移副本后才切换。原库保持不变，无法读取时会停止。")}
                </Text>
                <Text style={hint()}>{tr("位置会保存到程序旁的 FeedLearn-*.local 文件。升级时请保留它。")}</Text>
              </View> : null}
              {storage.error() ? <Text style={{ ...hint(), color: palette().danger, userSelect: "text" }}>{storage.error()}</Text> : null}
            </View>
          </Scroll>
          <View style={{ ...row, gap: 10 }}>
            {!storage.choice() ? <Button id="portable-open" label={tr("程序目录")} disabled={storage.busy()} press={() => storage.preset(true)} /> : null}
            {!storage.choice() ? <Button id="previous-open" label={tr("上次位置")} disabled={storage.busy()} press={() => storage.preset(false)} /> : null}
            <Button id="choose-storage" label={storage.busy() ? tr("正在处理…") : storage.choice() ? tr("重新选择") : tr("选择数据目录")}
              primary={!choosing && !storage.choice()} disabled={storage.busy()} press={() => storage.choice() ? storage.reset() : storage.choose()} />
            {storage.choice() ? <Button id="confirm-storage" primary disabled={storage.busy()}
              label={storage.choice()?.existing ? tr("打开并重启") : tr("迁移并重启")}
              press={() => { if (storage.confirm()) Application.restart(); }} /> : null}
            <View style={{ flex: 1 }} />
            <Button id="retry-storage" label={tr("重新启动")} disabled={storage.busy()} press={() => Application.restart()} />
          </View>
        </View>
      </View>
    );
  }
  cleanup(r.feeds.startSchedule());
  const dismiss = () => {
    if(r.study.opened())r.leaveManagement();
    else if (r.overlay()==="notes"&&r.notes.stepBack())return;
    else if (r.overlay()==="folder")r.folder.back();
    else if (r.folderItem() !== null) r.leaveFile();
    else r.close();
  };
  const compact = computed(
    () => windowSize().width < 845 || windowSize().height < 600 || fontScale() > 1.05,
  );
  const libraryPage=()=>r.study.opened()||["notes","folder","feeds","archive"].includes(r.overlay());
  const searchingCards=()=>r.overlay()==="search"&&!r.study.opened();
  const framed=()=>libraryPage()||r.overlay()==="settings"||searchingCards();
  const {workspace,dialogPadding,dialogMax,dialogHeight,dialogTitle}=dialogLayout(r,compact);
  const stream = computed(() => ["feed", "notes", "articles", "mixed"].includes(r.mode()));
  const activityMode=()=>["favorite","later","history"].includes(r.mode());
  const active = (mode: Mode) => mode === "feed" ? stream() : r.mode() === mode;
  const tab = (mode: Mode, label: string, short: string) => (
    <View testID={"feed-" + mode} role="button" accessibilityLabel={label} onPress={() => r.choose(mode)}
      accessibilityState={{selected:r.mode()===mode}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().raised}}
      style={{ ...feedback, height: compact() ? 47 : 55, justifyContent: "center", cursor: "pointer",
        borderBottomWidth: 2, borderColor: r.mode() === mode ? palette().accent : palette().surface }}>
      <Text style={{ color: r.mode() === mode ? palette().accent : palette().muted, fontWeight: r.mode() === mode ? "600" : "400", fontSize: compact() ? 13 : 15 }}>
        {compact() ? short : label}
      </Text>
    </View>
  );
  const outline = createOutline(r);
  const tasks=createTasks(r);
  const importMenu=signal(false),quick=signal(false),dragging=signal(false);
  const acceptsDrop=()=>!r.overlay()&&!r.study.opened()&&!quick()&&!tasks.opened()&&!p.device.prompt()&&!r.pictures.viewer.photo()&&!r.study.tagging()&&!importMenu();
  const importFile=()=>fromSidebar(()=>void r.pick());
  const split=()=>r.fromSearch()&&windowSize().width>=1080&&!r.controls.focus();
  const fullText = () => r.overlay() === "detail";
  const section=()=>fullText()&&notePage(r);
  const documentKey=computed(()=>fullText()?r.viewKey():"");
  const layout=computed(()=>bookLayout(r,documentKey()));
  const headingFor=computed(()=>chapterTitles(section()?r.chapterList():[]));
  // A card starts with a clear reading column, even after a pinned book.
  const cardContents=linkedSignal(()=>{documentKey();r.continuous();return false;});
  const contents=()=>section()&&r.chapterList().length>1&&cardContents();
  const canPinContents=()=>!split()&&!r.controls.focus();
  const sideVisible=()=>!fullText()&&!split()&&!r.barsHidden()&&!r.controls.focus()&&!p.device.value().collapsed;
  const sideWidth=()=>{
    const width=windowSize().width;
    const preferred=r.controls.sidebar()||(compact()?164:outline.hasOpen()&&width>=1000?264:216);
    // At 150% scaling the minimum window has just 593 logical pixels.
    return Math.min(Math.max(164,width-(compact()?430:570)),preferred);
  };
  const tightTools=()=>split()||(windowSize().width-(sideVisible()?sideWidth()+5:0))/Math.max(1,fontScale())<(section()?790:610);
  function toggleSidebar(){
    if(fullText()){
      if(section()&&canPinContents()&&r.chapterList().length>1)toggleContents();
      return;
    }
    if(r.controls.focus()){r.controls.focus.set(false);return;}
    void p.device.save({collapsed:!p.device.value().collapsed});
  }
  function toggleContents(){
    cardContents.set(!cardContents());
  }
  const restoreSidebar = () => (
    <View testID="restore-sidebar" focusVisibleStyle={focusRing()} tooltip={<Tip label={tr("展开侧栏")+" · "+r.controls.label("sidebar")}/>} role="button" onPress={toggleSidebar}
      accessibilityLabel={tr("展开侧栏")}
      style={{ ...box, width: 32, height: 32, borderRadius: 8 }} hoverStyle={{ backgroundColor: palette().control }}>
      <Icon name="sidebar" color={palette().muted} size={18} />
    </View>
  );
  function fromSidebar(run: () => void) {
    if (fullText()) r.close();
    run();
  }
  const manage = (id: string, label: string, icon: Glyph, open: () => void) => (
    <View role="button" testID={id} accessibilityLabel={label} onPress={() => fromSidebar(open)}
      hoverStyle={{ backgroundColor: palette().hover }}
      style={{ ...row, flex: 1, flexDirection: "column", justifyContent: "center", gap: 4, cursor: "pointer", height: 48, borderRadius: 8 }}>
      <Icon name={icon} size={compact() ? 16 : 18} color={palette().muted} />
      <Text style={{ color: palette().body, fontSize: 12, numberOfLines: 1 }}>{label}</Text>
    </View>
  );
  const counts=computed(()=>countsFor(r.cards()));
  const shortcut = (run: () => void) => () => { if (!r.study.manage.panel()&&!r.paths.screen()&&!r.continuous() && !quick() && !p.device.prompt() && !r.pictures.viewer.photo()&&!r.study.opened()&&!tasks.opened()&&!importMenu()&&!r.study.tagging()) run(); };
  const score=(rating:number)=>shortcut(()=>{if(r.mode()==="smart"&&!r.overlay())r.rate(rating);});
  effect(()=>{
    const k=r.controls.keys();
    return keymap.bind({
      [k.quick]:shortcut(()=>{if(!r.overlay()||fullText())quick.set(true);}),
      [k.sidebar]: shortcut(toggleSidebar),
      [k.again]: score(0), [k.unsure]: score(1), [k.known]: score(2),
      [k.escape]: ()=>{
        if(r.bookshelf()&&r.shelf.back())return;
        if(r.continuous()){
          if(r.pictures.viewer.photo()||r.study.opened()||r.paths.screen())return;
          if(r.study.tools.popup())r.study.dismissPassage();
          else if(r.study.editing())r.study.hideDrawer();
          else r.closeBook();
          return;
        }
        shortcut(()=>r.study.drawer()?r.study.hideDrawer():r.actions.escape())();
      },
      [k.down]: shortcut(r.actions.down), [k.space]: shortcut(r.actions.down),
      [k.up]: shortcut(r.actions.up), [k.enter]: shortcut(r.actions.enter),
      [k.f]:shortcut(r.actions.f), [k.l]:shortcut(r.actions.l),
      [k.m]:shortcut(r.actions.m), [k.h]:shortcut(r.actions.h),
      [k.right]:shortcut(r.expandSection),
      [k.fullscreen]:shortcut(r.controls.fullscreen),
      [k.manage]:shortcut(()=>{if(!r.overlay()||fullText())r.study.organize();}),
      [k.tasks]:shortcut(tasks.open),
      [k.search]: shortcut(r.search),
      [k.settings]: shortcut(() => { if (!r.overlay()) r.openSettings(); }),
      [k.importFile]: shortcut(() => {if(!r.overlay()||fullText())importFile();}),
    },{when:"notEditing"});
  });
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().surface }}
      onFileDragEnter={e=>dragging.set(acceptsDrop()&&!!e.uris.length)}
      onFileDragLeave={()=>dragging.set(false)}
      onFileDrop={e=>{
        dragging.set(false);
        if(acceptsDrop()&&e.uris.length)void r.incoming({path:e.uris.length===1?droppedPath(e.uris[0]):""});
      }}>
      {sideVisible() ? <View testID="sidebar" style={{ width:sideWidth(), backgroundColor: palette().side, borderRightWidth: 1,
        borderColor: palette().line, paddingHorizontal: compact() ? 8 : 12 }}>
        <View style={{ ...row, gap: 8, height: compact() ? 48 : 60, paddingLeft: compact()?4:12 }}>
          <Image src={logo} style={{ width: compact() ? 20 : 28, height: compact() ? 20 : 28 }} />
          <Text testID="brand" style={{ flex:1,numberOfLines:1,color: palette().ink, fontWeight: "600", fontSize: compact() ? 15 : 18 }}>FeedLearn</Text>
        </View>
        {nav().map(n=><View style={{...row,...feedback,height:compact()?28:windowSize().height<730?32:36,
            marginBottom:compact()?0:2,borderRadius:6,backgroundColor:active(n.mode)?palette().tint:palette().side}}
            hoverStyle={{backgroundColor:palette().control}}>
          <View testID={"nav-"+n.mode} role="button" accessibilityLabel={n.label}
            accessibilityState={{selected:active(n.mode)}} focusVisibleStyle={focusRing()}
            onPress={()=>{r.notice.set("");r.choose(n.mode);}}
            style={{...row,flex:1,height:"100%",gap:12,cursor:"pointer",paddingLeft:compact()?8:12,
              paddingRight:compact()?8:12,borderRadius:6}}>
            <Icon name={n.icon} size={compact()?16:18} color={active(n.mode)?palette().accent:palette().muted}/>
            <Text style={{flex:1,fontSize:compact()?13:14,fontWeight:active(n.mode)?"600":"400",
              color:active(n.mode)?palette().accent:palette().body}}>{n.label}</Text>
            {n.mode!=="smart"&&counts()[n.mode]?<Text style={{...small(),fontSize:12,color:palette().faint,fontVariant:"tabular-nums"}}>
              {String(counts()[n.mode])}
            </Text>:null}
          </View>
        </View>)}
        <View
          style={{
            height: 1,
            backgroundColor: palette().line,
            marginHorizontal: 8,
            marginVertical: compact() ? 4 : windowSize().height < 730 ? 8 : 16,
          }}
        />
        <View
          style={{
            ...row,
            justifyContent: "space-between",
            marginLeft: 0,
            marginRight: compact() ? 2 : 4,
            marginBottom: compact() ? 4 : 8,
          }}
        >
          <View testID="tree-menu" role="button" accessibilityLabel={local("我的笔记，目录菜单","My notes, outline menu")}
            onPress={()=>outline.menu(undefined)} onContextMenu={e=>outline.menu(undefined,e.pagePosition)}
            tooltip={<Tip label={local("筛选与整理目录","Filter and organize outline")}/>}
            focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().control}}
            style={{...row,gap:6,flexShrink:1,height:32,paddingHorizontal:compact()?8:10,borderRadius:7,cursor:"pointer"}}>
            <Text style={{color:palette().body,fontSize:13,fontWeight:"600",numberOfLines:1,flexShrink:1}}>{tr("我的笔记")}</Text>
            <Icon name="more" size={16} color={palette().muted}/>
          </View>
          <View style={{flex:1}}/>
          {r.current() && !r.current()?.rss ? (
            <View testID="toc-locate" role="button" accessibilityLabel={tr("定位当前卡片")} onPress={outline.locate}
              tooltip={<Tip label={tr("定位当前卡片")}/>}
              style={{...box, width: 24, height: 24, borderRadius: 6}} hoverStyle={{backgroundColor: palette().control}}>
              <Icon name="locate" size={16} color={palette().muted} />
            </View>
          ) : null}
          {outline.hasOpen() ? (
            <View testID="toc-collapse" role="button" accessibilityLabel={tr("收起目录")} onPress={outline.collapse}
              tooltip={<Tip label={tr("收起目录")}/>}
              style={{ padding: 4, cursor: "pointer", borderRadius: 4 }} hoverStyle={{ backgroundColor: palette().control }}>
              <Icon name="up" size={14} color={palette().muted} />
            </View>
          ) : null}
        </View>
        <SourceTree r={r} outline={outline} compact={compact} />
        <View style={{ ...row, gap: 1, borderTopWidth: 1, borderColor: palette().line, paddingVertical: compact() ? 4 : 8 }}>
          <ImportActions shortcut={r.controls.label("importFile")} open={importMenu()} change={value=>importMenu.set(value)} file={importFile} clip={()=>fromSidebar(()=>r.openPaths("collect"))}
            folder={()=>fromSidebar(r.folder.open)} feed={()=>fromSidebar(r.feeds.open)}/>
          {manage("library",tr("知识库"),"library",()=>r.openShelf())}
          {manage("settings", tr("设置"), "settings", () => r.openSettings())}
        </View>
      </View> : null}
      {sideVisible()?<SidebarGrip controls={r.controls} size={sideWidth}/>:null}
      {split()?<View testID="results-pane" style={{width:310,borderRightWidth:1,borderColor:palette().line,backgroundColor:palette().surface}}>
        <View style={{...row,height:56,paddingHorizontal:12,gap:10,borderBottomWidth:1,borderColor:palette().line}}>
          <View testID="search" role="button" accessibilityLabel={local("修改搜索条件","Edit search")} onPress={r.close}
            style={{...row,flex:1,gap:9,borderRadius:7,paddingHorizontal:10,height:36,cursor:"pointer",backgroundColor:palette().side}}
            hoverStyle={{backgroundColor:palette().control}}>
            <Icon name="search" size={16} color={palette().muted}/>
            <Text style={{...small(),flex:1,numberOfLines:1,color:palette().ink}}>{r.query()||tr("全部")}</Text>
            <Text style={{...small(),fontVariant:"tabular-nums"}}>{r.page()?.total??0}</Text>
          </View>
        </View>
        <Results r={r}/>
      </View>:null}
      {fullText() ? (
        <View testID="detail-page" onTouchStart={()=>{if(!r.continuous())r.study.dismissPassage();}} onAuxClick={e=>r.navigateLink(e.button)} onPress={r.barsHidden()?()=>r.hidden.set(false):undefined} onContextMenu={e=>r.readingMenu(e.pagePosition)} style={{ flex: 1, backgroundColor: r.appearance.background() }}>
          {r.study.binding()?<RelinkBar s={r.study}/>:r.barsHidden()?null:section()?
            <SectionBar r={r} layout={layout()} tight={tightTools} pinned={contents} toggle={toggleContents} canPin={canPinContents}/>:
          <View style={{ ...row, gap:tightTools()?4:8, height: compact() ? 48 : 52, paddingHorizontal: compact() ? 12 : 20,
            borderBottomWidth: 1, borderColor: palette().line }}>
            {!r.fromSearch()?<View testID="close" role="button" accessibilityLabel={r.backLabel()} onPress={r.close}
              tooltip={<Tip label={r.backLabel()}/>}
              focusVisibleStyle={focusRing()} style={{ ...row, gap:6,cursor: "pointer", padding: 8, borderRadius: 6 }} hoverStyle={{ backgroundColor: palette().hover }}>
              <Icon name="back" size={18} color={palette().muted} />
              {tightTools()?null:<Text style={{ color: palette().muted, fontSize: 14 }}>{r.backLabel()}</Text>}
            </View>:null}
            <ReadingTools r={r} tight={tightTools}/>
            <View testID="detail-actions" role="button" focusVisibleStyle={focusRing()} accessibilityLabel={tr("阅读操作")} tooltip={<Tip label={tr("阅读操作")}/>}
              onPress={()=>r.readingMenu()} style={{...box,width:36,height:32,cursor:"pointer",borderRadius:6}}
              hoverStyle={{backgroundColor:palette().hover}}>
              <Icon name="more" size={20} color={palette().body}/>
            </View>
          </View>}
          <View style={{flex:1,flexDirection:"row"}}>
          {contents()&&canPinContents()&&!r.barsHidden()?
            <BookSidebar section cards={r.chapterList()} heading={headingFor()} at={r.chapterIndex}
              select={i=>{if(i!==r.chapterIndex())r.chapter(i-r.chapterIndex());}}
              width={layout().rail()} closed={layout().closed()} fold={id=>layout().fold(id)} resize={w=>layout().resize(w)}/>:null}
          <View style={{flex:1,alignItems:"center"}}>
          <View style={{ flex: 1, width: "100%", maxWidth: section()||r.original.url()?undefined:r.controls.width()||Math.max(680,Math.min(1040,r.appearance.type(compact()).fontSize*42+80)),
            paddingHorizontal: section()?0:(compact() ? 20 : 36)+r.appearance.margin(), paddingTop: section()?0:compact() ? 12 : 28,paddingBottom:section()?0:compact()?12:20, gap: section()?0:compact()?8:12 }}>
            {section() || r.barsHidden() || r.controls.focus() || r.original.url() || r.original.busy() ? null : <View style={{...row,gap:8}}><Text style={{ flex:1,color: palette().ink, fontSize: compact() ? 21 : 28, lineHeight: compact() ? 30 : 40,
              fontWeight: "600", numberOfLines: 2, userSelect: "text" }}>{r.readingTitle()}</Text><CardTags s={r.study}/></View>}
            {r.study.focus()?.quote?<Text style={{...hint(),color:palette().accent,numberOfLines:2}}>{tr("摘录")+" · "+r.study.focus()!.quote}</Text>:null}
            <DetailPanel r={r} compact={compact} layout={layout()}/>
            {r.notice()&&!r.reversal()&&!r.coverFeedback()?<View testID="detail-notice" style={{position:"absolute",bottom:16,alignSelf:"center",maxWidth:"90%",
              pointerEvents:"none",zIndex:10,paddingHorizontal:13,paddingVertical:8,borderRadius:7,
              borderWidth:1,borderColor:palette().strongBorder,backgroundColor:palette().successBg}}>
              <Text style={{fontSize:13,color:palette().success,lineHeight:19}}>{r.notice()}</Text>
            </View>:null}
          </View>
          </View>
          </View>
        </View>
      ) : (
      <View onAuxClick={e=>r.navigateLink(e.button)} style={{ flex: 1 }}>
        <View style={{ ...row, height: compact() ? 48 : 56, borderBottomWidth: 1, borderColor: palette().line,
          paddingHorizontal: compact() ? 12 : 20, gap: compact() ? 4 : 8 }}>
          {!sideVisible()?restoreSidebar():null}
          {activityMode()?<ActivityBar r={r}/>:<View style={{ ...row, flex: 1, gap: compact() ? 10 : 16 }}>
              {r.mode()==="smart"?<Text style={{color:palette().body,fontSize:15,fontWeight:"600"}}>{local("回顾","Review")}</Text>:<View style={{...row,gap:compact()?8:16}}>
              {tab("feed", r.scoped()?local("所选资料","Selection"):tr("全部"), r.scoped()?local("所选","Selected"):tr("全部"))}
              {tab("notes", tr("本地笔记"), tr("笔记"))}
              {r.feeds.available()?<View style={{...row,gap:compact()?8:16}}>
                {tab("articles", tr("订阅文章"), tr("订阅"))}
                <View style={{height:16,width:1,backgroundColor:palette().line}}/>
                {tab("mixed", tr("混合阅读"), tr("混合"))}
              </View>:null}
              </View>}
          </View>}
          {r.mode()==="favorite"||r.mode()==="later"?null:<View testID="search" tooltip={<Tip label={tr("搜索卡片")+" · "+r.controls.label("search")}/>} role="button" onPress={r.search} accessibilityLabel={tr("搜索卡片")} focusVisibleStyle={focusRing()}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{ ...row, width: compact() ? 32 : 156, justifyContent: "center", gap: 8,
              cursor: "pointer", backgroundColor: palette().raised, paddingHorizontal: compact() ? 4 : 12,
              height: compact() ? 32 : 36, borderRadius: 8 }}>
            <Icon name="search" color={palette().muted} size={16} />
            {!compact() ? <Text style={{ ...small(), flex: 1 }}>{language() === "en" ? tr("搜索") : tr("搜索卡片")}</Text> : null}
            {!compact() && r.controls.label("search").length<=7 ? <View style={{borderWidth:1,borderColor:palette().border,backgroundColor:palette().surface,borderRadius:4,paddingHorizontal:4,paddingVertical:2}}>
              <Text style={{ color: palette().muted, fontSize: 12 }}>{r.controls.label("search")}</Text>
            </View> : null}
          </View>}
          <TaskButton tasks={tasks}/>
        </View>
        {r.folder.watch.pending().length?<View testID="watch-notice" role="button" onPress={r.notes.open}
          style={{...row,backgroundColor:palette().tint,paddingHorizontal:20,paddingVertical:8,cursor:"pointer"}}>
          <Icon name="folder" size={16} color={palette().accent}/>
          <Text style={{...small(),flex:1,color:palette().accent}}>{tr("{0} 个文件夹有变化或不可用，点击查看",r.folder.watch.pending().length)}</Text>
          <Icon name="right" size={16} color={palette().accent}/>
        </View>:null}
        {r.notice()&&!r.reversal()&&!r.paths.recent() ? (
          <View
            testID="notice"
            style={{
              position: "absolute",
              top: compact() ? 60 : 82,
              right: compact() ? 204 : 252,
              pointerEvents: "none",
              zIndex: 10,
              maxWidth: compact() ? 300 : 520,
              paddingHorizontal: 13,
              paddingVertical: 8,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: palette().strongBorder,
              backgroundColor: palette().successBg,
            }}
          >
            <Text style={{ fontSize: compact() ? 12 : 13, color: palette().success, lineHeight: 19 }}>
              {r.notice()}
            </Text>
          </View>
        ) : null}
        {r.current() ? (
          <ReadingCard r={r} compact={compact} />
        ) : r.mode()==="smart"?<EmptyReview r={r}/> : (
          <View style={{ flex: 1, ...box, gap: 17, cursor: "default" }}>
            <Icon name="book" size={34} color={palette().muted} />
            <Text style={{ color: palette().ink, fontSize: 19, fontWeight: "600" }}>{tr("这里还没有卡片")}</Text>
            {r.mode() === "articles" ? <Button id="empty-feeds" label={tr("订阅管理")} press={r.feeds.open} primary />
              : r.mode() === "feed"&&!r.scoped() || r.mode() === "notes" ? <Button id="empty-import" label={tr("导入文件")} press={() => void r.pick()} primary />
              : <Button id="empty-return" label={tr("返回全部卡片")} press={() => r.choose("feed")} />}
          </View>
        )}
      </View>)}

      {(r.reversal()||r.paths.recent()||r.coverFeedback())&&r.notice()&&!r.study.opened()&&(!r.overlay()||fullText())?<Feedback r={r}/>:null}
      {fullText()&&!r.continuous()?<PassageBar s={r.study}/>:!r.overlay()&&!r.study.opened()?<PassageBar s={r.study} home/>:null}
      {fullText()&&!r.continuous()&&r.study.drawer()?<CardNotes r={r} s={r.study}/>:
        !r.overlay()&&!r.study.opened()&&r.study.drawer()&&r.study.editing()?<CardNotes r={r} s={r.study} passageOnly/>:null}
      {!r.study.opened()&&!r.overlay()?<TaskToast tasks={tasks}/>:null}
      {fullText()&&!r.study.opened()&&tasks.opened()?<Dialog open onOpenChange={e=>{if(!e.open)tasks.close();}}
        style={{...box,cursor:"default"}} backdropStyle={{backgroundColor:palette().dim}}>
        <View style={{backgroundColor:palette().surface,borderRadius:12}}><TaskCenter tasks={tasks}/></View>
      </Dialog>:null}
      {dragging()&&acceptsDrop()?<View style={{pointerEvents:"none",position:"absolute",left:12,right:12,top:12,bottom:12,borderRadius:12,
        borderWidth:2,borderColor:palette().accent,backgroundColor:palette().dim,justifyContent:"center",alignItems:"center"}}>
        <Text style={{fontSize:18,fontWeight:"600",color:palette().ink,padding:24,borderRadius:12,backgroundColor:palette().surface}}>
          {local("松开以预览文件或选择文件夹","Drop one file or folder to review")}
        </Text>
      </View>:null}
      <PictureViewer viewer={r.pictures.viewer} />
      {quick()?<QuickOpen r={r} open={quick()} close={()=>quick.set(false)}/>:null}
      <Dialog
        open={r.study.opened() || (!!r.overlay() && !fullText())}
        onOpenChange={(e) => {
          if (!e.open && !p.device.prompt()) dismiss();
        }}
        animation="none"
        style={{ ...box, cursor: "default", padding: dialogPadding(),...(searchingCards()?{justifyContent:"flex-start" as const,paddingTop:Math.min(116,Math.max(dialogPadding(),windowSize().height*.14))}:{}) }}
        backdropStyle={{ backgroundColor: palette().dim }}
      >
        <View
          testID="dialog-panel"
          style={{
            width: workspace()?"100%":"90%",
            maxWidth: workspace()?windowSize().width:searchingCards()?630:690,
            height: dialogHeight(),
            maxHeight: dialogMax(),
            backgroundColor: palette().surface,
            padding: framed()?0:compact()?14:28,
            paddingHorizontal:framed()?0:workspace()?Math.max(18,(windowSize().width-960)/2):compact()?18:28,
            overflow: "hidden",
            borderRadius:workspace()?0:searchingCards()?15:12,
            gap: compact() ? 12 : 18,
          }}
        >
          {!framed() ? <View style={{ ...row, gap: compact() ? 10 : 15 }}>
            <Text style={{ flex: 1, color: palette().ink, fontSize: compact() ? 17 : 20, fontWeight: "600", numberOfLines: 2 }}>
              {dialogTitle()}
            </Text>
            <TaskButton tasks={tasks} workspace/>
            <View
              onPress={dismiss}
              testID="close" tooltip={<Tip label={tr("关闭")+" · Esc"}/>} role="button"
              accessibilityLabel={tr("关闭")}
              style={{
                ...box,
                width: compact() ? 28 : 32,
                height: compact() ? 28 : 32,
                borderRadius: 7,
                backgroundColor: palette().control,
              }}
            >
              <Icon name="close" color={palette().muted} />
            </View>
          </View> : null}
          {r.overlay() === "message" ? (
            <Text
              style={{
                userSelect: "text",
                fontSize: compact() ? 14 : 15,
                color: palette().ink,
                lineHeight: compact() ? 23 : 26,
              }}
            >
              {r.message()}
            </Text>
          ) : null}
          {r.overlay() === "search" ? (
            <SearchPanel r={r} compact={compact} dismiss={dismiss}/>
          ) : null}
          {r.overlay() === "settings" ? <SettingsPanel r={r} device={p.device} tasks={tasks}/> : null}
          {r.overlay() === "pdfOptions" ? <PdfOptions r={r} /> : null}
          {r.overlay() === "pdf" ? <PdfProgress r={r} /> : null}
          {r.overlay() === "preview" ? (
            <ImportPreview r={r} compact={compact} dismiss={dismiss} />
          ) : null}
          {libraryPage()?<Workspace device={p.device} group={tr("知识库")} title={dialogTitle()} study={r.study.opened()} tasks={tasks} entries={libraryEntries(r,r.study.opened())} back={dismiss}>
            <View style={{flex:1,gap:8}}>
              {r.study.opened()?<StudyPanel r={r}/>:null}
              {r.overlay()==="notes"?<View style={{flex:1,gap:8}}>
                {r.duplicates()?<Insights s={r.study} duplicates/>:r.bookshelf()?<Bookshelf r={r}/>:<NotesPanel r={r}/>}
              </View>:null}
              {r.overlay()==="feeds"?<FeedPanel feeds={r.feeds}/>:null}
              {r.overlay()==="folder"?<FolderPanel folder={r.folder}/>:null}
              {r.overlay()==="archive"?<ArchiveList r={r} compact={compact} dismiss={dismiss}/>:null}
            </View>
          </Workspace>:null}
          {r.overlay() === "archiveDetail" && r.archiveSelected() ? (
            <ArchiveDetail r={r} compact={compact} />
          ) : null}
        </View>
      </Dialog>
      <CardOverlays r={r}/>
      <ReadingPaths r={r}/>
    </View>
  );
}

function showReader() {
  const reader = Window.get("main");
  reader?.show();
  reader?.restore();
  reader?.focus();
}

mount(() => {
  const windows = process.platform === "windows";
  const reader=untracked(()=>createReader());
  const trayAvailable=reader.trayAvailable;
  let visiblePlacement:WindowPlacement|undefined;
  const quit=()=>{
    reader.study.pause();
    const saved=reader.checkpoint();
    // NSH 0.10.1 includes invisible frame pixels in the normal height when
    // minimized. Keep restoreBounds' last visible placement on taskbar exit.
    if(visiblePlacement && Window.get("main")?.state()?.minimized){
      void Promise.all([saved,Storage.setItem("nsh.window:main",JSON.stringify(visiblePlacement))])
        .then(()=>Application.quit(),()=>Application.quit());
    }else void saved.then(()=>Application.quit(),()=>Application.quit());
  };
  let hidden=false;
  const restore=()=>{hidden=false;showReader();};
  const device = createDeviceSettings({
    tray: () => {
      reader.study.pause();
      void reader.checkpoint();
      const main=Window.get("main");
      try {
        if (main && trayAvailable()) { main.hide(); hidden=true; return; }
      } catch { /* Explorer may be restarting. */ }
      main?.minimize();
    },
    quit,
  },reader.prefs);
  if (windows) {
    Application.setQuitMode("lastWindowClosed");
    effect(()=>{
      const state=Window.get("main")?.state();
      if(state?.visible&&!state.minimized)visiblePlacement=state.placement;
    });
    const register = () => Tray.set({
      // Use the embedded color ICO. NSH tints SVG tray templates monochrome.
      tooltip: tr("FeedLearn · 点击打开阅读器"),
      onClick: restore,
      menu: menuRows([
        { glyph:"book",label: tr("打开 FeedLearn"), onSelect: restore },
        { group:"quit",glyph:"close",label: tr("退出 FeedLearn"), onSelect: quit },
      ]),
    });
    effect(register);
    // The first request can precede creation of the top-level window.
    const retry = setTimeout(() => {
      if (!trayAvailable()) register();
    }, 750);
    cleanup(() => clearTimeout(retry));
    const monitor=setInterval(()=>{
      if(!hidden)return;
      try { if(trayAvailable())return; register(); } catch {}
      // If Explorer drops the icon, leave the user a taskbar entry.
      const main=Window.get("main");
      main?.show();main?.minimize();hidden=false;
    },10000);
    cleanup(()=>clearInterval(monitor));
    cleanup(Application.on("reopen", restore));
    cleanup(() => Tray.set(null));
  }
  return (
    <Window
      id="main"
      title="FeedLearn"
      defaultPosition="center"
      restoreBounds={windows}
      defaultSize={{ width: 1120, height: 800 }}
      minSize={{ width: 890, height: 660 }}
      closeOnPress={!windows}
      onFocusChange={e=>{if(e.focused)reader.checkOriginal();else void reader.checkpoint();reader.study.windowFocus(e.focused);reader.transfer.dav.focus(e.focused);}}
      onClosePress={({ reason }) => {
        if (!windows) return;
        if (reason === "system") quit();
        else device.requestClose();
      }}
    >
      {() => (
        <View style={{ flex: 1 }}>
          <Reader device={device} reader={reader} />
          {windows ? <ClosePrompt device={device} /> : null}
        </View>
      )}
    </Window>
  );
});
