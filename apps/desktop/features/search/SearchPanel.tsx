import {Match,SearchTools} from "./Matches";
import { tr,local as t } from "../i18n";
import { signal,Text, View, List } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../Art";
import { Button, inlineRow as row, small, box, palette } from "../../Ui";
import type { createReader } from "../../reader";


export function Results(p:{r:ReturnType<typeof createReader>}){
  const r=p.r;
  return <List style={{flex:1}} contentOffset={r.searchScroll.start()} onScroll={r.searchScroll.scroll} each={r.results()} estimatedItemSize={108}>
    {item=><View role="button" testID={"preview-"+item().id} onPress={()=>r.openHit(item())}
      style={{height:108,gap:6,paddingHorizontal:12,justifyContent:"center",cursor:"pointer",borderBottomWidth:1,borderColor:palette().line,
        backgroundColor:r.current()?.id===item().id?palette().tint:palette().surface}} hoverStyle={{backgroundColor:palette().control}}>
      <Match text={item().title} term={r.query().trim()} multi={r.allWords()} titleSize={15}/>
      <Match text={item().summary.replace(/\s+/g," ")} term={r.query().trim()} multi={r.allWords()}/>
      <Match text={item().name} term={r.query().trim()} multi={r.allWords()} source/>
    </View>}
  </List>;
}

export function SearchPanel(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const { r, compact } = p,advanced=signal(["range","folder","marks","code","history","later"].includes(p.r.scope()));
  function source(id:number,name:string){
    const term=r.query().trim().toLowerCase();
    const count=r.grouped()&&r.canGroup()?r.groupSize(name):0;
    if(name.length>44&&!name.toLowerCase().includes(term))name="…"+name.slice(-43);
    if(count>1)name=count+t(" 条 · "," hits · ")+name;
    if(!term||name.toLowerCase().includes(term))return name;
    const trail=r.study.byId().get(id)?.trail;
    return trail?.toLowerCase().includes(term)?name+" / "+trail:name;
  }
  return (
    <View style={{ flex: 1, gap: compact() ? 6 : 10 }}>
      <Input
        autoFocus={!r.returnedSearch()}
        testID="query"
        placeholder={tr("搜索标题、来源、章节路径和完整正文")}
        value={r.query()}
        onChange={(e) => r.setQuery(e.value)}
        style={{
          fontSize: compact() ? 14 : 16,
          paddingHorizontal: compact() ? 10 : 12,
          height: compact() ? 40 : 46,
          borderWidth: 1,
          borderColor: palette().strongBorder,
          borderRadius: 7,
          backgroundColor: palette().side,
          color: palette().ink,
        }}
      />
      <View style={{...row,gap:5,flexWrap:"wrap"}}>
        {[["",tr("全部")],["notes",tr("本地笔记")],...(r.feeds.available()?[["rss",tr("订阅文章")]]:[]),["favorite",tr("我的收藏")],
          ...(r.current()?[["file:"+r.current()!.name,t("当前资料","This document")]]:[])].map(([key,label])=>
          <Button id={"scope-search-"+key.split(":")[0]} label={label} selected={r.scope()===key} press={()=>r.filterSource(key)}/>)}
        <Button id="search-more" label={t("更多范围","More")} selected={advanced()} press={()=>advanced.set(!advanced())}/>
      </View>
      {advanced()?<View style={{...row,gap:6,flexWrap:"wrap"}}>
        {[[ "range",t("当前阅读范围","Reading scope")],["later",tr("稍后再看")],["history",t("读过全文","Reading history")],["code",t("代码块","Code blocks")],["marks",t("批注与标签","Notes and tags")],...(r.directory()?[["folder",t("当前文件夹","Folder")]]:[])].map(([key,label])=>
        <Button id={"scope-search-"+key} label={label} selected={r.scope()===key} press={()=>r.filterSource(key)}/>)}
      </View>:null}
      <SearchTools r={r}/>
      <View style={{ ...row, gap: 12, height: 32 }}>
        <Text style={{ ...small(), flex: 1 }}>
          {r.searching() ? tr("正在搜索…") : (r.page()?.total ?? 0) + tr(" 张匹配的卡片")}
        </Text>
        {(r.page()?.pages ?? 0) > 1 ? (
          <View style={{ ...row, gap: 12 }}>
            <View role="button" testID="search-prev" onPress={() => {if(r.page()?.page)r.turnPage(-1);}}
              style={{ ...box, backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: r.page()?.page ? palette().accent : palette().muted }}>{tr("上一页")}</Text>
            </View>
            <Text style={small()}>{((r.page()?.page ?? 0) + 1) + " / " + r.page()?.pages}</Text>
            <View role="button" testID="search-next" onPress={() => {if((r.page()?.page??0)+1<(r.page()?.pages??0))r.turnPage(1);}}
              style={{ ...box, backgroundColor: palette().surface, paddingHorizontal: 10, height: 30, borderRadius: 7 }}>
              <Text style={{ ...small(), color: (r.page()?.page ?? 0) + 1 < (r.page()?.pages ?? 0) ? palette().accent : palette().muted }}>{tr("下一页")}</Text>
            </View>
          </View>
        ) : null}
      </View>
      {r.searching() ? <View style={{ flex: 1 }} /> : !r.results().length ? (
        <View style={{ ...box, flex: 1, gap: 8, cursor: "default" }}>
          <Icon name="search" color={palette().muted} size={26} />
          <Text style={small()}>{tr("试试更短的关键词，或到归档中查找")}</Text>
          <View style={row}>
            {r.query() ? <Button id="search-clear" label={tr("清除筛选")} press={() => r.setQuery("")} /> : null}
            {r.archiveCount() ? <Button id="search-archives" label={tr("查看归档")} press={() => {
              const q = r.query();
              r.close();
              r.openArchives();
              r.archiveQuery.set(q);
            }} /> : null}
          </View>
        </View>
      ) : (
        <List contentOffset={r.searchScroll.start()} onScroll={r.searchScroll.scroll} style={{ flex: 1 }} each={r.results()} estimatedItemSize={compact() ? 94 : 110}>
          {(item) => (
            <View role="button" testID={"hit-" + item().id}
              style={{ height: compact() ? 94 : 110, gap: compact() ? 3 : 5, cursor: "pointer",
                paddingHorizontal: 10, justifyContent: "center",borderBottomWidth:1,borderColor:palette().line }}
              hoverStyle={{ backgroundColor: palette().control }}
              onPress={() => r.openHit(item())}
            >
              <Match text={item().title} term={r.query().trim()} multi={r.allWords()} titleSize={compact()?14:16}/>
              <Match text={item().summary.replace(/\s+/g, " ")} term={r.query().trim()} multi={r.allWords()}/>
              <Match text={source(item().id,item().name)} term={r.query().trim()} multi={r.allWords()} source/>
            </View>
          )}
        </List>
      )}
    </View>
  );
}
