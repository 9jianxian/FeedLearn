import { BarMenu } from "../BarControls";
import { displayTrail, tr, local as t } from "../i18n";
import { computed, signal, Text, View, List } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { clickable, Button, IconButton, SelectBox, StateTags, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";

export function ArchiveList(p: { r: ReturnType<typeof createReader>; compact: () => boolean; dismiss: () => void }) {
  const { r, compact, dismiss } = p;
  const a=r.archive;
  const menu=signal(false),term=signal(""),options=signal<[string,number][]>([]);
  const filtered=computed(()=>{
    const q=term().trim().toLowerCase();
    return q?options().filter(([name])=>name.toLowerCase().includes(q)):options();
  });
  function pick(name:string){
    menu.set(false);a.filter(a.query(),name);
  }
  function picker(){
    return <View style={{width:r.phone?280:348,height:r.phone?264:288,padding:8,gap:6}}>
      <Input testID="archive-source-search" placeholder={t("搜索来源","Search sources")}
        value={term()} onChange={e=>term.set(e.value)}
        style={{height:38,fontSize:14,paddingHorizontal:10,borderRadius:7,backgroundColor:palette().control,color:palette().ink}}/>
      {!filtered().length?<Text style={small()}>{t("没有匹配的来源","No matching sources")}</Text>:null}
      <List each={filtered()} style={{flex:1}} estimatedItemSize={44}>
        {(item,i)=><View role="button" testID={"archive-source-"+i()} accessibilityLabel={item()[0]}
          onPress={()=>pick(item()[0])} hoverStyle={{backgroundColor:palette().hover}}
          style={{...row,...clickable,height:44,paddingHorizontal:9,borderRadius:7,gap:6,
            backgroundColor:a.source()===item()[0]?palette().tint:"transparent"}}>
          <Text style={{flex:1,fontSize:14,numberOfLines:1,color:palette().body}}>{item()[0]}</Text>
          <Text style={small()}>{item()[1]}</Text>
        </View>}
      </List>
    </View>;
  }
  const many=()=>a.sources().length>(r.phone?2:4);
  return (
    <View style={{ flex: 1, gap: compact() ? 8 : 12, overflow: "hidden" }}>
      <Text style={{ padding:10,borderRadius:8,backgroundColor:palette().archiveBg,fontSize: compact() ? 12 : 13, lineHeight: 20, color: palette().archive }}>
        {tr("归档保存更新后未匹配的旧卡和旧版本，不是“已隐藏”。归档正文与学习状态均保留，可搜索、查看和恢复。")}</Text>
      <Input
        testID="archive-query"
        placeholder={tr("搜索归档标题、来源和摘要")}
        value={a.query()}
        onChange={e=>a.filter(e.value,a.source())}
        style={{
          fontSize: compact() ? 14 : 16,
          paddingHorizontal: compact() ? 10 : 12,
          height: compact() ? 38 : 42,
          borderWidth: 1,
          borderColor: palette().line,
          borderRadius: 7,
          backgroundColor: palette().side,
          color: palette().ink,
        }}
      />
      <View style={{ ...row, flexWrap: "wrap", gap: 6 }}>
        <View
          testID="archive-source-all"
          role="button"
          accessibilityLabel={tr("全部来源")}
          onPress={()=>pick("")}
          style={{
            paddingHorizontal: 9,
            paddingVertical: r.phone?10:5,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: a.source() === "" ? palette().accent : palette().line,
            backgroundColor: a.source() === "" ? palette().successBg : palette().surface,
            ...clickable,
          }}
        >
          <Text style={{ fontSize: compact() ? 12 : 13, color: a.source() === "" ? palette().accent : palette().body }}>
            {tr("全部 ") + a.count()}
          </Text>
        </View>
        {many()?<View style={{...row,flex:1,gap:5}}>
          <Text style={{...small(),flex:1,numberOfLines:1}}>{a.source()}</Text>
          <BarMenu id="archive-source-picker" icon="down" label={t("筛选来源","Source")} selected={!!a.source()}
            open={menu()} change={open=>{if(open){options.set(a.options());term.set("");}menu.set(open);}} content={picker}/>
        </View>:a.sources().map(([name,count], i) => (
          <View
            testID={"archive-source-" + i}
            role="button"
            accessibilityLabel={tr("筛选来源：") + name}
            onPress={()=>pick(name)}
            style={{
              maxWidth: r.phone?112:compact()?146:210,
              paddingHorizontal: 9,
              paddingVertical: r.phone?10:5,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: a.source() === name ? palette().accent : palette().line,
              backgroundColor: a.source() === name ? palette().successBg : palette().surface,
              ...clickable,
            }}
          >
            <Text
              style={{
                fontSize: compact() ? 12 : 13,
                color: a.source() === name ? palette().accent : palette().body,
                numberOfLines: 1,
              }}
            >
              {name + " " + count}
            </Text>
          </View>
        ))}
      </View>
      {r.restoreError() ? <Text style={small()}>{r.restoreError()}</Text> : null}
      <View style={row}>
        <Text style={small()}>{a.busy()?t("正在搜索…","Searching…"):a.total() + tr(" 张归档卡片")}</Text>
        {a.checked().size?<Text style={{...small(),marginLeft:10}}>{tr("已选 ")+a.checked().size}</Text>:null}
        <View style={{flex:1}}/>
        {a.pages()>1?<View style={row}>
          <IconButton id="archive-prev" icon="left" label={t("上一页","Previous page")} disabled={!a.page()} press={()=>a.go(a.page()-1)}/>
          <Text style={small()}>{(a.page()+1)+" / "+a.pages()}</Text>
          <IconButton id="archive-next" icon="right" label={t("下一页","Next page")} disabled={a.page()+1>=a.pages()} press={()=>a.go(a.page()+1)}/>
        </View>:null}
      </View>
      {a.busy()?<View style={{flex:1}}/>:a.count() === 0 ? (
        <View testID="archive-empty" style={{ flex: 1, ...box, gap: 12, cursor: "default" }}>
          <Icon name="archive" size={34} color={palette().muted} />
          <Text style={{ fontSize: compact() ? 16 : 18, fontWeight: "600", color: palette().ink }}>
            {tr("还没有归档卡片")}</Text>
          <Text style={{ ...small(), textAlign: "center", lineHeight: 21 }}>
            {tr("更新后未匹配的旧卡会保存在这里，可查看原文或恢复。")}</Text>
        </View>
      ) : a.total() === 0 ? (
        <View testID="archive-no-results" style={{ flex: 1, ...box, gap: 10, cursor: "default" }}>
          <Text style={{ fontSize: compact() ? 15 : 17, fontWeight: "600", color: palette().ink }}>
            {tr("没有匹配的归档卡片")}</Text>
          <Text style={small()}>{tr("可以换一个关键词或来源。")}</Text>
          <View
            testID="archive-clear"
            role="button"
            accessibilityLabel={tr("清除归档筛选")}
            onPress={()=>a.filter("","")}
            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: palette().successBg, ...clickable }}
          >
            <Text style={{ color: palette().accent, fontSize: compact() ? 13 : 14 }}>{tr("清除筛选")}</Text>
          </View>
        </View>
      ) : (
        <List contentOffset={a.scroll.start()} onScroll={a.scroll.scroll} each={a.items()} style={{ flex: 1 }} estimatedItemSize={r.phone ? 108 : compact() ? 64 : 76}>
          {(item) => (
            <View style={{ ...row, height: r.phone ? 108 : compact() ? 64 : 76 }}>
            <SelectBox id={"archive-check-" + item().id} title={item().title} checked={a.checked().has(item().id)}
              press={() => a.toggle(item().id)} />
            <View
              testID={"archive-item-" + item().id}
              role="button"
              accessibilityLabel={tr("查看归档：") + item().title}
              onPress={() => r.openArchived(item().id)}
              hoverStyle={{ backgroundColor: palette().control }}
              style={{
                flex: 1, height: r.phone ? 108 : compact() ? 64 : 76,
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 6,
                justifyContent: "center",
                borderRadius: 8,
                ...clickable,
              }}
            >
              <View style={{ ...row, gap: 8 }}>
                <Text style={{ flex: 1, fontSize: compact() ? 13 : 14, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>
                  {item().title}
                </Text>
                <Text style={small()}>{tr("查看 ›")}</Text>
              </View>
              <Text style={{ ...small(), fontSize: compact() ? 11 : 12, numberOfLines: 1 }}>
                {item().name + (item().trail ? "  /  " + displayTrail(item()) : "")}
              </Text>
              <StateTags card={item()} />
            </View>
            </View>
          )}
        </List>
      )}
      {a.prompt() ? <Text style={small()}>{tr("恢复到各笔记末尾。同一笔记有同名卡时，整批不会写入。")}</Text> : null}
      <View style={{ ...row, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {a.total() ? (
          <Button id="archive-all" label={a.all() ? tr("取消全选") : tr("全选结果")}
            press={a.toggleAll} />
        ) : null}
        <View style={{ flex: 1 }} />
        {a.checked().size ? <Button id="archive-restore-many" primary press={r.restoreBatch}
          label={a.prompt() ? tr("确认恢复 {0} 张", a.checked().size) : tr("恢复所选 ({0})", a.checked().size)} /> : null}
        <View
          testID="archive-close"
          role="button"
          accessibilityLabel={tr("关闭归档管理")}
          onPress={dismiss}
          style={{ ...box, height: compact() ? 36 : 40, paddingHorizontal: 16, borderRadius: 7, backgroundColor: palette().control, ...clickable }}
        >
          <Text style={{ fontSize: compact() ? 13 : 14, color: palette().body }}>{tr("关闭")}</Text>
        </View>
      </View>
    </View>
  );
}
