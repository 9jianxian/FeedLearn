import { tr } from "../i18n";
import { List, Text, View } from "nsh";
import { Input } from "nsh/base";
import { clickable, Button, hint, row, palette } from "../../Ui";
import type { createReader } from "../../reader";

const field = () => ({ height: 36, borderRadius: 6, borderWidth: 1, borderColor: palette().border,
  paddingHorizontal: 10, fontSize: 14, color: palette().ink } as const);

export function PdfOptions(p: { r: ReturnType<typeof createReader> }) {
  const f = p.r.pdf;
  const info = f.info()!;
  const checked = (first: number, last: number) => {
    const set = f.selected();
    if (!set || !set.size) return false;
    for (let i = first; i <= last; i++) if (!set.has(i)) return false;
    return true;
  };
  return (
    <View style={{ flex: 1, gap: 12 }}>
      <Text style={{ ...hint(), color: palette().accent, numberOfLines: 1 }}>
        {f.filename() + tr("   /   共 ") + info.pages + tr(" 页")}
      </Text>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{ color: palette().ink, width: 68 }}>{tr("导入页码")}</Text>
        <Input testID="pdf-range" value={f.pages()} placeholder={tr("留空导入全部，例 1-5,8,12-20")}
          onChange={e => { f.pages.set(e.value); f.warning.set(""); }} style={{ ...field(), flex: 1,minWidth:p.r.phone?180:0 }} />
        {info.empty.length || info.failed.length ? (
          <Button id="pdf-exclude-skipped" label={tr("排除跳过页")} disabled={!f.selected()} press={f.excludeSkipped} />
        ) : null}
        <Button id="pdf-all" label={tr("全部页")} press={() => { f.pages.set(""); f.warning.set(""); }} />
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{ color: palette().ink, width: 68 }}>{info.chapters.length && f.sentences() ? tr("备用上限") : tr("每卡上限")}</Text>
        <Input testID="pdf-length" value={f.length()} onChange={e => f.length.set(e.value)}
          style={{ ...field(), width: 78 }} />
        <Text style={hint()}>{tr("字（300–4000）")}</Text>
        <View style={{ flex: 1 }} />
        <Button id="pdf-natural" label={info.chapters.length ? tr("按目录分卡") : tr("优先断句")} primary={f.sentences()} press={() => f.sentences.set(true)} />
        <Button id="pdf-fixed" label={tr("固定字数")} primary={!f.sentences()} press={() => f.sentences.set(false)} />
      </View>
      <Text style={hint()}>{info.chapters.length && f.sentences() ? tr("匹配到目录标题时一节一卡。字数上限只用于未匹配的内容，固定字数按页切分。") : tr("按物理页切分，短页不合并。确认导入后记住设置，范围外的旧卡会保留。")}</Text>
      {info.chapters.length ? (
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontSize: 14, color: palette().ink, fontWeight: "600" }}>{tr("按书签选择页码（可多选）")}</Text>
          <List each={info.chapters} style={{ flex: 1 }} estimatedItemSize={42}>
            {(chapter, i) => (
              <View role="button" testID={"pdf-chapter-" + i()} onPress={() => f.toggle(chapter()[0], chapter()[1])}
                accessibilityState={{selected:checked(chapter()[0], chapter()[1])}}
                style={{ ...row, height: 42, borderRadius: 7, paddingHorizontal: 8, ...clickable,
                  backgroundColor: checked(chapter()[0], chapter()[1]) ? palette().tint : "transparent" }}
                hoverStyle={{ backgroundColor: palette().hover }}>
                <Text style={{ color: palette().accent }}>{checked(chapter()[0], chapter()[1]) ? "☑" : "☐"}</Text>
                <Text style={{ color: palette().ink, flex: 1, numberOfLines: 1 }}>{chapter()[2]}</Text>
                <Text style={hint()}>{(chapter()[0]===chapter()[1] ? chapter()[0] : chapter()[0] + "–" + chapter()[1]) + tr(" 页")}</Text>
              </View>
            )}
          </List>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: palette().raised, borderRadius: 8 }}>
          <Text style={hint()}>{tr("未找到可定位的书签，可直接输入页码范围。")}</Text>
        </View>
      )}
      {f.warning() ? <Text style={{ ...hint(), color: palette().warning }}>{f.warning()}</Text> : null}
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{ ...hint(), flex: 1,minWidth:p.r.phone?100:0 }}>{f.selected() ? tr("将解析 ") + (f.selected()!.size || info.pages) + tr(" 页") : tr("范围无效")}</Text>
        <Button id="pdf-default" label={tr("恢复默认")} press={() => f.reset()} />
        <Button id="pdf-return" label={p.r.draft() ? tr("返回") : tr("取消")} press={p.r.returnPdf} />
        <Button id="pdf-apply" label={tr("重新预览")} primary press={f.apply} />
      </View>
    </View>
  );
}
