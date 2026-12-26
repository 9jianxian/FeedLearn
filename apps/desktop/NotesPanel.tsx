import { tr,local as t } from "./features/i18n";
import { ImageProgress } from "./features/import/ImageProgress";
import { computed,safeArea,windowSize,List, Scroll, Text, View } from "nsh";
import { Dialog,Input,Sheet } from "nsh/base";
import { Icon } from "./Art";
import { Button, handset, SelectBox, Tip, hint, row, palette } from "./Ui";
import type { createReader } from "./reader";

type Notes = ReturnType<typeof createReader>["notes"];
type Note = ReturnType<Notes["imports"]>[number];
const title = (n: Note) => n.relative?.split("/").pop() || n.name;
const path = (n: Note,phone=false) => n.root ? (phone?"":n.root.split(/[\\/]/).pop() + " / ") + n.relative : tr("单文件导入");

function state(n:Notes,item:Note){
  if(item.name.startsWith("Clips/"))return t("保存在知识库中，无需关联原件","Saved locally. No file required.");
  const v=n.report(item);
  if(!v)return n.checking()?t("正在检查…","Checking…"):t("未检查","Unchecked");
  return {ok:t("原件可用","Available"),denied:n.phone?t("无法读取，请检查文件授权或存储服务","Check the file grant or storage provider"):t("无法读取，请检查访问权限或连接","Check access or connection"),
    changed:t("内容有差异，请预览更新","Content differs"),unlinked:t("本机未关联","Not linked on this device"),
    missing:t("原件已移走或删除","Original missing")}[v.state];
}

function SourceDetail(p:{notes:Notes;item:Note}){
  const n=p.notes,item=p.item,info=()=>n.report(item),close=()=>n.detail.set(null);
  const clip=item.name.startsWith("Clips/"),pdf=/\.pdf$/i.test(item.name),status=()=>info()?.state;
  const relink=()=>status()==="missing"||status()==="unlinked";
  const index=n.filtered().findIndex(v=>v.id===item.id);
  const body=()=> <View style={{width:"100%",maxWidth:540,maxHeight:Math.max(180,windowSize().height-safeArea().top-safeArea().bottom-50),gap:12,padding:18,borderRadius:14,backgroundColor:palette().surface}}>
      <View style={row}>
        <Text style={{flex:1,color:palette().ink,fontSize:17,fontWeight:"600",numberOfLines:2}}>{title(item)}</Text>
        <Button id="source-close" label={t("关闭","Close")} press={close}/>
      </View>
      <Scroll style={{flexShrink:1}}>
        <View style={{gap:10}}>
          <Text style={hint()}>{(clip?t("随手收集","Clips"):item.root?t("文件夹","Folder"):tr("单文件导入"))+"  ·  "+item.name.split(".").pop()?.toUpperCase()+"  ·  "+item.active+tr(" 张卡片")+"  ·  "+t("修订 ","Revision ")+item.revision}</Text>
          {info()?.location||item.root?<Text style={{fontSize:14,lineHeight:22,userSelect:"text",color:palette().body}}>{info()?.location||(item.root&&!n.phone?item.root+" / "+item.relative:path(item,n.phone))}</Text>:null}
          <Text testID="source-state" style={{fontSize:15,color:status()==="ok"?palette().accent:palette().ink}}>{state(n,item)}</Text>
          {info()&&(pdf||/\.md$|\.markdown$/i.test(item.name))?<Text style={hint()}>{pdf?(info()?.copy?t("已保存 PDF 副本","PDF copy saved"):t("未保存 PDF 副本","No PDF copy")):(info()?.copy?t("已启用插图副本","Image copies enabled"):t("使用关联插图","Linked images"))}</Text>:null}
          {!clip&&relink()?<Text style={hint()}>{t("已导入的文字仍可阅读，重新关联前请核对文件。","Imported text remains available. Check the file before relinking.")}</Text>:null}
        </View>
      <View style={{...row,flexWrap:"wrap",gap:8,paddingTop:14}}>
        {!clip?<Button id="source-recheck" label={t("重新检查","Recheck")} press={()=>n.audit(item.id)} disabled={n.checking()}/>:null}
        {clip?null:item.root?<View style={{...row,flexWrap:"wrap"}}>
          <Button id="source-scan" label={t("检查更新","Preview changes")} press={()=>n.folder(item.root!,false)}/>
          <Button id="source-move" label={t("迁移文件夹","Relocate folder")} press={()=>n.folder(item.root!,true)}/>
        </View>:<View style={{...row,flexWrap:"wrap"}}>
          {!pdf&&!n.phone||n.phone&&!!info()&&!relink()&&status()!=="denied"?<Button id="source-launch" label={relink()?t("重新关联","Relink"):t("打开原件","Open original")} press={()=>n.launch(item.name,relink())}/>:null}
          <Button id={"note-reimport-"+index} label={status()==="denied"?n.phone?t("重新授权","Allow access"):t("重新选择文件","Choose file"):relink()&&(pdf||n.phone)?status()==="missing"?t("查找原件","Find file"):t("关联本机原件","Link file"):t("预览更新","Preview update")} press={()=>{close();n.update(item.name);}}/>
        </View>}
        {/\.(pdf|md|markdown)$/i.test(item.name)?<Button id={"note-images-"+index} label={tr("插图管理")} press={()=>{close();n.manage(item);}}/>:null}
        {item.archived?<Button id={"note-archive-"+index} label={tr("归档 ")+item.archived} press={()=>{close();n.archive(item.name);}}/>:null}
      </View>
      </Scroll>
      <View style={{...row,justifyContent:"space-between",paddingTop:10,borderTopWidth:1,borderColor:palette().line}}>
        <Button id={"note-delete-"+index} danger label={t("删除笔记","Delete note")} press={()=>{close();n.deleting.set([item]);}}/>
        <Button id="source-read" primary label={tr("阅读")} press={()=>{close();n.read(item);}}/>
      </View>
    </View>;
  if(n.phone)return <View style={{position:"absolute",width:0,height:0}}>
    <Sheet open closeOnSwipe accessibilityLabel={title(item)} onOpenChange={e=>{if(!e.open)close();}} backdropStyle={{backgroundColor:palette().dim}}
      popupStyle={{backgroundColor:palette().surface,borderTopLeftRadius:18,borderTopRightRadius:18,alignItems:"center",paddingBottom:safeArea().bottom+8}}>
      {body()}
    </Sheet>
  </View>;
  return <Dialog open onOpenChange={e=>{if(!e.open)close();}}
    style={{alignItems:"center",justifyContent:"center",padding:14}} backdropStyle={{backgroundColor:palette().dim}}>{body()}</Dialog>;
}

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
          {!handset()?<Text style={hint()}>Markdown · TXT · PDF</Text>:null}
        </View>
        {n.imports().length?<Button id="note-audit" label={n.checking()?t("停止检查","Stop"):t("检查原件","Check files")} press={()=>n.checking()?n.cancel():n.audit()}/>:null}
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
            <Text style={{ ...hint(), flex: 1, textAlign: "right" }}>{n.filtered().length===n.imports().length?"":n.filtered().length + tr(" 份笔记")}</Text>
          </View>
          {n.problemCount()?<View style={row}>
            <Text style={{...hint(),flex:1}}>{t(n.problemCount()+" 份原件需要确认",n.problemCount()+" need attention")}</Text>
            <Button id="source-issues" label={n.issues()?t("显示全部","Show all"):t("只看异常","Issues only")} press={()=>{n.scroll.reset();n.issues.set(!n.issues());}}/>
          </View>:null}
          {n.filtered().length ? (
            <List testID="note-list" contentOffset={n.scroll.start()} onScroll={n.scroll.scroll} each={n.filtered()} style={{ flex: 1 }} estimatedItemSize={85}>
              {(item, i) => (
                <View onContextMenu={n.phone?undefined:()=>n.inspect(item())} style={{ ...row, minHeight:85,paddingVertical:handset()?7:0, gap: windowSize().width<840?3:10,backgroundColor:n.checked().has(item().id)?palette().tint:palette().surface, borderTopWidth: 1, borderColor: palette().line }}>
                  <SelectBox id={"note-select-" + i()} title={item().name} checked={n.checked().has(item().id)} press={() => n.select(item().id)} />
                  <View role="button" testID={"note-open-" + i()} accessibilityLabel={tr("阅读") + " " + title(item())} onPress={() => n.read(item())}
                    hoverStyle={{ backgroundColor: palette().hover }}
                    style={{ flex: 1, minWidth:0,gap: 2, cursor: "pointer" }}>
                    <View style={row}>
                      <Icon name={item().root ? "folder" : "file"} color={item().root?palette().warning:palette().blue} size={17} />
                      <Text style={{ flex: 1, color: palette().ink, fontSize: 15, fontWeight: "600", numberOfLines: 1 }}>{title(item())}</Text>

                    </View>
                    {n.report(item())&&n.report(item())?.state!=="ok"?<Text style={{...hint(),color:palette().warning,numberOfLines:1}}>{state(n,item())}</Text>:
                      item().root?<Text style={{ ...hint(), numberOfLines:1 }}>{path(item(),n.phone)}</Text>:null}
                    <Text style={hint()}>{item().active + tr(" 张卡片  ·  ") + item().favorites + tr(" 张收藏")}</Text>
                  </View>
                  {windowSize().width>=950?<View tooltip={<Tip label={tr("阅读进度")}/>} style={{...row,width:134,paddingRight:12}}>
                    <View style={{flex:1,height:6,borderRadius:3,backgroundColor:palette().border}}>
                      <View style={{width:`${percent(item())}%`,height:6,borderRadius:3,backgroundColor:palette().fill}}/>
                    </View>
                    <Text style={{...hint(),width:40,textAlign:"right"}}>{percent(item())+"%"}</Text>
                  </View>:null}
                  <View role="button" testID={"note-source-"+i()} accessibilityLabel={t("笔记操作","Note actions")+" "+title(item())}
                    tooltip={<Tip label={t("来源与操作","Source and actions")}/>} onPress={()=>n.inspect(item())} hoverStyle={{backgroundColor:palette().hover}}
                    style={{width:44,height:44,borderRadius:8,alignItems:"center",justifyContent:"center",cursor:"pointer"}}>
                    <Text style={{fontSize:22,color:palette().body}}>⋯</Text>
                  </View>
                </View>
              )}
            </List>
          ) : <View style={{ flex: 1, justifyContent: "center" }}><Text style={{ ...hint(), textAlign: "center" }}>{tr("没有匹配的笔记")}</Text></View>}
          {n.lost().length&&!n.scope.outside()?<Button id="repair-checked" label={t("逐份关联已选原件","Relink missing files")+" · "+n.lost().length} press={()=>n.repairList.set(n.lost())} disabled={n.checking()}/>:null}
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

function RepairQueue(p:{notes:Notes}){
  const n=p.notes;
  return <View style={{flex:1,justifyContent:"center",gap:16,padding:16}}>
    <Text style={hint()}>{t("待关联 ","Remaining ")+n.repairList().length}</Text>
    <Text style={{fontSize:19,fontWeight:"600",color:palette().ink,numberOfLines:3}}>{n.repairList()[0]?.name??""}</Text>
    <Text style={{...hint(),lineHeight:22}}>{t("请选择同名原件。只有章节内容一致时才保存本机关联，跳过的笔记保持原样。","Pick the original of the same name. Only matching sections are linked.")}</Text>
    {n.repairError()?<Text style={{...hint(),color:palette().warning}}>{n.repairError()}</Text>:null}
    <View style={{...row,flexWrap:"wrap",gap:8}}>
      <Button id="repair-stop" label={tr("关闭")} disabled={n.repairBusy()} press={n.finishRepair}/>
      <Button id="repair-skip" label={t("跳过","Skip")} disabled={n.repairBusy()} press={()=>void n.repairNext(true)}/>
      <Button id="repair-next" label={n.repairBusy()?t("核对中…","Checking…"):t("选择原件","Choose file")} disabled={n.repairBusy()} primary press={()=>void n.repairNext()}/>
    </View>
  </View>;
}
export function NotesPanel(p:Props) {
  return <View style={{ flex: 1 }}>
    {p.notes.detail()?<SourceDetail notes={p.notes} item={p.notes.detail()!}/>:null}
    {p.notes.repairList().length?<RepairQueue notes={p.notes}/>:p.notes.managed()?<NoteImages notes={p.notes}/>:p.notes.deleting().length ? <ConfirmRemoval notes={p.notes} /> : <LibraryList notes={p.notes} cards={p.cards}/>}
  </View>;
}
