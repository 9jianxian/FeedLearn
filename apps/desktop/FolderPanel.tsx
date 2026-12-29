import { tr, nativeMessage, local as t } from "./features/i18n";
import {Icon} from "./Art";
import { ImageReview } from "./features/import/ImageProgress";
import { computed,signal,List, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { createReader } from "./reader";

import { clickable, Button, HeadingLevel, hint, row, palette } from "./Ui";

type Folder = ReturnType<typeof createReader>["folder"];
const button = () => ({ borderRadius: 7, paddingHorizontal: 13, height: 36, ...clickable,
  alignItems: "center", justifyContent: "center", backgroundColor: palette().control } as const);
const labels = () => ({
  added: tr("新增"), changed: tr("更新"), moved: tr("移动"), skipped: tr("跳过"), missing: tr("缺失"), unchanged: tr("未变"),
});
export function FolderPanel(p: { folder: Folder; phone?:boolean }) {
  const f = p.folder;
  const repair=()=>!!f.scan()?.repairing;
  type Filter="changes"|"added"|"changed"|"review"|"all";
  const filter=signal<Filter>("changes");
  const items=computed(()=>(f.scan()?.items??[]).map((value,index)=>{
    const counts=f.reviewed().get(index)?.counts??value.counts;
    const category=value.legacy||counts.conflicts||value.change==="skipped"||value.change==="missing"?"review":
      value.change==="moved"?"changed":value.change;
    return {index,value,category};
  }));
  const changes=computed(()=>items().filter(v=>v.category!=="unchanged"||f.selected().has(v.index)));
  const current=()=>repair()?"all":filter();
  function warning(item?:{empty?:number[];failed?:number[]}){
    const list=(pages:number[])=>pages.slice(0,12).join(", ")+(pages.length>12?" … ("+pages.length+")":"");
    return [item?.empty?.length?t("未提取到文字的页码 ","No text on pages ")+list(item.empty):"",
      item?.failed?.length?t("解析失败的页码 ","Failed pages ")+list(item.failed):""].filter(Boolean).join(" · ");
  }
  const kind=signal(""),format=(path:string)=>/\.pdf$/i.test(path)?"PDF":/\.txt$/i.test(path)?"TXT":/\.md$|\.markdown$/i.test(path)?"Markdown":"";
  const kinds=computed(()=>["Markdown","TXT","PDF"].filter(k=>items().some(v=>format(v.value.relative)===k)));
  const rows=computed(()=>(current()==="all"?items():current()==="changes"?changes():changes().filter(v=>v.category===current()))
    .filter(v=>!kind()||format(v.value.relative)===kind()));
  const pages=signal(""),limit=signal("1100"),split=signal(true);
  const pdf=()=>f.scan()?.items[f.pdfFile()??-1];
  const pendingRules=()=>{
    const rules=pdf()?.rules;
    return !!rules&&(rules.pages!==pages().trim()||rules.length!==+limit()||rules.sentences!==split());
  };
  function edit(i:number){
    const rules=f.scan()?.items[i].rules;
    if(!rules)return;
    pages.set(rules.pages);limit.set(String(rules.length));split.set(rules.sentences);
    f.ruleError.set("");f.pdfFile.set(i);
  }
  const field=()=>({height:40,paddingHorizontal:12,borderRadius:8,backgroundColor:palette().raised,color:palette().ink,fontSize:14,borderWidth:1,borderColor:palette().border});
  const hidden=computed(()=>f.selected().size-rows().filter(v=>f.selected().has(v.index)).length);
  const latest=()=>!repair()&&items().length>0&&!changes().length&&current()!=="all";
  const options=()=>[["added",tr("新增")],["changed",tr("更新")],["review",t("需确认","Review")]] as const;
  const pick=(key:Filter)=>{f.previewScroll.reset();filter.set(key);};
  const available=computed(()=>new Set(f.available()));
  const selectedHere=computed(()=>rows().filter(v=>available().has(v.index)&&!v.value.legacy).map(v=>v.index));
  const all=()=>selectedHere().every(i=>f.selected().has(i));
  function toggle(){
    const next=new Set(f.selected()),clear=all();
    for(const i of selectedHere())if(clear)next.delete(i);else next.add(i);
    f.selected.set(next);
  }
  function countsText(n:{added:number;modified:number;toArchive:number;restored:number}){
    return [n.added?tr("新增 ")+n.added:"",n.modified?t("修改 ","Edited ")+n.modified:"",n.toArchive?tr("归档 ")+n.toArchive:"",n.restored?t("恢复 ","Restored ")+n.restored:""].filter(Boolean).join(" · ")||tr("更新");
  }
  const name=(path:string)=>p.phone?path.split("/").pop():path;
  return (
    <View style={{ flex: 1, gap: 12 }}>
      {f.imports.busy() || f.imports.incomplete() || f.imports.error() ?
        <ImageReview images={f.imports} cancel={f.reset} save={f.apply} folder/> :
      pdf()&&!f.scanning()?<View style={{flex:1,gap:12}}>
        <Text style={{fontSize:16,fontWeight:"600",color:palette().ink}}>{pdf()!.relative}</Text>
        <Scroll style={{flex:1}}>
          <View style={{gap:12}}>
            {warning(pdf()??undefined)?<Text style={{...hint(),color:palette().danger}}>{warning(pdf()??undefined)}</Text>:null}
            <Text style={hint()}>{t("导入范围","Page range")+(pdf()?.pages?" · "+pdf()!.pages+tr(" 页"):"")}</Text>
            <Input testID="folder-pdf-pages" value={pages()} onChange={e=>pages.set(e.value)} placeholder={tr("留空导入全部，例 1-5,8,12-20")} style={field()}/>
            <View style={row}>
              <Button id="folder-pdf-natural" selected={split()} label={t("目录优先","By outline")} press={()=>split.set(true)}/>
              <Button id="folder-pdf-fixed" selected={!split()} label={tr("固定字数")} press={()=>split.set(false)}/>
              <Input testID="folder-pdf-length" value={limit()} onChange={e=>limit.set(e.value)} style={{...field(),width:76}}/>
            </View>
            <Text style={hint()}>{t("每卡 300–4000 字。目录优先时，仅未匹配的内容使用字数上限。","300–4,000 characters. With outlines, the limit only applies to unmatched text.")}</Text>
            {f.ruleError()?<Text style={{color:palette().danger}}>{f.ruleError()}</Text>:null}
            {pendingRules()?<Text testID="folder-pdf-pending" style={{...hint(),color:palette().accent}}>{t("设置已更改，重新预览后生效","Preview again to apply changes")}</Text>:
            pdf()!.samples?.length?<View style={{gap:8,paddingTop:12,borderTopWidth:1,borderColor:palette().line}}>
              <Text testID="folder-pdf-result" style={{...hint(),color:palette().accent}}>{t("当前预览","Current preview")+" · "+countsText(pdf()!.counts)}</Text>
              {pdf()!.samples!.map(v=><Text style={{fontSize:15,color:palette().ink}}>{v}</Text>)}
            </View>:null}
            <Text style={hint()}>{t("默认关联目录中的原件。需要离线副本时，可在本地来源中保存。","Linked to the folder. Save an offline copy in Local sources.")}</Text>
          </View>
        </Scroll>
        <View style={{...row,justifyContent:"flex-end"}}>
          <Button id="folder-pdf-back" primary={!pendingRules()} label={pendingRules()?tr("取消"):t("完成","Done")} press={()=>f.pdfFile.set(null)}/>
          {pendingRules()||!pdf()!.samples?.length?<Button id="folder-pdf-apply" label={tr("重新预览")} primary disabled={!Number.isInteger(+limit())||+limit()<300||+limit()>4000}
            press={()=>f.changeFolderPdf({pages:pages().trim(),length:+limit(),sentences:split()})}/>:null}
        </View>
      </View>:f.scanning() ? (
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
          <Scroll style={{flex:1}}>
          <View style={{gap:18,maxWidth:540,width:"100%",alignSelf:"center",paddingTop:16}}>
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
          </Scroll>
        </View>
      ) : (
        <View style={{ flex: 1, gap: 9 }}>
          <View style={row}>
            <Text style={{ ...hint(), flex: 1, numberOfLines: 2 }}>{repair()?name(f.scan()!.repairing!)+"  →  "+name(f.scan()!.root):name(f.scan()?.root??"")}</Text>
            {!repair()&&items().length!==changes().length?<BarAction id="folder-changes" icon="filter" selected={current()==="all"}
              label={current()==="all"?t("只看变更","Changes only"):t("全部文件","All files")} press={()=>pick(current()==="all"?"changes":"all")}/>:null}
          </View>
          {latest()?<View style={{flex:1,alignItems:"center",justifyContent:"center",gap:12}}>
            <Icon name="tick" color={palette().accent} size={26}/><Text style={{fontSize:16,color:palette().ink}}>{t("已是最新","Up to date")}</Text>
            <Button id="folder-back" quiet label={t("返回本地来源","Back to sources")} press={f.back}/>
          </View>:<View style={{flex:1,gap:9}}>
          {repair()?<Text style={hint()}>{t("匹配 "+f.available().length+" / "+items().length+" 份。仅更新所选位置，保留卡片和学习记录。","Matched "+f.available().length+" / "+items().length+". Only selected file locations change.")}</Text>:
            <View style={{...row,gap:p.phone?10:20}}>
              {options().map(([key,label])=><BarTab id={"scan-"+key} touch={p.phone} selected={current()===key}
                label={label+" "+changes().filter(v=>v.category===key).length} press={()=>pick(current()===key?"changes":key)}/>)}
            </View>}
          {!repair()&&kinds().length>1?<View style={{...row,gap:12}}>
            {["",...kinds()].map(k=><BarTab id={"format-"+(k||"all")} selected={kind()===k} label={(k||tr("全部"))+" "+items().filter(v=>!k||format(v.value.relative)===k).length}
               touch={p.phone} press={()=>{kind.set(k);pick("all");}}/>)}
          </View>:null}
          {changes().some(v=>v.category==="review")&&!repair()?<Text style={hint()}>{tr("缺失或读取失败的文件保留原卡。需要确认的章节请先查看差异。")}</Text>:null}
          <View style={{...row,flexWrap:"wrap",gap:6}}>
            {selectedHere().length?<BarAction id="folder-all" icon="check" label={all()?tr("取消全选"):tr("全选结果")} press={toggle}/>:null}
            {current()==="all"&&items().some(v=>v.value.images)?<Button quiet id="folder-copy" label={tr("切换全部图片副本")} press={()=>f.folderCopy()}/>:null}
            {hidden()>0?<Button quiet id="scan-reset" label={t("另选 "+hidden()+" 份，查看全部","View "+hidden()+" hidden selections")} press={()=>{kind.set("");pick("all");}}/>:null}
          </View>
          {!rows().length&&items().length?<Text style={hint()}>{t("该分类没有变更","No changes in this category")}</Text>:null}
          {!f.scan()?.items.length ? <Text style={hint()}>{tr("文件夹为空")}</Text> : (
            <List contentOffset={f.previewScroll.start()} onScroll={f.previewScroll.scroll} each={rows()} estimatedItemSize={p.phone?120:68} style={{ flex: 1 }}>
              {(record) => {
                const i=()=>record().index,entry=()=>record().value;
                const counts = () => f.reviewed().get(i())?.counts ?? entry().counts;
                const locked = () => !available().has(i()) || !!counts().conflicts;
                return (
                  <View style={{ ...row, minHeight:68, flexWrap:p.phone?"wrap":"nowrap",paddingBottom:p.phone?6:0, borderBottomWidth: 1, borderColor: palette().line }}>
                    <View testID={"folder-file-" + i()} role="button"
                      onPress={() => { if (counts().conflicts && entry().change === "changed") f.review(i()); else if (!locked()&&!entry().legacy) f.toggle(i()); }}
                      style={{ ...row, flex: 1,minWidth:p.phone?"95%":0, height: 64, userSelect:"none",cursor: locked() && !counts().conflicts ? "default" : "pointer" }}>
                      <View style={{ width: 18, height: 18, borderRadius: 5, alignItems: "center", justifyContent: "center",
                        borderWidth: 1, borderColor: f.selected().has(i()) ? palette().accent : palette().border,
                        backgroundColor: locked() ? palette().border : f.selected().has(i()) ? palette().fill : palette().surface }}>
                        <Text style={{ fontSize: 13, color: "#fff" }}>{f.selected().has(i()) ? "✓" : ""}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ fontSize: 14, color: palette().ink, numberOfLines: 1 }}>{entry().relative}</Text>
                        <Text style={{ fontSize: 12, numberOfLines: 1, color: counts().conflicts ? palette().danger : palette().muted }}>
                          {counts().conflicts ? tr("待确认 ") + counts().conflicts : f.links().has(i()) ? tr("关联原笔记，保留学习状态")
                            : entry().legacy?t("与已导入的单文件内容相同","Identical to an imported note"): entry().reason==="插图更新" ? tr("插图更新") : entry().change === "changed" ? countsText(counts())
                            : nativeMessage(entry().reason ?? "") || counts().added + tr(" 张卡片")}
                        </Text>
                        {warning(entry())?<Text style={{fontSize:12,color:palette().danger}}>{warning(entry())}</Text>:null}
                      </View>
                    </View>
                    <Text style={{ fontSize: 12, color: locked() ? palette().muted : palette().accent }}>{f.links().has(i()) ? tr("关联") : labels()[entry().change]}</Text>
                    {!repair()&&entry().rules&&["added","changed","unchanged"].includes(entry().change)?
                      <Button id={"folder-pdf-"+i()} quiet label={entry().rules!.pages||t("选页与切分","Pages & split")} press={()=>edit(i())}/>:null}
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
            <Button id="folder-apply" primary disabled={!f.selected().size||hidden()>0} press={f.apply} label={repair()?t("确认修复","Confirm move"):t("应用更新","Apply updates")} />
          </View>
          </View>}
        </View>
      )}
    </View>
  );
}
import {BarAction,BarTab} from "./features/BarControls";
