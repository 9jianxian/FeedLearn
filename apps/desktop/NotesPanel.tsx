import { tr } from "./features/i18n";
import { ImageProgress } from "./features/import/ImageProgress";
import { computed,windowSize,List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "./Art";
import { Button, handset, SelectBox, Tip, hint, row, palette } from "./Ui";
import type { createReader } from "./reader";

type Notes = ReturnType<typeof createReader>["notes"];
type Note = ReturnType<Notes["imports"]>[number];
const title = (n: Note) => n.relative?.split("/").pop() || n.name;
const path = (n: Note) => n.root ? n.root + " / " + n.relative : tr("单文件导入");

function ConfirmRemoval(p: { notes: Notes }) {
  const n = p.notes;
  const sum = (key: "active" | "archived" | "favorites") => n.deleting().reduce((v, item) => v + item[key], 0);
  return (
    <View style={{ flex: 1, gap: 14 }}>
      <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>
        {tr("从知识库删除 ") + n.deleting().length + tr(" 份笔记？")}
      </Text>
      <Text style={hint()}>{sum("active") + tr(" 张卡片  ·  ") + sum("archived") + tr(" 张归档  ·  ") + sum("favorites") + tr(" 张收藏")}</Text>
      <Scroll style={{ flex: 1, backgroundColor: palette().raised, borderRadius: 7 }}>
        <View style={{ padding: 14, gap: 12 }}>
          {n.deleting().map(note => (
            <View style={{ gap: 3 }}>
              <Text style={{ color: palette().ink, fontSize: 14, fontWeight: "500" }}>{title(note)}</Text>
              <Text style={hint()}>{path(note)}</Text>
            </View>
          ))}
        </View>
      </Scroll>
      <Text style={{ ...hint(), padding:12,borderRadius:8,backgroundColor:palette().dangerBg,color: palette().danger }}>{tr("相关卡片、标记和阅读记录将一并删除，无法撤销。硬盘上的原文件和已有备份会保留。")}</Text>
      <View style={row}>
        <View style={{ flex: 1 }} />
        <Button id="note-cancel" label={tr("取消")} press={() => n.deleting.set([])} />
        <Button id="note-confirm" label={tr("确认删除")} danger press={n.remove} />
      </View>
    </View>
  );
}

type Props={notes:Notes;cards:ReturnType<typeof createReader>["cards"]};
function LibraryList(p:Props) {
  const n = p.notes;
  const progress=computed(()=>{
    const seen=new Map<string,number>();
    for(const c of p.cards())if(!c.rss && c.lastRead!==null)seen.set(c.name,(seen.get(c.name)??0)+1);
    return seen;
  });
  const percent=(item:Note)=>Math.min(100,Math.round(100*(progress().get(item.name)??0)/Math.max(1,item.active)));
  const filter = (key: "all" | "file" | "folder", label: string) => (
    <View testID={"note-filter-" + key} role="button" onPress={() => {n.scroll.reset();n.filter.set(key);}}
      style={{ paddingHorizontal: 10, height: handset()?44:34, justifyContent: "center", cursor: "pointer",
        backgroundColor: n.filter() === key ? palette().tint : palette().surface, borderRadius: 6 }}>
      <Text style={{ fontSize: 13, color: n.filter() === key ? palette().accent : palette().muted, fontWeight: "500" }}>{label}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <View style={row}>
        <View style={{flex:1,gap:3}}>
          <Text style={{fontSize:17,fontWeight:"600",color:palette().ink}}>{n.imports().length+tr(" 份笔记")}</Text>
          <Text style={hint()}>Markdown · TXT · PDF</Text>
        </View>
        <Button id="note-file" label={tr("导入文件")} primary press={n.pick} />
      </View>
      {n.imports().length ? (
        <View style={{ flex: 1, gap: 9 }}>
          <View style={{ ...row, height: handset()?44:39, paddingHorizontal: 11, backgroundColor:palette().raised, borderRadius: 8 }}>
            <Icon name="search" color={palette().muted} size={16} />
            <Input testID="note-query" placeholder={tr("搜索文件名或路径")} value={n.query()}
              onChange={e => {n.scroll.reset();n.query.set(e.value);}} style={{ flex: 1, height: 34, fontSize: 14, color: palette().ink }} />
          </View>
          <View style={{ ...row, gap: 4 }}>
            {filter("all", tr("全部"))}
            {filter("file", tr("单文件"))}
            {filter("folder", tr("文件夹"))}
            <Text style={{ ...hint(), flex: 1, textAlign: "right" }}>{n.filtered().length + tr(" 份笔记")}</Text>
          </View>
          {n.filtered().length ? (
            <List testID="note-list" contentOffset={n.scroll.start()} onScroll={n.scroll.scroll} each={n.filtered()} style={{ flex: 1 }} estimatedItemSize={handset()?142:85}>
              {(item, i) => (
                <View style={{ ...row, flexWrap:handset()?"wrap":"nowrap", minHeight:handset()?132:85,paddingVertical:handset()?7:0, gap: windowSize().width<840?3:10,backgroundColor:n.checked().has(item().id)?palette().tint:palette().surface, borderTopWidth: 1, borderColor: palette().line }}>
                  <SelectBox id={"note-select-" + i()} title={item().name} checked={n.checked().has(item().id)} press={() => n.select(item().id)} />
                  <View role="button" testID={"note-open-" + i()} accessibilityLabel={tr("阅读") + " " + title(item())} onPress={() => n.read(item())}
                    hoverStyle={{ backgroundColor: palette().hover }}
                    style={{ flex: 1, minWidth:handset()?"80%":0,gap: 2, cursor: "pointer" }}>
                    <View style={row}>
                      <Icon name={item().root ? "folder" : "file"} color={item().root?palette().warning:palette().blue} size={17} />
                      <Text style={{ flex: 1, color: palette().ink, fontSize: 15, fontWeight: "600", numberOfLines: 1 }}>{title(item())}</Text>

                    </View>
                    <Text style={{ ...hint(), numberOfLines: 1 }}>{path(item())}</Text>
                    <Text style={hint()}>{item().active + tr(" 张卡片  ·  ") + item().favorites + tr(" 张收藏")}</Text>
                  </View>
                  {windowSize().width>=950?<View tooltip={<Tip label={tr("阅读进度")}/>} style={{...row,width:134,paddingRight:12}}>
                    <View style={{flex:1,height:6,borderRadius:3,backgroundColor:palette().border}}>
                      <View style={{width:`${percent(item())}%`,height:6,borderRadius:3,backgroundColor:palette().fill}}/>
                    </View>
                    <Text style={{...hint(),width:40,textAlign:"right"}}>{percent(item())+"%"}</Text>
                  </View>:null}
                  {/\.(pdf|md|markdown)$/i.test(item().name) ? <Button id={"note-images-"+i()} label={tr("插图管理")} press={()=>n.manage(item())} /> : null}
                  {!item().root && /\.(pdf|md|markdown)$/i.test(item().name) ? <Button id={"note-reimport-"+i()} label={tr("更新")} press={()=>n.update(item().name)} /> : null}
                  {item().archived ? <Button id={"note-archive-" + i()} label={tr("归档 ") + item().archived} press={() => n.archive(item().name)} /> : null}
                  <View role="button" testID={"note-delete-" + i()} accessibilityLabel={tr("删除 ") + item().name}
                    tooltip={<Tip label={tr("删除 ")+title(item())}/>}
                    onPress={() => n.deleting.set([item()])} hoverStyle={{ backgroundColor: palette().dangerBg }}
                    style={{ height: handset()?40:34, width: handset()?40:34, borderRadius: 6, alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                    <Icon name="trash" size={17} color={palette().danger} />
                  </View>
                </View>
              )}
            </List>
          ) : <View style={{ flex: 1, justifyContent: "center" }}><Text style={{ ...hint(), textAlign: "center" }}>{tr("没有匹配的笔记")}</Text></View>}
          {n.scope.outside()?<Button id="note-keep" label={tr("移除筛选外 {0} 项",n.scope.outside())} press={()=>n.checked.set(new Set(n.scope.within()))}/>:null}
          <View style={{ ...row, flexWrap:"wrap", paddingTop: 10, borderTopWidth: 1, borderColor: palette().line }}>
            <Button id="note-all" label={n.allChecked() ? tr("取消全选") : tr("全选结果")} disabled={!n.filtered().length} press={n.toggleAll} />
            <Text style={{ ...hint(), flex: 1,minWidth:handset()?70:0 }}>{n.checked().size ? tr("已选 ") + n.checked().size + tr(" 份") : tr("仅管理导入的笔记")}</Text>
            {n.checked().size ? <Button id="note-clear" label={tr("清空选择")} press={() => n.checked.set(new Set())} /> : null}
            <Button id="note-remove" label={tr("删除所选")} disabled={!n.checked().size||!!n.scope.outside()} danger press={n.confirm} />
          </View>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 12 }}>
          <Icon name="library" color={palette().blue} size={40} />
          <Text style={{ color: palette().ink, fontWeight: "600", fontSize: 16 }}>{tr("还没有导入笔记")}</Text>
          <Text style={hint()}>{tr("可导入 Markdown、TXT 和文本型 PDF。文件夹批量导入支持 Markdown 和 TXT。")}</Text>
        </View>
      )}
    </View>
  );
}

function NoteImages(p:{notes:Notes}) {
  const n=p.notes, images=n.images, info=images.info;
  const busy=()=>images.busy()||n.picking();
  const mode=()=>info().pdf && info().original ? tr("当前使用知识库 PDF 副本")
    : info().partial || (info().saved && info().saved!==info().count) ? tr("当前部分使用副本")
    : info().saved ? info().pdf ? tr("当前使用旧版插图副本") : tr("当前使用插图副本") : tr("当前使用原件");
  return <View style={{gap:16}}>
    <View style={row}>
      <Button id="images-back" label={tr("返回笔记")} press={n.back}/>
      <Text style={{flex:1,color:palette().ink,fontWeight:"600"}}>{n.managed()?.name}</Text>
    </View>
    <Text style={hint()}>{info().count?tr("已保存 {0} / {1} 张",info().saved??0,info().count):tr("当前没有可用插图")}</Text>
    {info().pdf || info().count ? <View testID="images-mode" style={{...row,alignSelf:"flex-start",backgroundColor:palette().tint,borderRadius:6,padding:10,gap:7}}>
      <Icon name="check" size={18} color={palette().accent}/>
      <Text style={{color:palette().accent,fontWeight:"600"}}>{mode()}</Text>
    </View> : null}
    {info().count || info().pdf ? <View style={{gap:12}}>
      {info().hosts?.length ? <View style={row}>
        <Button id="images-network" label={images.network()?tr("允许联网下载"):tr("仅本地和缓存")}
          primary={images.network()} disabled={busy()} press={()=>images.change(true,!images.network())}/>
        <Text style={{...hint(),flex:1}}>{info().hosts?.join(", ")}</Text></View>:null}
      <View style={{...row,flexWrap:"wrap"}}>
        {!info().original ? <Button id="images-copy" primary disabled={busy()} label={busy()?tr("加载中…"):info().pdf?tr("保存 PDF 副本"):tr("保存插图副本")} press={()=>void n.switchImages(true)}/>:null}
        {info().pdf && images.error() ? <Button id="images-choose" disabled={busy()} label={tr("重新选择原件")} press={()=>void n.switchImages(true,true)}/>:null}
        {info().saved || info().save || info().original || info().partial ? <Button id="images-link" disabled={busy()} danger={n.linking()}
          label={n.linking()?tr("确认改用原件"):tr("仅使用原件")} press={()=>void n.switchImages(false)}/>:null}
      </View>
      <Text style={hint()}>{n.linking()?tr("改用原件会移除本笔记的离线副本关联。"): info().pdf?info().original?tr("插图和原页均从副本读取。更新笔记时可替换副本。"):tr("优先使用已关联或最近打开的同版本 PDF。原件已修改时请更新笔记。"):tr("保存时选择笔记所在目录。网络来源需单独授权。")}</Text>
      {images.error()?<Text style={{...hint(),color:palette().warning}}>{images.incomplete()?tr("插图来源不完整，未更改原设置"):images.error()}</Text>:null}
      <ImageProgress images={images}/>
    </View>:null}
  </View>;
}

export function NotesPanel(p:Props) {
  return <View style={{ flex: 1 }}>
    {p.notes.managed()?<NoteImages notes={p.notes}/>:p.notes.deleting().length ? <ConfirmRemoval notes={p.notes} /> : <LibraryList notes={p.notes} cards={p.cards}/>}
  </View>;
}
