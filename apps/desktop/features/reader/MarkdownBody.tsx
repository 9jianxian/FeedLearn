import { Image, Text, View } from "nsh";
import { TextView } from "nsh/base";
import { tr } from "../i18n";
import { Button, inlineRow as row, small, safe, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function MarkdownBody(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const photos = p.r.pictures;
  return (
    <View style={{ gap: 12 }}>
      {photos.blocks().map((block, index) => {
        const image = () => photos.images().get(index);
        const failed = () => photos.error()?.index === index;
        return block.text !== undefined ? (
          <TextView selectable markdown={block.text} options={safe}
            styles={{
              root: { ...p.r.appearance.type(p.compact()), color: palette().ink },
              codeBlock: { backgroundColor: "#30423b", borderRadius: 8 },
              codeBlockCode: { color: "#eef0fb", ...p.r.appearance.type(p.compact(), true) },
            }} />
        ) : (
          <View testID={"picture-block-" + index} style={{ gap: 7, paddingVertical: 5 }}>
            {image() ? (
              <Image testID={"picture-" + index} src={image()!.url}
                style={{ alignSelf: "center", width: "100%", maxWidth: image()!.width,
                  aspectRatio: image()!.width / image()!.height }}
                onError={() => photos.failed(index, tr("图片格式不支持、尺寸过大或已损坏"))} />
            ) : (
              <View style={{ backgroundColor: palette().side, padding: 12, borderRadius: 8, gap: 9 }}>
                <Text style={{ ...small(), numberOfLines: 2 }}>{block.host || (block.local || !/^https?:/i.test(block.src ?? "") ? block.src : tr("仅按需加载 HTTPS 图片"))}</Text>
                <View style={{ ...row, flexWrap: "wrap", gap: 8 }}>
                  {block.host || block.local ? (
                    <Button id={"load-picture-" + index} primary disabled={photos.busy() !== -1}
                      label={photos.busy() === index ? tr("加载中…") : block.host ? tr("加载网络图片") : tr("显示图片")}
                      press={() => void photos.load(index, "load")} />
                  ) : null}
                  {block.local && failed() ? <Button id={"picture-folder-" + index} disabled={photos.busy() !== -1}
                    label={tr("选择笔记所在目录")} press={() => void photos.load(index, "folder")} /> : null}
                  {!block.host ? <Button id={"picture-file-" + index} disabled={photos.busy() !== -1}
                    label={tr("选择图片")} press={() => void photos.load(index, "file")} /> : null}
                </View>
                {failed() ? <Text style={{ ...small(), color: palette().warning }}>{photos.error()?.text}</Text> : null}
              </View>
            )}
            {block.alt ? <Text style={{ ...small(), alignSelf: "center" }}>{block.alt}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}
