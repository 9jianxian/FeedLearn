import { PdfText } from "./PdfText";
import { Image, Text, View } from "nsh";
import { TextView } from "nsh/base";
import { tr } from "../i18n";
import { Button, inlineRow as row, small, safe, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function MarkdownBody(p: { r: ReturnType<typeof createReader>; compact: () => boolean; preview?: boolean }) {
  const photos = p.r.pictures;
  const remote = () => photos.blocks().filter(b => b.host && !b.cached && !b.saved);
  const pdf = () => !p.r.current()?.rss && /\.pdf$/i.test(p.r.current()?.name ?? "");
  const shown = () => p.preview ? photos.blocks().slice(0,3) : photos.blocks();
  return (
    <View style={{ gap: 12 }}>
      {!p.preview && remote().length ? (
        <View style={{...row,gap:8}}>
          <Button id="cache-article" label={photos.caching() ? tr("加载中…") : tr("缓存本篇图片 ({0})",remote().length)} disabled={photos.busy() !== -1} press={photos.cache} />
          <Text style={{...small(),flex:1,numberOfLines:2}}>{Array.from(new Set(remote().map(b=>b.host))).join(", ")}</Text>
        </View>
      ) : null}
      {!p.preview && photos.status() ? <Text style={small()}>{photos.status()}</Text> : null}
      {shown().map((block, index) => {
        const text = () => p.preview ? (block.text ?? "").slice(0,800) : block.text ?? "";
        const image = () => photos.images().get(index);
        const failed = () => photos.error()?.index === index;
        return block.text !== undefined ? (
          p.r.current()?.rss ? <Text style={{...p.r.appearance.type(p.compact()),userSelect:"text",color:palette().ink}}>{text()}</Text> :
          pdf() ? <PdfText r={p.r} compact={p.compact} text={text} /> :
          <TextView selectable markdown={text()} options={safe}
            styles={{
              root: { ...p.r.appearance.type(p.compact()), color: palette().ink },
              codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
              codeBlockCode: { color: "#eef0fb", ...p.r.appearance.type(p.compact(), true) },
            }} />
        ) : (
          <View testID={"picture-block-" + index} style={{ gap: 7, paddingVertical: 5 }}>
            {image() ? (
              <View style={{gap:5}}>
              <View role="button" testID={"zoom-"+index} onPress={() => p.preview ? p.r.openDetail() : photos.zoom.set(index)}>
              <Image testID={"picture-" + index} src={image()!.url}
                style={{ alignSelf: "center", width: "100%", maxWidth: p.preview ? Math.min(image()!.width,200*image()!.width/image()!.height) : image()!.width,
                  aspectRatio: image()!.width / image()!.height }}
                onError={() => photos.failed(index, tr("图片格式不支持、尺寸过大或已损坏"))} />
              </View>
              {!p.preview && block.host && !block.saved ? <Button id={"pin-"+index} label={tr("保存到知识库")} press={() => photos.pin(index)} /> : null}
              </View>
            ) : p.preview ? (
              <Text style={small()}>{block.pdf ? block.alt : block.host || block.alt || tr("显示图片")}</Text>
            ) : (
              <View style={{ backgroundColor: palette().side, padding: 12, borderRadius: 8, gap: 9 }}>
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
            {block.alt && (!block.pdf || image()) ? <Text style={{ ...small(), alignSelf: "center" }}>{block.alt}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}
