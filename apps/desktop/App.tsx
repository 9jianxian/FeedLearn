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
import { ReadingCard } from "./features/reader/ReadingCard";
import { TransferPanel } from "./features/backup/TransferPanel";
import { FeedPanel } from "./FeedPanel";
import { FolderPanel } from "./FolderPanel";
import { cleanup, computed, fontScale, Image, keymap, List, mount, Scroll, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { Application, Tray, Window } from "nsh/desktop";
import process from "process";
import { NotesPanel } from "./NotesPanel";
import { Button, hint, inlineRow as row, box, small, palette } from "./Ui";
import { Icon, logo, type Glyph } from "./Art";
import { createReader, type Mode } from "./reader";

const nav: { mode: Mode; icon: Glyph; label: string }[] = [
  { mode: "feed", icon: "stream", label: "全部卡片" },
  { mode: "smart", icon: "review", label: "智能回顾" },
  { mode: "later", icon: "clock", label: "稍后再看" },
  { mode: "favorite", icon: "bookmark", label: "我的收藏" },
  { mode: "history", icon: "history", label: "阅读历史" },
  { mode: "mastered", icon: "check", label: "已掌握" },
  { mode: "dismissed", icon: "hide", label: "已隐藏" },
];

function Reader(p: { device: DeviceSettings }) {
  const r = createReader();
  if (r.failure) {
    const storage = r.storage;
    return (
      <View testID="storage-error" style={{ flex: 1, backgroundColor: palette().raised, alignItems: "center", justifyContent: "center", padding: 32 }}>
        <View style={{ width: 660, height: Math.min(450, windowSize().height - 80), gap: 18 }}>
          <View style={{ ...row, gap: 12 }}>
            <Image src={logo} style={{ width: 32, height: 32 }} />
            <Text style={{ fontSize: 23, fontWeight: "600", color: palette().ink }}>无法打开知识库</Text>
          </View>
          <Scroll style={{ flex: 1 }}>
            <View style={{ gap: 15 }}>
              <Text style={{ ...hint(), userSelect: "text", lineHeight: 22 }}>{r.failure}</Text>
              <View style={{ height: 1, backgroundColor: palette().line }} />
              <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
                {storage.choice() ? "确认知识库位置" : "选择一个可读写的本地文件夹"}
              </Text>
              <Text style={{ fontSize: 14, lineHeight: 23, color: palette().ink }}>
                {storage.choice()?.existing
                  ? "此位置已有知识库。确认后直接打开它，不合并或覆盖原库。"
                  : "请选择专用文件夹。应用会在其中创建 library 子目录，校验迁移副本后才切换。原库保持不变，无法读取时会停止。"}
              </Text>
              <Text style={hint()}>位置会保存到程序旁的 FeedLearn-*.local 文件。升级时请保留它。</Text>
              {storage.choice() ? <Text style={{ ...hint(), color: palette().accent, userSelect: "text" }}>{storage.choice()?.path}</Text> : null}
              {storage.error() ? <Text style={{ ...hint(), color: palette().danger, userSelect: "text" }}>{storage.error()}</Text> : null}
            </View>
          </Scroll>
          <View style={{ ...row, gap: 10 }}>
            <Button id="choose-storage" label={storage.busy() ? "正在处理…" : storage.choice() ? "重新选择" : "选择数据目录"}
              primary={!storage.choice()} disabled={storage.busy()} press={storage.choose} />
            {storage.choice() ? <Button id="confirm-storage" primary disabled={storage.busy()}
              label={storage.choice()?.existing ? "打开并重启" : "迁移并重启"}
              press={() => { if (storage.confirm()) Application.restart(); }} /> : null}
            <View style={{ flex: 1 }} />
            <Button id="retry-storage" label="重新启动" disabled={storage.busy()} press={() => Application.restart()} />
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
    () => windowSize().width < 780 || windowSize().height < 600 || fontScale() > 1.05,
  );
  const dialogPadding = computed(() => (compact() ? 14 : 36));
  const dialogMax = computed(() =>
    Math.min(760, Math.max(280, windowSize().height - dialogPadding() * 2)),
  );
  const dialogHeight = computed(() =>
    r.overlay() === "settings" ? Math.min(574, dialogMax()) : r.overlay() === "notes" ? Math.min(r.notes.deleting().length ? 396 : 634, dialogMax()) : r.overlay() === "transfer" ? Math.min(r.transfer.dav.visible() ? 615 : 490, dialogMax()) : r.overlay() === "pdfOptions" || r.overlay() === "feeds" || r.overlay() === "folder" || r.overlay() === "detail" || r.overlay() === "archive" || r.overlay() === "archiveDetail"
      ? dialogMax()
      : r.overlay() === "search"
        ? Math.min(dialogMax(), compact() ? 340 : 470)
        : r.overlay() === "preview"
          ? Math.min(dialogMax(), compact() ? 380 : 620)
          : undefined,
  );
  const heading = computed(() =>
    r.mode() === "file" ? r.source() : (nav.find((n) => n.mode === r.mode())?.label ?? ""),
  );
  const stream = computed(() => ["feed", "notes", "articles", "mixed"].includes(r.mode()));
  const active = (mode: Mode) => mode === "feed" ? stream() : r.mode() === mode;
  const tab = (mode: Mode, label: string, short: string) => (
    <View testID={"feed-" + mode} role="button" accessibilityLabel={label} onPress={() => r.choose(mode)}
      style={{ height: compact() ? 49 : 63, justifyContent: "center", cursor: "pointer",
        borderBottomWidth: 2, borderColor: r.mode() === mode ? palette().accent : palette().surface }}>
      <Text style={{ color: r.mode() === mode ? palette().accent : palette().muted, fontWeight: r.mode() === mode ? "600" : "400", fontSize: compact() ? 13 : 15 }}>
        {compact() ? short : label}
      </Text>
    </View>
  );
  const manage = (id: string, label: string, icon: Glyph, open: () => void) => (
    <View role="button" testID={id} accessibilityLabel={label} onPress={open}
      hoverStyle={{ backgroundColor: palette().hover }}
      style={{ ...row, flex: 1, flexDirection: "column", justifyContent: "center", gap: 4, cursor: "pointer", height: compact() ? 52 : 58, borderRadius: 7 }}>
      <Icon name={icon} size={compact() ? 16 : 18} color={palette().muted} />
      <Text style={{ color: palette().body, fontSize: 12, numberOfLines: 1 }}>{label.slice(0, 2)}</Text>
    </View>
  );
  const count = (mode: Mode) =>
    r.cards().filter((c) => {
      if (mode === "feed" || mode === "smart") return !c.dismissed;
      if (mode === "history") return c.lastRead !== null;
      if (mode === "file" || mode === "mixed" || mode === "articles" || mode === "notes") return false;
      return c[mode];
    }).length;
  const shortcut = (run: () => void) => () => { if (!p.device.prompt()) run(); };
  cleanup(
    keymap.bind(
      {
        down: shortcut(() => r.move(1)),
        space: shortcut(() => r.move(1)),
        up: shortcut(() => r.move(-1)),
        enter: shortcut(r.openDetail),
        f: shortcut(() => r.toggle("favorite")),
        m: shortcut(() => r.toggle("mastered")),
        "mod+k": shortcut(r.search),
        "mod+,": shortcut(() => { if (!r.overlay()) r.openSettings(); }),
        "mod+o": shortcut(() => void r.pick()),
      },
      { when: "notEditing" },
    ),
  );
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().surface }}>
      <View style={{ width: compact() ? 164 : 214, backgroundColor: palette().side, borderRightWidth: 1,
        borderColor: palette().line, paddingHorizontal: compact() ? 9 : 13 }}>
        <View style={{ ...row, gap: 10, height: compact() ? 49 : 65, paddingLeft: 9 }}>
          <Image src={logo} style={{ width: compact() ? 24 : 28, height: compact() ? 24 : 28 }} />
          <Text style={{ color: palette().ink, fontWeight: "700", fontSize: compact() ? 17 : 19 }}>FeedLearn</Text>
        </View>
        {!compact() ? <Text style={{ ...small(), fontSize: 12, marginTop: 13, marginLeft: 11, marginBottom: 8 }}>阅读</Text> : null}
        {nav.map((n) => (
          <View
            testID={"nav-" + n.mode}
            onPress={() => { r.notice.set(""); r.choose(n.mode); }}
            style={{
              ...row,
              gap: compact() ? 9 : 12,
              height: compact() ? 26 : windowSize().height < 730 ? 34 : 38,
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
              {String(count(n.mode))}
            </Text>
          </View>
        ))}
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
          <Text style={small()}>我的笔记</Text>
          <View
            testID="archives"
            role="button"
            accessibilityLabel="归档管理"
            onPress={() => r.openArchives()}
            hoverStyle={{ backgroundColor: palette().control }}
            style={{ ...row, gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, cursor: "pointer" }}
          >
            <Icon name="archive" color={palette().accent} size={compact() ? 13 : 14} />
            <Text style={{ fontSize: compact() ? 12 : 13, color: palette().accent }}>
              {"归档 " + r.archiveCount()}
            </Text>
          </View>
        </View>
        <List testID="source-list" style={{ flex: 1 }} each={r.sources()} estimatedItemSize={compact() ? 34 : 42}>
          {(item) => (
            <View
              style={{
                ...row,
                gap: compact() ? 6 : 9,
                height: compact() ? 34 : 42,
                cursor: "pointer",
                borderRadius: 6,
                paddingHorizontal: compact() ? 8 : 12,
                backgroundColor: r.mode() === "file" && r.source() === item().name ? palette().tint : palette().side,
              }}
              hoverStyle={{ backgroundColor: palette().control }}
              onPress={() => r.choose("file", item().name)}
            >
              <Icon name="file" color={palette().muted} size={compact() ? 15 : 17} />
              <Text style={{ flex: 1, numberOfLines: 1, color: palette().body, fontSize: compact() ? 13 : 14 }}>
                {item().name}
              </Text>
              <Text style={small()}>{String(item().count)}</Text>
            </View>
          )}
        </List>
        <View style={{ ...row, gap: 1, borderTopWidth: 1, borderColor: palette().line, paddingVertical: compact() ? 4 : 8 }}>
          {manage("notes", "笔记管理", "library", r.notes.open)}
          {manage("feeds", "订阅管理", "rss", r.feeds.open)}
          {manage("settings", "设置", "settings", () => r.openSettings())}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ ...row, height: compact() ? 50 : 64, borderBottomWidth: 1, borderColor: palette().line,
          paddingHorizontal: compact() ? 16 : 30, gap: compact() ? 8 : 14 }}>
          <View style={{ ...row, flex: 1, gap: compact() ? 13 : 22 }}>
              {tab("feed", "全部", "全部")}
              {tab("notes", "本地笔记", "笔记")}
              {tab("articles", "订阅文章", "订阅")}
              {tab("mixed", "混合阅读", "混合")}
          </View>
          <View testID="search" role="button" onPress={r.search} accessibilityLabel="搜索卡片"
            hoverStyle={{ backgroundColor: palette().control }}
            style={{ ...row, width: compact() ? 32 : 182, justifyContent: "center", gap: 8,
              cursor: "pointer", backgroundColor: palette().side, paddingHorizontal: compact() ? 4 : 11,
              height: compact() ? 31 : 34, borderRadius: 7 }}>
            <Icon name="search" color={palette().muted} size={16} />
            {!compact() ? <Text style={{ ...small(), flex: 1 }}>搜索卡片</Text> : null}
            {!compact() ? <Text style={{ color: palette().muted, fontSize: 12 }}>Ctrl K</Text> : null}
          </View>
          <View testID="import" role="button" onPress={() => void r.pick()} accessibilityLabel="导入笔记"
            hoverStyle={{ backgroundColor: palette().hover }}
            style={{ ...row, ...box, height: compact() ? 31 : 34, paddingHorizontal: compact() ? 8 : 12,
              gap: 6, borderRadius: 7, borderColor: palette().border, borderWidth: 1 }}>
            <Icon name="import" color={palette().ink} size={15} />
            <Text style={{ color: palette().ink, fontSize: 13, fontWeight: "500" }}>导入笔记</Text>
          </View>
        </View>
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
        ) : (
          <View style={{ flex: 1, ...box, gap: 17, cursor: "default" }}>
            <Icon name="book" size={34} color={palette().muted} />
            <Text style={{ color: palette().ink, fontSize: 19, fontWeight: "600" }}>这里还没有卡片</Text>
            <View style={{ ...box, padding: 12 }} onPress={() => r.choose("feed")}>
              <Text style={{ color: palette().accent, fontSize: 15 }}>返回全部卡片</Text>
            </View>
          </View>
        )}
      </View>

      <Dialog
        open={!!r.overlay()}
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
            width: r.overlay() === "settings" ? "100%" : "90%",
            maxWidth: r.overlay() === "settings" ? 804 : 690,
            height: dialogHeight(),
            maxHeight: dialogMax(),
            backgroundColor: r.overlay() === "detail" ? r.appearance.background() : palette().surface,
            padding: r.overlay() === "settings" ? 0 : compact() ? 18 : 28,
            overflow: "hidden",
            borderRadius: compact() ? 10 : 14,
            gap: compact() ? 12 : 18,
          }}
        >
          {r.overlay() !== "settings" ? <View style={{ ...row, gap: compact() ? 10 : 15 }}>
            <Text style={{ flex: 1, color: palette().ink, fontSize: compact() ? 17 : 20, fontWeight: "600", numberOfLines: 2 }}>
              {r.overlay() === "pdfOptions" ? "章节与切分" : r.overlay() === "pdf" ? "解析 PDF" : r.overlay() === "notes" ? (r.notes.deleting().length ? "删除笔记" : "笔记管理") : r.overlay() === "transfer" ? (r.transfer.info() ? "确认恢复知识库" : r.transfer.dav.visible() ? "WebDAV 备份" : "备份与迁移") : r.overlay() === "feeds" ? (r.feeds.removing() ? "确认退订" : r.feeds.scheduleOpen() ? "自动刷新" : r.feeds.editing() ? "解析设置" : "订阅管理") : r.overlay() === "folder" ? "文件夹管理" : r.overlay() === "detail"
                ? r.current()?.title
                : r.overlay() === "preview"
                  ? r.draft()?.revision
                    ? "更新预览"
                    : "导入预览"
                  : r.overlay() === "search"
                    ? "搜索卡片"
                    : r.overlay() === "archive"
                      ? "归档卡片"
                      : r.overlay() === "archiveDetail"
                        ? (r.archiveSelected()?.title ?? "归档正文")
                        : "FeedLearn"}
            </Text>
            <View
              onPress={dismiss}
              testID="close"
              accessibilityLabel="关闭"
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
          {r.overlay() === "notes" ? <NotesPanel notes={r.notes} /> : null}
          {r.overlay() === "transfer" ? <TransferPanel transfer={r.transfer} /> : null}
          {r.overlay() === "feeds" ? <FeedPanel feeds={r.feeds} /> : null}
          {r.overlay() === "folder" ? <FolderPanel folder={r.folder} /> : null}
          {r.overlay() === "detail" ? (
            <DetailPanel r={r} compact={compact} />
          ) : null}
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
          {r.overlay() === "archive" ? (
            <ArchiveList r={r} compact={compact} dismiss={dismiss} />
          ) : null}
          {r.overlay() === "archiveDetail" && r.archiveSelected() ? (
            <ArchiveDetail r={r} compact={compact} />
          ) : null}
        </View>
      </Dialog>
    </View>
  );
}

function showReader() {
  const reader = Window.get("main");
  reader?.show();
  reader?.focus();
}

mount(() => {
  const windows = process.platform === "windows";
  const device = createDeviceSettings({
    tray: () => Window.get("main")?.hide(),
    quit: () => Application.quit(),
  });
  if (windows) {
    Application.setQuitMode("lastWindowClosed");
    Tray.set({
      tooltip: "FeedLearn · 点击打开阅读器",
      onClick: showReader,
      menu: [
        { label: "打开 FeedLearn", onSelect: showReader },
        { type: "separator" },
        { label: "退出 FeedLearn", onSelect: () => Application.quit() },
      ],
    });
    cleanup(Application.on("reopen", showReader));
    cleanup(() => Tray.set(null));
  }
  return (
    <Window
      id="main"
      title="FeedLearn"
      defaultSize={{ width: 1120, height: 800 }}
      minSize={{ width: 890, height: 660 }}
      closeOnPress={!windows}
      onClosePress={({ reason }) => {
        if (!windows) return;
        if (reason === "system") Application.quit();
        else device.requestClose();
      }}
      onModeChange={({ minimized }) => {
        if (windows && minimized) Window.get("main")?.hide();
      }}
    >
      {() => (
        <View style={{ flex: 1 }}>
          <Reader device={device} />
          {windows ? <ClosePrompt device={device} /> : null}
        </View>
      )}
    </Window>
  );
});
