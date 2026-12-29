import { ReadingExtras } from "./ReadingExtras";
import { tr,local as t } from "../i18n";
import { Scroll, Text, View, colorScheme } from "nsh";
import { clickable, Button, focusRing, hint, palette, row } from "../../Ui";
import type { createReader } from "../../reader";
import { defaults, maxSize, minSize } from "./appearance";

type Reader=ReturnType<typeof createReader>;
const label = () => ({ color: palette().ink, fontSize: 14, fontWeight: "600" } as const);

export function ReadingOptions(p: { r: Reader }) {
  const a = p.r.appearance;
  const options = (field: "spacing" | "paper", title: string, names: string[]) => (
    <View style={{...row,flexWrap:"wrap"}}>
      <Text style={{ ...label(), width: 44 }}>{title}</Text>
      {names.map((name, index) => (
        <View testID={field + "-" + index} role="button" accessibilityLabel={name} focusVisibleStyle={focusRing()} accessibilityState={{selected:a.value()[field]===index}}
          onPress={() => void a.change({ [field]: index })}
          style={{ ...row, gap: 4, ...clickable, justifyContent: "center", borderRadius: 8, height: p.r.phone?44:36,
            flex: 1, borderWidth: 1, borderColor: a.value()[field] === index ? palette().accent : palette().line,
            backgroundColor: a.value()[field] === index ? palette().tint : palette().surface }}>
          {field === "paper" ? <View style={{ width: 14, height: 14, backgroundColor: palette().paper[index],
            borderRadius: 7, borderColor: palette().border, borderWidth: 1 }} /> : null}
          <Text style={{ fontSize: 13, color: a.value()[field] === index ? palette().accent : palette().ink }}>{name}</Text>
        </View>
      ))}
      <Button id={field + "-reset"} label={tr("重置")} disabled={a.busy() || a.value()[field] === defaults[field]}
        press={() => void a.change({ [field]: defaults[field] })} />
    </View>
  );
  return (
    <Scroll testID="reading-options" style={{ flex: 1 }}>
      <View style={{ gap: 16, paddingVertical: 4 }}>
        {!p.r.phone?<View style={{...row,flexWrap:"wrap"}}>
          <Text style={label()}>{tr("正文宽度")}</Text>
          {[0,680,800,960,1200].map(n=><Button id={"width-"+n} label={n?n+" px":t("自适应","Auto")} selected={p.r.controls.width()===n} press={()=>p.r.controls.setWidth(n)}/>)}
        </View>:null}
        <View style={{ backgroundColor: a.background(), padding: 20, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: palette().line }}>
          <Text style={{ ...hint(), color: palette().accent }}>{tr("排版预览")}</Text>
          <Text testID="reading-preview" style={{ ...a.type(false), color: palette().ink }}>
            {tr("合上书，试着用自己的话讲一遍。\n哪些地方还说不清楚，就回到那里再读一次。")}
          </Text>
        </View>
        <View style={{...row,flexWrap:"wrap"}}>
          <Text style={{ ...label(), width: 44 }}>{tr("字号")}</Text>
          <Button id="size-less" label={tr("小 A")} disabled={a.busy() || a.value().size <= minSize}
            press={() => void a.change({ size: a.value().size - 1 })} />
          <Text style={{ ...label(), flex: 1, textAlign: "center" }}>{a.value().size + " px"}</Text>
          <Button id="size-more" label={tr("大 A")} disabled={a.busy() || a.value().size >= maxSize}
            press={() => void a.change({ size: a.value().size + 1 })} />
          <Button id="size-reset" label={tr("重置")} disabled={a.busy() || a.value().size === defaults.size}
            press={() => void a.change({ size: defaults.size })} />
        </View>
        {options("spacing", tr("行距"), [tr("紧凑"), tr("标准"), tr("宽松")])}
        {options("paper", tr("底色"), colorScheme() === "dark" ? [tr("墨灰"), tr("深棕"), tr("松绿")] : [tr("白纸"), tr("暖砂"), tr("浅绿")])}
        <ReadingExtras r={p.r}/>
        <Text style={hint()}>{tr("更改自动保存在本机，应用于卡片和全文。小窗口会适当缩小字号，PDF 原页保持原样。")}</Text>
        {a.error() ? <Text style={{ ...hint(), color: palette().danger }}>{a.error()}</Text> : null}
      </View>
    </Scroll>
  );
}
