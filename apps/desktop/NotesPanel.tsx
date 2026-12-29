import { tr,local as t } from "./features/i18n";
import { ImageProgress } from "./features/import/ImageProgress";
import { List, Scroll, Text, View } from "nsh";
import {Sources} from "./features/notes/Sources";
import {Icon} from "./Art";
import { Button, hint, row, palette } from "./Ui";
import type { createReader } from "./reader";

type Notes = ReturnType<typeof createReader>["notes"];
type Note = ReturnType<Notes["imports"]>[number];
const title = (n: Note) => n.relative?.split("/").pop() || n.name;
const path = (n: Note,phone=false) => n.root ? (phone?"":n.root.split(/[\\/]/).pop() + " / ") + n.relative : tr("单文件导入");

function ConfirmRemoval(p: { notes: Notes }) {
  const n = p.notes;
  const sum = (key: "active" | "archived" | "favorites") => n.deleting().reduce((v, item) => v + item[key], 0);
  return (
    <View style={{ flex: 1, gap: 14 }}>
      <Text style={{ color: palette().ink, fontSize: 15, fontWeight: "600" }}>
        {n.removing()?t("从知识库移除「"+n.removing()!.label+"」？","Remove “"+n.removing()!.label+"” from library?"):tr("从知识库删除 ") + n.deleting().length + tr(" 份笔记？")}
      </Text>
      <Text style={hint()}>{sum("active") + tr(" 张卡片  ·  ") + sum("archived") + tr(" 张归档  ·  ") + sum("favorites") + tr(" 张收藏")}</Text>
      {n.removing()?<Text style={hint()}>{n.deleting().length+tr(" 份笔记")+t("，包含子文件夹"," including subfolders")}</Text>:null}
      {n.removing()?.prefix?<Text style={hint()}>{t("再次检查上级文件夹时，仍可发现这些原件。","Scanning the parent folder again can rediscover these files.")}</Text>:null}
      <List each={n.deleting()} keyExtractor={item=>String(item.id)} estimatedItemSize={64}
        style={{flex:1,backgroundColor:palette().raised,borderRadius:7}}>
        {note=><View style={{paddingHorizontal:14,paddingVertical:10,gap:3}}>
          <Text style={{color:palette().ink,fontSize:14,fontWeight:"500",numberOfLines:1}}>{title(note())}</Text>
          <Text style={{...hint(),numberOfLines:2}}>{path(note(),n.phone)}</Text>
        </View>}
      </List>
      <Text style={{ ...hint(), padding:12,borderRadius:8,backgroundColor:palette().dangerBg,color: palette().danger }}>{tr("相关卡片、标记和阅读记录将一并删除，无法撤销。硬盘上的原文件和已有备份会保留。")}</Text>
      <View style={row}>
        <View style={{ flex: 1 }} />
        <Button id="note-cancel" label={tr("取消")} press={n.cancelRemoval} />
        <Button id="note-confirm" label={n.removing()?t("确认移除","Remove folder"):tr("确认删除")} danger press={n.remove} />
      </View>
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
export function NotesPanel(p:{r:ReturnType<typeof createReader>}) {
  const n=p.r.notes;
  return <View style={{flex:1}}>
    {n.repairList().length?<RepairQueue notes={n}/>:n.managed()?<Scroll style={{flex:1}}><NoteImages notes={n}/></Scroll>:n.deleting().length?<ConfirmRemoval notes={n}/>:<Sources r={p.r}/>}
  </View>;
}
