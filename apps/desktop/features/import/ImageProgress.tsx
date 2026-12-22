import { List, Text, View } from "nsh";
import { Button, Tip, hint, palette, row } from "../../Ui";
import { tr } from "../i18n";
import type { imageImport } from "./images";

type Images=ReturnType<typeof imageImport>;

function reason(code:string) {
  switch (code) {
    case "local": return tr("文件缺失、不可读或路径受限");
    case "offline": return tr("无缓存，未授权联网");
    case "download": return tr("下载失败");
    case "render": return tr("PDF 裁图失败");
    case "write": return tr("写入失败");
    case "limit": return tr("超过单批 1 GiB 上限");
    default: return tr("图片格式不支持、尺寸过大或已损坏");
  }
}

export function ImageProgress(p:{images:Images}) {
  const m=p.images;
  const percent=()=>Math.floor(100*(m.progress()?.done??0)/Math.max(1,m.progress()?.total??1));
  return <View style={{gap:10}}>
    {m.busy()?<View testID="image-progress" style={{gap:8}}>
      <View style={row}>
        <Text style={{...hint(),flex:1}}>{m.info().pdf?tr("正在保存 PDF 副本…"):tr("正在保存插图…")} {m.progress()?.total?
          m.progress()!.done+" / "+m.progress()!.total+"  ·  "+percent()+"%":""}</Text>
        <Text style={hint()}>{((m.progress()?.bytes??0)/1048576).toFixed(1)} MiB</Text>
        {m.progress()?.failed?<Text style={{...hint(),color:palette().warning}}>{tr("失败 {0}",m.progress()!.failed)}</Text>:null}
      </View>
      <View style={{height:7,backgroundColor:palette().control,borderRadius:4,overflow:"hidden"}}>
        <View style={{height:7,width:(percent()+"%") as `${number}%`,backgroundColor:palette().fill}}/>
      </View>
    </View>:null}
    {m.failures().length?<List testID="image-failures" each={m.failures()} estimatedItemSize={64}
      style={{height:Math.min(192,64*m.failures().length)}}>
      {(f)=> <View tooltip={<Tip label={f().location}/>} style={{height:64,justifyContent:"center",borderBottomWidth:1,borderColor:palette().line}}>
        <Text style={{...hint(),color:palette().ink,numberOfLines:2,userSelect:"text"}}>{f().number+". "+f().location}</Text>
        <Text style={{...hint(),color:palette().warning}}>{reason(f().reason)}</Text>
      </View>}
    </List>:null}
  </View>;
}

export function ImageReview(p:{images:Images;cancel:()=>void;save:()=>void;folder?:boolean}) {
  const m=p.images;
  return <View style={{flex:1,gap:14}}>
    {m.error()?<Text style={{...hint(),color:palette().warning}}>{m.error()}</Text>:null}
    <ImageProgress images={m}/>
    <View style={{flex:1}}/>
    <View style={{...row,justifyContent:"flex-end"}}>
      <Button id="review-cancel" label={tr("取消")} press={p.cancel}/>
      {m.incomplete()?<Button id="images-options" label={tr("返回")} press={()=>m.change(true,m.network())}/>:null}
      {!m.busy()?<Button id="retry-images" label={tr("重试图片")} press={()=>{m.change(true,m.network());p.save();}}/>:null}
      {m.incomplete()?<Button id={p.folder?"folder-apply":"save"} label={tr("继续导入")} primary press={p.save}/>:null}
    </View>
  </View>;
}
