import {Icon} from "../../Art";
import { pdfTrail, tr,local as t } from "../i18n";
import { List, Scroll, Text, View } from "nsh";
import { clickable, Button, hint, inlineRow as row, palette } from "../../Ui";
import type { createReader } from "../../reader";
import type { PdfReport } from "./pdf";

type Reader = ReturnType<typeof createReader>;

export function PdfProgress(p: { r: Reader }) {
  const pdf = p.r.pdf;
  return (
    <View style={{ gap: 18 }}>
      <Text style={{ color: palette().ink, fontSize: 15, numberOfLines: 1 }}>{pdf.filename()}</Text>
      <Text style={hint()}>{pdf.progress().total
        ? tr("已检查 ") + pdf.progress().done + " / " + pdf.progress().total + tr(" 页")
        : tr("正在本地读取 PDF…")}</Text>
      <View style={{ ...row, justifyContent: "flex-end" }}>
        <Button id="pdf-cancel" label={tr("取消解析")} press={p.r.close} />
      </View>
    </View>
  );
}

export function PdfSummary(p: { info: PdfReport;r:Reader }) {
  const r=p.r,info = p.info,images=r.imports;
  const size=()=>((images.info().size??0)/1048576).toFixed(1)+" MiB";
  const value=(id:string,label:string,text:string)=><View testID={id} role="button" accessibilityLabel={label+" · "+text}
    onPress={r.editPdf} hoverStyle={{backgroundColor:palette().control}}
    style={{...row,minHeight:r.phone?44:38,gap:8,paddingHorizontal:8,borderRadius:8,...clickable}}>
    <Text style={{...hint(),width:r.phone?76:108}}>{label}</Text>
    <Text style={{flex:1,fontSize:14,color:palette().ink,numberOfLines:1}}>{text}</Text>
    <Icon name="right" size={15} color={palette().muted}/>
  </View>;
  const storage=(copy:boolean,label:string)=><View testID={copy?"image-copy":"image-link"} role="button"
    accessibilityLabel={label} accessibilityState={{selected:images.copy()===copy}} onPress={()=>images.change(copy)}
    style={{...row,gap:6,minHeight:r.phone?44:36,paddingHorizontal:8,borderRadius:8,...clickable,backgroundColor:images.copy()===copy?palette().tint:"transparent"}}>
    {images.copy()===copy?<Icon name="check" color={palette().accent} size={15}/>:null}
    <Text style={{fontSize:14,color:images.copy()===copy?palette().accent:palette().body}}>{label}</Text>
  </View>;
  const notes = [
    info.retained ? tr("保留范围外 ") + info.retained + tr(" 张旧卡") : "",
    info.contents?.length ? tr("已跳过目录页 {0}",info.contents.join(tr("、"))) : "",
    info.empty.length ? tr("无文字，已跳过第 {0} 页", info.empty.join(tr("、"))) : "",
    info.failed.length ? tr("无法可靠读取，已跳过第 {0} 页", info.failed.join(tr("、"))) : "",
    info.columns.length ? tr("第 {0} 页按双栏排列", info.columns.join(tr("、"))) : "",
  ].filter(Boolean);
  return (
    <Scroll testID="pdf-info" style={{maxHeight:r.phone?196:218,flexShrink:1}}>
      <View style={{paddingBottom:6,borderBottomWidth:1,borderColor:palette().line}}>
        {value("pdf-options",t("导入范围","Pages"),info.rules.pages?tr("选取第 {0} 页",info.rules.pages):t("全部 "+info.pages+" 页","All "+info.pages+" pages"))}
        {value("pdf-split",t("切分方式","Split by"),info.grouped?tr("按目录分卡"):info.rules.sentences?tr("优先断句"):tr("固定字数")+" · "+info.rules.length)}
        {images.info().pdf?<View style={{...row,paddingHorizontal:8,flexWrap:"wrap",gap:6}}>
          <Text style={{...hint(),width:r.phone?76:108}}>{t("文件保存","File")}</Text>
          {storage(false,images.temporary()?t("仅文字","Text only"):tr("关联原件"))}
          {storage(true,t("存副本","Save copy"))}
        </View>:null}
        {images.copy()||images.temporary()?<Text style={{...hint(),paddingHorizontal:8,lineHeight:20}}>{images.copy()?
          t("保存整份 PDF（"+size()+"），选取部分页也会保留全文。","Saves all pages ("+size+"), even for a selection."):
          t("仅有临时授权。保存副本（"+size()+"）后，重启仍可查看原页。","Temporary access. Save a copy ("+size+") to keep pages.")}</Text>:null}
        {notes.length||images.error()?<Text style={{...hint(),paddingHorizontal:8,lineHeight:20,color:palette().warning}}>{[...notes,images.error()].filter(Boolean).join("。")}</Text>:null}
      </View>
    </Scroll>
  );
}

export function PdfCards(p: { r: Reader }) {
  const r = p.r;
  return (
    <View style={{ flex: 1 }}>
      {r.reviewDetail() ? (
        <View style={{ flex: 1, gap: 12 }}>
          <View style={{ ...row, gap: 14 }}>
            <Button id="pdf-back" label={tr("返回卡片列表")} press={r.closeReviewDetail} />
            <Text style={hint()}>{pdfTrail(r.reviewDetail()?.new.trail)}</Text>
          </View>
          <Scroll testID="pdf-body" style={{ flex: 1 }}>
            <Text style={{ userSelect: "text", color: palette().ink, fontSize: 15, lineHeight: 25 }}>
              {r.reviewDetail()?.new.body}
            </Text>
          </Scroll>
        </View>
      ) : (
        <List each={r.review()?.items ?? []} style={{ flex: 1 }} estimatedItemSize={62}>
          {(item) => (
            <View testID={"pdf-card-" + item().index} role="button"
              accessibilityLabel={tr("预览 ") + pdfTrail(item().trail)}
              onPress={() => r.openReviewDetail(item().index)}
              hoverStyle={{ backgroundColor: palette().hover }}
              style={{ ...row, gap: 12, height: 62, paddingHorizontal: 8, ...clickable,borderRadius:8 }}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, color: palette().ink, numberOfLines: 1 }}>{item().title}</Text>
                <Text style={hint()}>{pdfTrail(item().trail)}</Text>
              </View>
              <Icon name="right" size={16} color={palette().muted}/>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
