import { PdfText } from "./PdfText";
import { Icon } from "../../Art";
import { Image, Text, View, colorScheme } from "nsh";
import { displayExcerpt } from "./rounds";
import {TextView} from "nsh/base";
import { NoteText,noteStyles,noteDocument } from "./NoteText";
import { tr } from "../i18n";
import { Button, IconButton, Tip, inlineRow as row, small, palette } from "../../Ui";
import type { createReader } from "../../reader";

type BodyProps = { r: ReturnType<typeof createReader>; compact: () => boolean; preview?: boolean };
export function MarkdownBody(p: BodyProps) {
  const photos = p.r.pictures;
  const remote = () => photos.blocks().filter(b => b.host && !b.cached && !b.saved);
  return (
    <View style={{ gap: 12 }}>
      {!p.preview && remote().length ? (
        <View style={{...row,gap:8}}>
          <Button id="cache-article" label={photos.caching() ? tr("加载中…") : tr("缓存本篇图片 ({0})",remote().length)} disabled={photos.busy() !== -1} press={photos.cache} />
          <Text style={{...small(),flex:1,numberOfLines:2}}>{Array.from(new Set(remote().map(b=>b.host))).join(", ")}</Text>
        </View>
      ) : null}
      {!p.preview && photos.status() ? <Text style={{...small(),userSelect:"text"}}>{photos.status()}</Text> : null}
      <BlockGroup r={p.r} compact={p.compact} preview={p.preview} start={0} end={photos.blocks().length}/>
    </View>
  );
}

function BlockGroup(p: BodyProps & { start:number;end:number }) {
  const photos=p.r.pictures;
  const pdf = () => !p.r.current()?.rss && /\.pdf$/i.test(p.r.current()?.name ?? "");
  return (
    <View style={{gap:12}}>
      {photos.children(!!p.preview,p.start,p.end).map(({block, index}) => {
        const excerptOffset=()=>{
          if(!p.preview||index||p.r.current()?.rss||pdf())return 0;
          const raw=Array.from((block.text??"").slice(0,8192)).slice(0,4096).join("");
          const value=displayExcerpt(raw,p.r.readingTitle());
          return raw===value?0:Math.max(0,TextView.plainText(noteDocument(raw)).lastIndexOf(TextView.plainText(noteDocument(value))));
        };
        const text = () => {
          if(!p.preview||p.r.current()?.rss)return block.text??"";
          const excerpt=Array.from((block.text??"").slice(0,8192)).slice(0,4096).join("");
          return index===0&&!pdf()?displayExcerpt(excerpt,p.r.readingTitle()):excerpt;
        };
        const image = () => photos.images().get(index);
        const failed = () => photos.error()?.index === index;
        if (block.until) {
          return <View testID={"fold-frame-"+index} style={{borderRadius:8,borderWidth:1,borderColor:palette().border,overflow:"hidden"}}>
            <View testID={"fold-"+index} role="button" onPress={()=>photos.toggle(index)}
              style={{...row,gap:8,padding:11,cursor:"pointer",backgroundColor:palette().control}} hoverStyle={{backgroundColor:palette().hover}}>
              <Icon name={photos.closed().has(index)?"right":"down"} size={16} color={palette().muted}/>
              <Text style={{flex:1,color:palette().ink,fontSize:16,fontWeight:"600"}}>{block.details || tr("详细内容")}</Text>
            </View>
            {!photos.closed().has(index) ? <View style={{padding:p.preview?7:14,borderTopWidth:1,borderColor:palette().line}}>
              <BlockGroup r={p.r} compact={p.compact} preview={p.preview} start={index+1} end={block.until}/>
            </View>:null}
          </View>;
        }
        if (block.mermaid !== undefined) {
          const diagram = () => photos.diagrams().get(index);
          if (diagram()) {
            const url = diagram()!.url;
            return (
              <View testID={"mermaid-block-" + index} style={{ gap: 6 }}>
                <View role="button" testID={"mermaid-" + index} accessibilityLabel={tr("Mermaid 图表")}
                  onPress={() => photos.openDiagram(index)}
                  style={{ alignSelf: "center", width: "100%", maxWidth: p.preview ? 440 : Math.max(320, diagram()!.width),
                    overflow: "hidden", borderRadius: 6, backgroundColor: "#ffffff",
                    borderWidth: 1, borderColor: palette().line, padding: p.preview ? 5 : 12 }}>
                  <Image src={url} onError={() => photos.rejectDiagram(index, url)}
                    style={{ width: "100%", aspectRatio: diagram()!.width / diagram()!.height }} />
                </View>
              </View>
            );
          }
          return (
            <View testID={"mermaid-block-" + index} style={{ gap: 6 }}>
              <Text style={small()}>{photos.diagramFailed().has(index) ? tr("无法渲染此图表，已显示源码") : tr("图表渲染中…")}</Text>
              <Text style={{ fontSize: p.preview ? 12 : 13, lineHeight: 20, color: palette().body,
                backgroundColor: palette().side, borderRadius: 8, padding: 10 }}>{block.mermaid}</Text>
            </View>
          );
        }
        if (block.alert) {
          const icon=block.alert;
          const tone={Note:["#0969da","#58a6ff"], Tip:["#1a7f37","#3fb950"], Important:["#8250df","#bc8cff"],
            Warning:["#916100","#e3b341"], Caution:["#cf222e","#ff7b72"]}[icon];
          const color=()=>tone[colorScheme()==="dark"?1:0];
          const label=({Note:"说明",Tip:"提示",Important:"重要",Warning:"警告",Caution:"注意"} as const)[icon];
          return (
            <View testID={"alert-" + index} style={{ gap: 9, paddingVertical: 8, paddingHorizontal: 16,
              borderLeftWidth: 4, borderColor: color() }}>
              <View testID={"alert-icon-"+icon} style={{...row,gap:8}}>
                <Icon name={icon} color={color()} size={19}/>
                <Text style={{ color: color(), fontSize: 16, fontWeight: "600" }}>{tr(label)}</Text>
              </View>
              <NoteText horizontal={p.r.horizontal} openWeb={p.r.openWeb} sourceOffset={excerptOffset()} study={p.r.study} block={(p.r.current()?.rss?"rss-":"md-")+index} selectable markdown={text()}
                styles={{
                  root: { ...p.r.appearance.type(p.compact()), color: palette().ink },
                  paragraph:p.r.appearance.paragraph(5),
                  codeBlock: { backgroundColor: palette().raised, borderRadius: 8 },
                  codeBlockCode: { color: palette().body, ...p.r.appearance.type(p.compact(), true) },
                }} />
            </View>
          );
        }
        return block.text !== undefined ? (
          pdf() ? <PdfText r={p.r} compact={p.compact} text={text} block={"pdf-"+index}/> :
          <NoteText horizontal={p.r.horizontal} openWeb={p.r.openWeb} selectable markdown={text()} sourceOffset={excerptOffset()} study={p.r.study} block={(p.r.current()?.rss?"rss-":"md-")+index}
            styles={noteStyles(p.r,p.compact())} />
        ) : (
          <View testID={"picture-block-" + index} style={{ gap: 8, paddingVertical: 8 }}>
            {image() ? (
              <View role="button" testID={"zoom-"+index}
                accessibilityLabel={tr("放大")}
                tooltip={<Tip label={tr("放大")}/>}
                onPress={() => photos.openPicture(index)}
                style={{ alignSelf: "center",cursor:"pointer",borderRadius:6,overflow:"hidden", width: block.percent ? `${block.percent}%` as const : "100%",
                  maxWidth: Math.min(p.preview ? (photos.blocks().filter(v=>v.text?.trim()).length?280:460)*image()!.width/image()!.height : 8192,
                    block.width || (block.percent ? 8192 : image()!.width*(block.zoom??100)/100)) }}>
                <Image testID={"picture-" + index} src={image()!.url}
                  style={{ width:"100%", aspectRatio: image()!.width / image()!.height }}
                  onError={() => photos.failed(index, tr("图片格式不支持、尺寸过大或已损坏"))} />
              </View>
            ) : p.preview ? (
              <Text testID={"preview-image-"+index} style={small()}>{failed()?photos.error()?.text:photos.busy()===index?tr("加载中…"):block.pdf ? block.alt : block.host || block.alt || tr("显示图片")}</Text>
            ) : (
              <View style={{ backgroundColor: palette().raised, padding: 12, borderRadius: 8, gap: 8 }}>
                <Text style={{ ...small(), numberOfLines: 2 }}>{block.pdf ? block.alt : block.host || (block.local || !/^https?:/i.test(block.src ?? "") ? block.src : tr("仅按需加载 HTTPS 图片"))}</Text>
                <View style={{ ...row, flexWrap: "wrap", gap: 8 }}>
                  {block.host || block.local || block.pdf ? (
                    <Button id={"load-picture-" + index} primary disabled={photos.busy() !== -1}
                      label={photos.busy() === index ? tr("加载中…") : block.host ? tr("加载网络图片") : tr("显示图片")}
                      press={() => void photos.load(index, "load")} />
                  ) : null}
                  {block.local && failed() ? <Button id={"picture-folder-" + index} disabled={photos.busy() !== -1}
                    label={tr("选择笔记所在目录")} press={() => void photos.load(index, "folder")} /> : null}
                  {!block.host && !block.pdf ? <Button id={"picture-file-" + index} disabled={photos.busy() !== -1}
                    label={tr("选择图片")} press={() => void photos.load(index, "file")} /> : null}
                </View>
                {failed() ? <Text style={{ ...small(), color: palette().warning }}>{photos.error()?.text}</Text> : null}
              </View>
            )}
            <View style={{...row,alignSelf:"center",maxWidth:"100%",gap:5}}>
              {block.alt && (!block.pdf || image()) ? <Text style={{ ...small(), flexShrink:1,numberOfLines:2 }}>{block.alt}</Text> : null}
              {block.link ? <View role="button" testID={"picture-link-"+index}
                tooltip={<Tip label={block.link}/>} accessibilityLabel={tr("打开图片链接")} onPress={()=>void photos.follow(index)}
                hoverStyle={{backgroundColor:palette().hover}}
                style={{...row,gap:6,flexShrink:1,cursor:"pointer",paddingVertical:8,paddingHorizontal:8,borderRadius:6,backgroundColor:palette().raised}}>
                <Icon name="external" color={palette().accent} size={15}/>
                <Text style={{color:palette().accent,fontSize:13,flexShrink:1,numberOfLines:1}}>{image()?new URL(block.link).hostname:block.link}</Text>
              </View> : null}
              {!p.preview && image() && block.host && !block.saved ? <IconButton id={"pin-"+index} label={tr("保存到知识库")} icon="bookmark" press={()=>photos.pin(index)} /> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
