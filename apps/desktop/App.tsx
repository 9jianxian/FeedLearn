import { CardNotes } from "./features/study/CardNotes";
import { libraryEntries, Workspace } from "./features/Workspace";
import { dialogLayout } from "./features/dialogs";
import { countsFor } from "./features/reader/queue";
import { EmptyReview } from "./features/study/ReviewTools";
import { PictureViewer } from "./features/reader/PictureViewer";
import { NearbyLibraries } from "./features/backup/NearbyLibraries";
import { untracked } from "nsh";
import { StudyPanel } from "./features/study/StudyPanel";
import { ReadingTools,SidebarGrip } from "./features/reader/ReadingTools";
import { createTasks,TaskCenter } from "./features/Tasks";
import { language, tr, nativeMessage } from "./features/i18n";
import { ClosePrompt } from "./features/settings/ClosePrompt";
import { createDeviceSettings, type DeviceSettings } from "./features/settings/device";
import { PdfOptions } from "./features/import/PdfOptions";
import { SettingsPanel } from "./features/settings/SettingsPanel";
import { PdfProgress } from "./features/import/PdfPreview";
import { SearchPanel } from "./features/search/SearchPanel";
import { ImportPreview } from "./features/import/ImportPreview";
import { ArchiveList } from "./features/notes/ArchiveList";
import { ArchiveDetail } from "./features/notes/ArchiveDetail";
import { DetailPanel } from "./features/reader/DetailPanel";
import { createOutline, SourceTree } from "./features/notes/SourceTree";
import { ReadingCard } from "./features/reader/ReadingCard";
import { TransferPanel } from "./features/backup/TransferPanel";
import { FeedPanel } from "./FeedPanel";
import { FolderPanel } from "./FolderPanel";
import { cleanup, computed, effect, fontScale, Image, keymap, mount, Scroll, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { Application, Tray, Window } from "nsh/desktop";
import process from "process";
import { NotesPanel } from "./NotesPanel";
import { Button, Tip, hint, inlineRow as row, box, small, palette } from "./Ui";
import { Icon, logo, type Glyph } from "./Art";
import { createReader, type Mode } from "./reader";

const nav = (): { mode: Mode; icon: Glyph; label: string }[] => [
  { mode: "feed", icon: "book", label: tr("阅读") },
  { mode: "smart", icon: "review", label: tr("智能回顾") },
  { mode: "later", icon: "clock", label: tr("稍后再看") },
  { mode: "favorite", icon: "bookmark", label: tr("我的收藏") },
  { mode: "history", icon: "history", label: tr("阅读历史") },
  { mode: "mastered", icon: "check", label: tr("已掌握") },
  { mode: "dismissed", icon: "hide", label: tr("已隐藏") },
];

function Reader(p: { device: DeviceSettings; reader:ReturnType<typeof createReader> }) {
  const r = p.reader;
  if (r.failure) {
    const storage = r.storage;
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
              <NearbyLibraries storage={storage}/>
              <View style={{ height: 1, backgroundColor: palette().line }} />
              <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
                {storage.choice() ? tr("确认知识库位置") : tr("选择一个可读写的本地文件夹")}
              </Text>
              <Text style={{ fontSize: 14, lineHeight: 23, color: palette().ink }}>
                {storage.choice()?.existing
                  ? tr("此位置已有知识库。确认后直接打开它，不合并或覆盖原库。")
                  : tr("请选择专用文件夹。应用会在其中创建 library 子目录，校验迁移副本后才切换。原库保持不变，无法读取时会停止。")}
              </Text>
              <Text style={hint()}>{tr("位置会保存到程序旁的 FeedLearn-*.local 文件。升级时请保留它。")}</Text>
              {storage.choice() ? <Text style={{ ...hint(), color: palette().accent, userSelect: "text" }}>{storage.choice()?.path}</Text> : null}
              {storage.error() ? <Text style={{ ...hint(), color: palette().danger, userSelect: "text" }}>{storage.error()}</Text> : null}
            </View>
          </Scroll>
          <View style={{ ...row, gap: 10 }}>
            {!storage.choice() ? <Button id="portable-open" label={tr("程序目录")} disabled={storage.busy()} press={() => storage.preset(true)} /> : null}
            {!storage.choice() ? <Button id="previous-open" label={tr("上次位置")} disabled={storage.busy()} press={() => storage.preset(false)} /> : null}
            <Button id="choose-storage" label={storage.busy() ? tr("正在处理…") : storage.choice() ? tr("重新选择") : tr("选择数据目录")}
              primary={!storage.choice()} disabled={storage.busy()} press={storage.choose} />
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
    if (r.notes.deleting().length) r.notes.deleting.set([]);
    else if (r.folderItem() !== null) r.leaveFile();
    else r.close();
  };
  const compact = computed(
    () => windowSize().width < 845 || windowSize().height < 600 || fontScale() > 1.05,
  );
  const libraryPage=()=>["notes","folder","feeds","archive"].includes(r.overlay());
  const framed=()=>libraryPage()||r.overlay()==="settings";
  const {workspace,dialogPadding,dialogMax,dialogHeight,dialogTitle}=dialogLayout(r,compact);
  const heading = computed(() =>
    r.mode() === "file" ? r.source() : (nav().find((n) => n.mode === r.mode())?.label ?? ""),
  );
  const stream = computed(() => ["feed", "notes", "articles", "mixed"].includes(r.mode()));
  const active = (mode: Mode) => mode === "feed" ? stream() : r.mode() === mode;
  const tab = (mode: Mode, label: string, short: string) => (
    <View testID={"feed-" + mode} role="button" accessibilityLabel={label} onPress={() => r.choose(mode)}
      style={{ height: compact() ? 49 : 55, justifyContent: "center", cursor: "pointer",
        borderBottomWidth: 2, borderColor: r.mode() === mode ? palette().accent : palette().surface }}>
      <Text style={{ color: r.mode() === mode ? palette().accent : palette().muted, fontWeight: r.mode() === mode ? "600" : "400", fontSize: compact() ? 13 : 15 }}>
        {compact() ? short : label}
      </Text>
    </View>
  );
  const outline = createOutline(r);
  const tasks=createTasks(r);
  const sideVisible=()=>!r.study.drawer()&&!p.device.value().collapsed&&!r.controls.focus();
  const sideWidth=()=>{
    const width=windowSize().width;
    const preferred=r.controls.sidebar()||(compact()?164:outline.hasOpen()&&width>=1000?264:214);
    // At 150% scaling the minimum window has just 593 logical pixels.
    return Math.min(Math.max(164,width-(compact()?430:570)),preferred);
  };
  const fullText = () => r.overlay() === "detail";
  const tightTools=()=>r.study.drawer()||windowSize().width-(sideVisible()?sideWidth()+5:0)<610;
  const toggleSidebar = () => {if(r.controls.focus())r.controls.focus.set(false);else void p.device.save({ collapsed: !p.device.value().collapsed });};
  const sidebarToggle = () => (
    <View testID="toggle-sidebar" role="button" onPress={toggleSidebar}
      accessibilityLabel={p.device.value().collapsed ? tr("展开侧栏") : tr("收起侧栏")}
      style={{ ...box, width: 30, height: 32, borderRadius: 6 }} hoverStyle={{ backgroundColor: palette().control }}>
      <Icon name="sidebar" color={palette().muted} size={18} />
    </View>
  );
  function fromSidebar(run: () => void) {
    if (fullText()) r.close();
    run();
  }
  const manage = (id: string, label: string, icon: Glyph, open: () => void) => (
    <View role="button" testID={id} accessibilityLabel={label} onPress={() => id==="study"?open():fromSidebar(open)}
      hoverStyle={{ backgroundColor: palette().hover }}
      style={{ ...row, flex: 1, flexDirection: "column", justifyContent: "center", gap: 4, cursor: "pointer", height: compact() ? 52 : 58, borderRadius: 7 }}>
      <Icon name={icon} size={compact() ? 16 : 18} color={palette().muted} />
      <Text style={{ color: palette().body, fontSize: 12, numberOfLines: 1 }}>{id === "notes" ? tr("笔记") : id === "feeds" ? tr("订阅") : id==="study"?tr("知识"):tr("设置")}</Text>
    </View>
  );
  const counts=computed(()=>countsFor(r.cards()));
  const shortcut = (run: () => void) => () => { if (!p.device.prompt() && !r.pictures.viewer.photo()&&!r.study.opened()&&!tasks.opened()) run(); };
  const score=(rating:number)=>shortcut(()=>{if(r.mode()==="smart"&&!r.overlay())r.rate(rating);});
  effect(()=>
    keymap.bind(
      {
        "mod+b": shortcut(toggleSidebar),
        "1":score(0),"2":score(1),"3":score(2),
        escape: shortcut(()=>r.study.drawer()?r.study.hideDrawer():r.actions.escape()),
        down: shortcut(r.actions.down),
        space: shortcut(r.actions.down),
        up: shortcut(r.actions.up),
        enter: shortcut(r.actions.enter),
        [r.controls.keys().f]:shortcut(r.actions.f),
        [r.controls.keys().l]:shortcut(r.actions.l),
        [r.controls.keys().m]:shortcut(r.actions.m),
        [r.controls.keys().h]:shortcut(r.actions.h),
        left:shortcut(()=>r.chapter(-1)),
        right:shortcut(()=>r.chapter(1)),
        "mod+shift+k":shortcut(()=>{if(!r.overlay()||fullText())r.study.open("cards",true);}),
        "mod+shift+t":shortcut(tasks.open),
        "mod+k": shortcut(r.search),
        "mod+,": shortcut(() => { if (!r.overlay()) r.openSettings(); }),
        "mod+o": shortcut(() => void r.pick()),
      },
      { when: "notEditing" },
    ),
  );
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().surface }}>
      {sideVisible() ? <View testID="sidebar" style={{ width:sideWidth(), backgroundColor: palette().side, borderRightWidth: 1,
        borderColor: palette().line, paddingHorizontal: compact() ? 9 : 13 }}>
        <View style={{ ...row, gap: compact()?5:10, height: compact() ? 49 : 65, paddingLeft: compact()?2:9 }}>
          <Image src={logo} style={{ width: compact() ? 21 : 28, height: compact() ? 21 : 28 }} />
          <Text testID="brand" style={{ flex:1,numberOfLines:1,color: palette().ink, fontWeight: "700", fontSize: compact() ? 15 : 19 }}>FeedLearn</Text>
          <View role="button" testID="tasks" onPress={tasks.open} accessibilityLabel={tr("后台任务")} tooltip={<Tip label={tr("后台任务")+" · Ctrl+Shift+T"}/>}
            style={{...box,width:26,height:30,borderRadius:6}} hoverStyle={{backgroundColor:palette().hover}}>
            <Icon name="clock" size={16} color={tasks.list().length?palette().accent:palette().muted}/>
          </View>
        </View>
        {nav().slice(0,4).map((n) => (
          <View
            testID={"nav-" + n.mode}
            onPress={() => { r.notice.set(""); r.choose(n.mode); }}
            style={{
              ...row,
              gap: compact() ? 9 : 12,
              height: compact() ? 25 : windowSize().height < 730 ? 34 : 38,
              cursor: "pointer",
              paddingHorizontal: compact() ? 8 : 12,
              marginBottom: compact() ? 0 : 2,
              borderRadius: 6,
              backgroundColor: active(n.mode) ? palette().tint : palette().side,
            }}
            hoverStyle={{ backgroundColor: palette().control }}
          >
            <Icon name={n.icon} size={compact() ? 16 : 18} color={active(n.mode) ? palette().accent : palette().muted} />
            <Text
              style={{
                fontSize: compact() ? 13 : 14,
                flex: 1,
                fontWeight: active(n.mode) ? "600" : "400",
                color: active(n.mode) ? palette().accent : palette().body,
              }}
            >
              {n.label}
            </Text>
            <Text style={{ ...small(), color: active(n.mode) ? palette().accent : palette().muted }}>
              {String(counts()[n.mode]??0)}
            </Text>
          </View>
        ))}
        <View testID="nav-marks" role="button" onPress={()=>r.study.open("marks")}
          hoverStyle={{backgroundColor:palette().hover}} style={{...row,cursor:"pointer",gap:compact()?9:12,height:compact()?26:36,paddingHorizontal:compact()?8:12,borderRadius:6}}>
          <Icon name="edit" size={compact()?16:18} color={palette().muted}/>
          <Text style={{color:palette().body,fontSize:compact()?13:14}}>{tr("批注")}</Text>
        </View>
        <View style={{...row,justifyContent:"space-between",paddingHorizontal:6}}>
          {nav().slice(4).map(n=><View testID={"nav-"+n.mode} role="button" accessibilityLabel={n.label}
            tooltip={<Tip label={n.label+"  "+(counts()[n.mode]??0)}/>} onPress={()=>r.choose(n.mode)}
            hoverStyle={{backgroundColor:palette().hover}} style={{...box,height:compact()?28:36,flex:1,borderRadius:6,
              backgroundColor:active(n.mode)?palette().tint:palette().side}}>
            <Icon name={n.icon} color={active(n.mode)?palette().accent:palette().muted} size={17}/>
          </View>)}
        </View>
        <View
          style={{
            height: 1,
            backgroundColor: palette().line,
            marginHorizontal: compact() ? 8 : 10,
            marginVertical: compact() ? 6 : windowSize().height < 730 ? 9 : 16,
          }}
        />
        <View
          style={{
            ...row,
            justifyContent: "space-between",
            marginLeft: compact() ? 8 : 12,
            marginRight: compact() ? 3 : 6,
            marginBottom: compact() ? 4 : 7,
          }}
        >
          <View testID="tree-menu" role="button" onPress={()=>outline.menu(undefined)} tooltip={<Tip label={tr("筛选目录")}/>}
            style={{...row,flex:1,gap:3,cursor:"pointer"}}>
            <Text style={{...small(),numberOfLines:1,flexShrink:1}}>{tr("我的笔记")}</Text>
            <Icon name="down" size={12} color={palette().muted}/>
          </View>
          {r.current() && !r.current()?.rss ? (
            <View testID="toc-locate" role="button" accessibilityLabel={tr("定位当前卡片")} onPress={outline.locate}
              tooltip={<Tip label={tr("定位当前卡片")}/>}
              style={{...box, width: 25, height: 25, borderRadius: 5}} hoverStyle={{backgroundColor: palette().control}}>
              <Icon name="locate" size={16} color={palette().accent} />
            </View>
          ) : null}
          {outline.hasOpen() ? (
            <View testID="toc-collapse" role="button" accessibilityLabel={tr("收起目录")} onPress={outline.collapse}
              tooltip={<Tip label={tr("收起目录")}/>}
              style={{ padding: 4, cursor: "pointer", borderRadius: 4 }} hoverStyle={{ backgroundColor: palette().control }}>
              <Icon name="up" size={14} color={palette().muted} />
            </View>
          ) : null}
          <View
            testID="archives"
            role="button"
            accessibilityLabel={tr("归档管理")}
            onPress={() => fromSidebar(() => r.openArchives())}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{ ...row, gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, cursor: "pointer" }}
          >
            <Icon name="archive" color={palette().accent} size={compact() ? 13 : 14} />
            <Text style={{ fontSize: compact() ? 12 : 13, color: palette().accent }}>
              {tr("归档 ") + r.archiveCount()}
            </Text>
          </View>
        </View>
        <SourceTree r={r} outline={outline} compact={compact} />
        <View style={{ ...row, gap: 1, borderTopWidth: 1, borderColor: palette().line, paddingVertical: compact() ? 4 : 8 }}>
          {manage("notes", tr("笔记管理"), "library", r.notes.open)}
          {manage("feeds", tr("订阅管理"), "rss", r.feeds.open)}
          {manage("study",tr("知识管理"),"book",()=>r.study.open())}
          {manage("settings", tr("设置"), "settings", () => r.openSettings())}
        </View>
      </View> : null}
      {sideVisible()?<SidebarGrip controls={r.controls} size={sideWidth}/>:null}
      {fullText() ? (
        <View testID="detail-page" onContextMenu={e=>r.readingMenu(e.pagePosition)} style={{ flex: 1, backgroundColor: r.appearance.background() }}>
          <View style={{ ...row, gap:tightTools()?4:8, height: compact() ? 50 : 56, paddingHorizontal: compact() ? 12 : 24,
            borderBottomWidth: 1, borderColor: palette().line }}>
            {!r.study.drawer()?sidebarToggle():null}
            <View testID="close" role="button" accessibilityLabel={tr("返回卡片")} onPress={r.close}
              tooltip={<Tip label={tr("返回卡片")}/>}
              style={{ ...row, cursor: "pointer", padding: 7, borderRadius: 7 }} hoverStyle={{ backgroundColor: palette().hover }}>
              <Icon name="back" size={18} color={palette().accent} />
              {tightTools()?null:<Text style={{ color: palette().accent, fontSize: 14 }}>{tr("返回卡片")}</Text>}
            </View>
            <View style={{ flex: 1 }} />
            <ReadingTools r={r} tight={tightTools}/>
            <View testID="detail-actions" role="button" accessibilityLabel={tr("阅读操作")} tooltip={<Tip label={tr("阅读操作")}/>}
              onPress={()=>r.readingMenu()} style={{...box,width:36,height:32,cursor:"pointer",borderRadius:6}}
              hoverStyle={{backgroundColor:palette().hover}}>
              <Text style={{color:palette().body,fontSize:18,fontWeight:"700"}}>···</Text>
            </View>
          </View>
          <View style={{ flex: 1, alignSelf: "center", width: "100%", maxWidth: r.controls.width(),
            paddingHorizontal: compact() ? 18 : 38, paddingVertical: compact() ? 14 : 26, gap: 12 }}>
            {r.original.url() || r.original.busy() ? null : <Text style={{ color: palette().ink, fontSize: compact() ? 20 : 26, lineHeight: compact() ? 27 : 35,
              fontWeight: "700", numberOfLines: 2, userSelect: "text" }}>{r.readingTitle()}</Text>}
            {r.study.focus()?.quote?<Text style={{...hint(),color:palette().accent,numberOfLines:2}}>{tr("摘录")+" · "+r.study.focus()!.quote}</Text>:null}
            {r.notice()?<Text style={hint()}>{r.notice()}</Text>:null}
            <DetailPanel r={r} compact={compact} />
          </View>
        </View>
      ) : (
      <View style={{ flex: 1 }}>
        <View style={{ ...row, height: compact() ? 50 : 56, borderBottomWidth: 1, borderColor: palette().line,
          paddingHorizontal: compact() ? 10 : 18, gap: compact() ? 6 : 10 }}>
          {sidebarToggle()}
          <View style={{ ...row, flex: 1, gap: compact() ? 10 : 16 }}>
              {tab("feed", tr("全部"), tr("全部"))}
              {tab("notes", tr("本地笔记"), tr("笔记"))}
              {tab("articles", tr("订阅文章"), tr("订阅"))}
              {tab("mixed", tr("混合阅读"), tr("混合"))}
          </View>
          <View testID="search" tooltip={<Tip label={tr("搜索卡片")+" · Ctrl+K"}/>} role="button" onPress={r.search} accessibilityLabel={tr("搜索卡片")}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{ ...row, width: compact() ? 32 : 145, justifyContent: "center", gap: 8,
              cursor: "pointer", backgroundColor: palette().raised, paddingHorizontal: compact() ? 4 : 11,
              height: compact() ? 31 : 34, borderRadius: 7 }}>
            <Icon name="search" color={palette().muted} size={16} />
            {!compact() ? <Text style={{ ...small(), flex: 1 }}>{language() === "en" ? tr("搜索") : tr("搜索卡片")}</Text> : null}
            {!compact() ? <Text style={{ color: palette().muted, fontSize: 12 }}>Ctrl K</Text> : null}
          </View>
          <View testID="import" role="button" onPress={() => void r.pick()} accessibilityLabel={tr("导入笔记")}
            hoverStyle={{ backgroundColor: palette().hover }}
            style={{ ...row, ...box, height: compact() ? 31 : 34, paddingHorizontal: compact() ? 8 : 12,
              gap: 7, borderRadius: 6 }}>
            <Icon name="import" color={palette().ink} size={15} />
            <Text style={{ color: palette().ink, fontSize: 13, fontWeight: "500" }}>{tr("导入笔记")}</Text>
          </View>
        </View>
        {r.folder.watch.pending().length?<View testID="watch-notice" role="button" onPress={r.folder.open}
          style={{...row,backgroundColor:palette().tint,paddingHorizontal:20,paddingVertical:8,cursor:"pointer"}}>
          <Icon name="folder" size={16} color={palette().accent}/>
          <Text style={{...small(),flex:1,color:palette().accent}}>{tr("{0} 个文件夹有变化或不可用，点击查看",r.folder.watch.pending().length)}</Text>
          <Icon name="right" size={16} color={palette().accent}/>
        </View>:null}
        {r.notice() ? (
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
          <ReadingCard r={r} compact={compact} heading={heading} stream={stream} />
        ) : r.mode()==="smart"?<EmptyReview r={r}/> : (
          <View style={{ flex: 1, ...box, gap: 17, cursor: "default" }}>
            <Icon name="book" size={34} color={palette().muted} />
            <Text style={{ color: palette().ink, fontSize: 19, fontWeight: "600" }}>{tr("这里还没有卡片")}</Text>
            {r.mode() === "articles" ? <Button id="empty-feeds" label={tr("订阅管理")} press={r.feeds.open} primary />
              : r.mode() === "feed" || r.mode() === "notes" ? <Button id="empty-import" label={tr("导入文件")} press={() => void r.pick()} primary />
              : <Button id="empty-return" label={tr("返回全部卡片")} press={() => r.choose("feed")} />}
          </View>
        )}
      </View>)}

      {fullText() && r.study.drawer()?<CardNotes s={r.study}/>:null}
      <PictureViewer viewer={r.pictures.viewer} />
      <Dialog
        open={!!r.overlay() && !fullText()}
        onOpenChange={(e) => {
          if (!e.open && !p.device.prompt()) dismiss();
        }}
        animation="fade"
        style={{ ...box, cursor: "default", padding: dialogPadding() }}
        backdropStyle={{ backgroundColor: palette().dim }}
      >
        <View
          testID="dialog-panel"
          style={{
            width: workspace()?"100%":"90%",
            maxWidth: workspace()?windowSize().width:690,
            height: dialogHeight(),
            maxHeight: dialogMax(),
            backgroundColor: palette().surface,
            padding: framed()?0:compact()?14:28,
            paddingHorizontal:framed()?0:workspace()?Math.max(18,(windowSize().width-960)/2):compact()?18:28,
            overflow: "hidden",
            borderRadius:workspace()?0:10,
            gap: compact() ? 12 : 18,
          }}
        >
          {!framed() ? <View style={{ ...row, gap: compact() ? 10 : 15 }}>
            <Text style={{ flex: 1, color: palette().ink, fontSize: compact() ? 17 : 20, fontWeight: "600", numberOfLines: 2 }}>
              {dialogTitle()}
            </Text>
            {tasks.list().length?<Button id="dialog-tasks" label={tr("后台任务")} press={tasks.open}/>:null}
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
          {r.overlay() === "transfer" ? <TransferPanel transfer={r.transfer} /> : null}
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
            <SearchPanel r={r} compact={compact} />
          ) : null}
          {r.overlay() === "settings" ? <SettingsPanel r={r} device={p.device} /> : null}
          {r.overlay() === "pdfOptions" ? <PdfOptions r={r} /> : null}
          {r.overlay() === "pdf" ? <PdfProgress r={r} /> : null}
          {r.overlay() === "preview" ? (
            <ImportPreview r={r} compact={compact} dismiss={dismiss} />
          ) : null}
          {libraryPage()?<Workspace group={tr("知识库")} title={dialogTitle()} entries={libraryEntries(r)} back={dismiss}>
            <View style={{flex:1,gap:8}}>
              {tasks.list().length?<View style={{alignSelf:"flex-end"}}><Button id="dialog-tasks" label={tr("后台任务")} press={tasks.open}/></View>:null}
              {r.overlay()==="notes"?<NotesPanel notes={r.notes} cards={r.cards}/>:null}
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
      <StudyPanel r={r}/>
      <TaskCenter tasks={tasks}/>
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
  const quit=()=>{reader.study.pause();reader.position.flush();Application.quit();};
  let hidden=false;
  const restore=()=>{hidden=false;showReader();};
  const device = createDeviceSettings({
    tray: () => {
      reader.study.pause();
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
    const register = () => Tray.set({
      // Use the embedded color ICO. NSH tints SVG tray templates monochrome.
      tooltip: tr("FeedLearn · 点击打开阅读器"),
      onClick: restore,
      menu: [
        { label: tr("打开 FeedLearn"), onSelect: restore },
        { type: "separator" },
        { label: tr("退出 FeedLearn"), onSelect: quit },
      ],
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
      defaultSize={{ width: 1120, height: 800 }}
      minSize={{ width: 890, height: 660 }}
      closeOnPress={!windows}
      onFocusChange={e=>reader.study.windowFocus(e.focused)}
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
