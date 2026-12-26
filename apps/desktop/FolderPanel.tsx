import { tr, nativeMessage, local as t } from "./features/i18n";
import {Icon} from "./Art";
import { ImageReview } from "./features/import/ImageProgress";
import { computed,signal,List, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

import { Button, HeadingLevel, hint, row, palette } from "./Ui";

type Folder = ReturnType<typeof createReader>["folder"];
const button = () => ({ borderRadius: 7, paddingHorizontal: 13, height: 36, cursor: "pointer",
  alignItems: "center", justifyContent: "center", backgroundColor: palette().control } as const);
const labels = () => ({
  added: tr("新增"), changed: tr("更新"), moved: tr("移动"), skipped: tr("跳过"), missing: tr("缺失"), unchanged: tr("未变"),
});
export function FolderPanel(p: { folder: Folder; phone?:boolean }) {
  const f = p.folder;
  const repair=()=>!!f.scan()?.repairing;
  const only=signal(false);
  const canFilter=computed(()=>!repair()&&!!f.changeTotal()&&!!f.scan()?.items.some(v=>v.change==="unchanged"));
  const rows=computed(()=>(f.scan()?.items??[]).map((value,index)=>({value,index})).filter(v=>!only()||!canFilter()||v.value.change!=="unchanged"));
  const name=(path:string)=>p.phone?path.split("/").pop():path;
  return (
    <View style={{ flex: 1, gap: 12 }}>
      {f.imports.busy() || f.imports.incomplete() || f.imports.error() ?
        <ImageReview images={f.imports} cancel={f.reset} save={f.apply} folder/> :
      f.scanning() ? (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 16 }}>
          <Text style={{ color: palette().ink, fontSize: 17 }}>
            {f.progress() ? tr("正在检查文件 ") + f.progress()!.completed + " / " + f.progress()!.total : tr("正在准备文件夹预览…")}
          </Text>
          <Text style={hint()}>{tr("只读扫描，确认前不会改动知识库。")}</Text>
          <View testID="folder-stop" role="button" onPress={f.reset} style={button()}>
            <Text style={{ color: palette().accent }}>{tr("取消扫描")}</Text>
          </View>
        </View>
      ) : !f.scan() ? (
        <View style={{ flex: 1, gap: 12 }}>
          <View style={{gap:12,padding:14,backgroundColor:palette().raised,borderRadius:12}}>
          <View style={row}>
            <Icon name="folder" size={26} color={palette().warning}/>
            <Text style={{...hint(),flex:1}}>{tr("包含子目录中的 Markdown 和 TXT 文件。不会修改原文件，也不会自动删除失联笔记。")}</Text>
          </View>
          {f.scanError()?<Text style={{...hint(),color:palette().danger}}>{f.scanError()+(p.phone?t(" · 若授权已失效，请重新选择原文件夹。"," · Select the original folder again if access expired."):"")}</Text>:null}
          <HeadingLevel markdownLevel={f.markdownLevel} selectLevel={f.selectLevel}/>
          <View testID="folder-browse" role="button" onPress={() => f.start("")}
            style={{ ...button(), height: 44, backgroundColor: palette().fill }}>
            <Text style={{ color: "#fff", fontSize: 15, fontWeight: "600" }}>{tr("选择本地文件夹")}</Text>
          </View>
          {!p.phone?<View style={row}>
            <Input testID="folder-path" value={f.path()} onChange={(e) => f.path.set(e.value)}
              placeholder={tr("或粘贴文件夹完整路径")}
              style={{ flex: 1, height: 38, paddingHorizontal: 12, borderWidth: 1, borderColor: palette().border, borderRadius: 7, color: palette().ink }} />
            <View testID="folder-start" role="button" onPress={() => {
              const path = f.path().trim().replace(/^"|"$/g, "");
              if (path) f.start(path);
            }} style={button()}>
              <Text style={{ color: f.path().trim() ? palette().accent : palette().muted }}>{tr("扫描")}</Text>
            </View>
          </View>:null}
          </View>
          <View style={row}>
            <Text style={{ color: palette().ink, fontSize:16,fontWeight: "600", flex:1 }}>{tr("已添加的文件夹")}</Text>
            {f.watch.enabled().size?<Button id="watch-now" label={f.watch.busy()?tr("检查中…"):tr("立即检查")} disabled={f.watch.busy()} press={()=>f.watch.check()}/>:null}
          </View>
          {f.watch.enabled().size?<Text style={hint()}>{t("每 5 分钟检查。默认只提醒。自动更新仅限已导入的纯文字笔记，新增文件、移动、冲突和归档需确认。","Checks every 5 min. Auto-update applies only to existing text notes. Review new files, moves, conflicts and archives.")}</Text>:null}
          {f.watch.error()?<Text style={{...hint(),color:palette().danger}}>{f.watch.error()}</Text>:null}
          {!f.roots().length ? <Text style={hint()}>{tr("首次确认导入后，可在这里手动重新扫描。")}</Text> : (
            <List contentOffset={f.scroll.start()} onScroll={f.scroll.scroll} each={f.roots()} style={{ flex: 1 }} estimatedItemSize={116}>
              {(root, i) => (
                <View style={{paddingVertical:8,gap:4,borderBottomWidth:1,borderColor:palette().border}}>
                <View style={{ ...row,minHeight:50 }}>
                  <Icon name="folder" size={21} color={palette().warning}/>
                  <View testID={"rescan-"+i()} role="button" onPress={()=>f.start(root())} style={{flex:1,gap:3,cursor:"pointer"}}>
                    <Text style={{...hint(),color:palette().ink,numberOfLines:1}}>{p.phone?root().split("/").pop():root()}</Text>
                    <View style={row}>
                      <Text style={{fontSize:13,color:palette().accent}}>{tr("重新扫描 ›")}</Text>
                      {f.watch.reports().filter(v=>v.root===root()).map(v=><Text style={hint()}>{v.unavailable?tr("目录不可用"):tr("{0} 个文件变化",v.changes)}</Text>)}
                    </View>
                  </View>
                  <Button id={"watch-"+i()} primary={f.watch.enabled().has(root())} label={f.watch.enabled().has(root())?tr("监测中"):tr("开启监测")} press={()=>f.watch.toggle(root())}/>
                </View>
                <View style={{...row,justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
                  <Button id={"repair-folder-"+i()} label={t("迁移原件位置…","Relocate originals…")} press={()=>f.start("",root())}/>
                  {f.watch.enabled().has(root())?<View style={{...row,flexWrap:"wrap",gap:8}}>
                  {p.phone&&f.watch.reports().some(v=>v.root===root()&&v.unavailable)?
                    <Button id={"grant-"+i()} label={t("重新授权原目录","Grant access again")} press={()=>f.start("")}/>:null}
                  <Button id={"auto-folder-"+i()} primary={f.watch.automatic().has(root())}
                    label={f.watch.automatic().has(root())?t("自动更新已开启","Auto-update on"):t("开启自动更新","Enable auto-update")}
                    press={()=>f.watch.toggleAuto(root())}/>
                </View>:null}
                </View>
                </View>
              )}
            </List>
          )}
        </View>
      ) : (
        <View style={{ flex: 1, gap: 9 }}>
          <View style={row}>
            <Text style={{ ...hint(), flex: 1, numberOfLines: 2 }}>{repair()?name(f.scan()!.repairing!)+"  →  "+name(f.scan()!.root):name(f.scan()?.root??"")}</Text>
            <View role="button" testID="folder-back" onPress={f.reset} style={button()}>
              <Text style={{ fontSize: 13, color: palette().accent }}>{tr("返回")}</Text>
            </View>
          </View>
          <View style={{ ...row,flexWrap:"wrap", justifyContent: "space-between" }}>
            <Text style={{ color: palette().ink, fontWeight: "600", fontSize: 14 }}>
              {repair()?t("匹配 "+f.available().length+" / "+f.scan()!.items.length+" 份","Matched "+f.available().length+" / "+f.scan()!.items.length):(f.scan()?.items.length ?? 0) + tr(" 项 · ") + f.changeTotal() + tr(" 项变更")}
            </Text>
            {canFilter()?<Button id="folder-changes" selected={only()} label={only()?t("全部文件","All files"):t("只看变更","Changes only")} press={()=>{f.previewScroll.reset();only.set(!only());}}/>:null}
            {f.scan()?.items.some(item=>item.images) ? <Button id="folder-copy" label={tr("切换全部图片副本")} press={()=>f.folderCopy()} /> : null}
            {f.defaultFiles().length ? (
              <View role="button" testID="folder-all" onPress={f.selectAll} style={{ paddingVertical: 5, cursor: "pointer" }}>
                <Text style={{ fontSize: 13, color: palette().accent }}>{f.allPicked() ? tr("取消全选") : repair()?t("全选匹配项","Select matches"):tr("全选可导入项")}</Text>
              </View>
            ) : null}
          </View>
          <Text style={hint()}>{repair()?t("仅更新勾选的原件位置。卡片、批注和收藏不变。未匹配的笔记仍保留原位置。","Only selected paths change. Cards and annotations stay intact. Unmatched notes keep their original locations."):tr("缺失或读取失败的文件保留原卡。需要确认的章节请先查看差异。")}</Text>
          {!f.scan()?.items.length ? <Text style={hint()}>{tr("文件夹为空")}</Text> : (
            <List contentOffset={f.previewScroll.start()} onScroll={f.previewScroll.scroll} each={rows()} estimatedItemSize={p.phone?120:68} style={{ flex: 1 }}>
              {(record) => {
                const i=()=>record().index,entry=()=>record().value;
                const counts = () => f.reviewed().get(i())?.counts ?? entry().counts;
                const locked = () => !f.available().includes(i()) || !!counts().conflicts;
                return (
                  <View style={{ ...row, minHeight:68, flexWrap:p.phone?"wrap":"nowrap",paddingBottom:p.phone?6:0, borderBottomWidth: 1, borderColor: palette().border }}>
                    <View testID={"folder-file-" + i()} role="button"
                      onPress={() => { if (counts().conflicts && entry().change === "changed") f.review(i()); else if (!locked()&&!entry().legacy) f.toggle(i()); }}
                      style={{ ...row, flex: 1,minWidth:p.phone?"95%":0, height: 64, cursor: locked() && !counts().conflicts ? "default" : "pointer" }}>
                      <View style={{ width: 18, height: 18, borderRadius: 5, alignItems: "center", justifyContent: "center",
                        borderWidth: 1, borderColor: f.selected().has(i()) ? palette().accent : palette().border,
                        backgroundColor: locked() ? palette().border : f.selected().has(i()) ? palette().fill : palette().surface }}>
                        <Text style={{ fontSize: 13, color: "#fff" }}>{f.selected().has(i()) ? "✓" : ""}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ fontSize: 14, color: palette().ink, numberOfLines: 1 }}>{entry().relative}</Text>
                        <Text style={{ fontSize: 12, numberOfLines: 1, color: counts().conflicts ? palette().danger : palette().muted }}>
                          {counts().conflicts ? tr("待确认 ") + counts().conflicts : f.links().has(i()) ? tr("关联原笔记，保留学习状态")
                            : entry().legacy?t("与已导入的单文件内容相同","Identical to an imported note"): entry().reason==="插图更新" ? tr("插图更新") : entry().change === "changed" ? tr("新增 ") + counts().added + tr(" · 修改 ") + counts().modified + tr(" · 归档 ") + counts().toArchive + tr(" · 恢复 ") + counts().restored
                            : nativeMessage(entry().reason ?? "") || counts().added + tr(" 张卡片")}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 12, color: locked() ? palette().muted : palette().accent }}>{f.links().has(i()) ? tr("关联") : labels()[entry().change]}</Text>
                    {entry().images ? <Button id={"folder-image-"+i()} label={f.folderCopies().has(i()) ? tr("保存副本") : tr("关联原件")} primary={f.folderCopies().has(i())} press={()=>f.folderCopy(i())} /> : null}
                    {entry().change === "changed" ? (
                      <View role="button" testID={"folder-review-" + i()} onPress={() => f.review(i())} style={button()}>
                        <Text style={{ color: palette().accent, fontSize: 13 }}>{tr("查看差异")}</Text>
                      </View>
                    ) : entry().legacy ? (
                      <View style={{...row,gap:4,flexWrap:"wrap"}}>
                        <Button id={"folder-keep-"+i()} label={t("保留单篇","Keep single")} primary={!f.selected().has(i())} press={()=>f.legacyChoice(i(),"keep")}/>
                        <Button id={"folder-link-"+i()} label={t("纳入文件夹","Move into folder")} primary={f.links().has(i())} press={()=>f.legacyChoice(i(),"join")}/>
                        <Button id={"folder-new-"+i()} label={t("独立导入","Import separately")} primary={f.selected().has(i())&&!f.links().has(i())} press={()=>f.legacyChoice(i(),"new")}/>
                      </View>
                    ) : null}
                  </View>
                );
              }}
            </List>
          )}
          <View style={{ ...row, justifyContent: "flex-end" }}>
            <Text style={{ ...hint(), flex: 1 }}>{tr("已选 ") + f.selected().size + tr(" 个文件")}</Text>
            <Button id="folder-apply" primary disabled={!f.selected().size} press={f.apply} label={repair()?t("确认修复","Confirm move"):tr("确认同步")} />
          </View>
        </View>
      )}
    </View>
  );
}
