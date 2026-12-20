import { List, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Button, hint, row, palette } from "../../Ui";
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
        {f.filename() + "   /   共 " + info.pages + " 页"}
      </Text>
      <View style={row}>
        <Text style={{ color: palette().ink, width: 68 }}>导入页码</Text>
        <Input testID="pdf-range" value={f.pages()} placeholder="留空导入全部，例 1-5,8,12-20"
          onChange={e => { f.pages.set(e.value); f.warning.set(""); }} style={{ ...field(), flex: 1 }} />
        <Button id="pdf-all" label="全部页" press={() => f.pages.set("")} />
      </View>
      <View style={row}>
        <Text style={{ color: palette().ink, width: 68 }}>每卡上限</Text>
        <Input testID="pdf-length" value={f.length()} onChange={e => f.length.set(e.value)}
          style={{ ...field(), width: 78 }} />
        <Text style={hint()}>字（300–4000）</Text>
        <View style={{ flex: 1 }} />
        <Button id="pdf-natural" label="优先断句" primary={f.sentences()} press={() => f.sentences.set(true)} />
        <Button id="pdf-fixed" label="固定字数" primary={!f.sentences()} press={() => f.sentences.set(false)} />
      </View>
      <Text style={hint()}>按物理页切分，短页不合并。确认导入后记住设置，范围外的旧卡会保留。</Text>
      {info.chapters.length ? (
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontSize: 14, color: palette().ink, fontWeight: "600" }}>按书签选择章节（可多选）</Text>
          <List each={info.chapters} style={{ flex: 1 }} estimatedItemSize={42}>
            {(chapter, i) => (
              <View role="button" testID={"pdf-chapter-" + i()} onPress={() => f.toggle(chapter()[0], chapter()[1])}
                style={{ ...row, height: 42, borderBottomWidth: 1, borderColor: palette().line, cursor: "pointer" }}
                hoverStyle={{ backgroundColor: palette().raised }}>
                <Text style={{ color: palette().accent }}>{checked(chapter()[0], chapter()[1]) ? "☑" : "☐"}</Text>
                <Text style={{ color: palette().ink, flex: 1, numberOfLines: 1 }}>{chapter()[2]}</Text>
                <Text style={hint()}>{chapter()[0] + "–" + chapter()[1] + " 页"}</Text>
              </View>
            )}
          </List>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: palette().raised, borderRadius: 8 }}>
          <Text style={hint()}>未找到可定位的书签，可直接输入页码范围。</Text>
        </View>
      )}
      {f.warning() ? <Text style={{ ...hint(), color: palette().warning }}>{f.warning()}</Text> : null}
      <View style={row}>
        <Text style={{ ...hint(), flex: 1 }}>{f.selected() ? "将解析 " + (f.selected()!.size || info.pages) + " 页" : "范围无效"}</Text>
        <Button id="pdf-default" label="恢复默认" press={() => f.reset()} />
        <Button id="pdf-return" label={p.r.draft() ? "返回" : "取消"} press={p.r.returnPdf} />
        <Button id="pdf-apply" label="重新预览" primary press={f.apply} />
      </View>
    </View>
  );
}
