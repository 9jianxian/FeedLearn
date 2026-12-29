import { computed, List, signal, Text, View, type ListRef } from "nsh";
import { Icon } from "../../Art";
import { inlineRow as row, palette, small, Tip, focusRing } from "../../Ui";
import type { createReader } from "../../reader";
import { tr,local as t } from "../i18n";
import { Input } from "nsh/base";
import { showMenu } from "../ActionMenu";
import { noteTree, sourceTree, supportsOutline, type Folder, type Node } from "./outline";

type Reader = ReturnType<typeof createReader>;
type Row = {
  key: string; title: string; depth: number; branch: boolean; open: boolean;
  id?: number; count?: number; folder?: string; file?: string; source?:string;
};

export function createOutline(r: Reader) {
  let list: ListRef | undefined;
  const reveal = signal<number | undefined>(undefined);
  const expanded = signal("");
  const folded = signal(new Set<string>());
  const folders = signal(new Set<string>());
  const filtering=signal(false),query=signal(""),all=signal(false),closed=signal(new Set<string>());
  const progress=computed(()=>{
    const counts=new Map<string,[number,number]>();
    for(const c of r.cards()){
      if(c.rss||c.dismissed)continue;
      const parts=c.name.split("/");
      let path="";
      for(const part of parts){
        path=path?path+"/"+part:part;
        const count=counts.get(path)??[0,0];
        count[1]++;if(c.lastRead!==null)count[0]++;
        counts.set(path,count);
      }
    }
    return counts;
  });
  const root = computed(() => sourceTree(r.sources()));
  const name = computed(() => r.sources().some(s => s.name === expanded()) ? expanded() : "");
  const tree = computed(() => name() ? noteTree(r.cards(), name(), reveal()) : []);
  const rows = computed(() => {
    const result: Row[] = [];
    const q=query().trim().toLowerCase();
    const groups=new Map<string,ReturnType<typeof r.cards>>();
    if(all()||q) for(const card of r.cards()){
      if(card.rss)continue;
      if(!groups.has(card.name))groups.set(card.name,[]);
      groups.get(card.name)!.push(card);
    }
    const visit = (nodes: Node[], depth: number,source:string) => {
      for (const node of nodes) {
        const branch = node.children.length > 0;
        const open = branch && !folded().has(node.key);
        result.push({ key: node.key, id: node.id, title: node.title, depth, branch, open,source });
        if (open) visit(node.children, depth + 1,source);
      }
    };
    const visitFolder = (parent: Folder, depth: number) => {
      for (const folder of parent.children.values()) {
        const open = !!q || folders().has(folder.path);
        result.push({ key: "dir-" + folder.path, folder: folder.path, title: folder.title, depth, branch: true, open });
        if (open) visitFolder(folder, depth + 1);
      }
      for (const source of parent.files) {
        const open = q?true:all()?!closed().has(source.name):name() === source.name;
        result.push({ key: "doc-" + source.name, file: source.name,
          title: parent.path ? source.name.slice(parent.path.length + 1) : source.name, depth,
          count: source.count, branch: open || supportsOutline(source.name), open });
        if (open){
          if(q){
            for(const c of groups.get(source.name)??[])if(!c.dismissed && (c.title+" "+c.trail).toLowerCase().includes(q))
              result.push({key:"card-"+c.id,title:c.title,source:c.name,id:c.id,depth:depth+1,branch:false,open:false});
          }else visit(all()?noteTree(groups.get(source.name)??[],source.name,reveal()):tree(),depth+1,source.name);
        }
      }
    };
    visitFolder(root(), 0);
    if(q){
      const keep=new Set<string>();
      for(const item of result)if(item.source)keep.add(item.source);
      return result.filter(item=>item.source || (item.file&&(keep.has(item.file)||item.file.toLowerCase().includes(q))) || (item.folder&&item.folder.toLowerCase().includes(q)));
    }
    return result;
  });

  function toggle(item: Row) {
    if (item.folder) {
      const next = new Set(folders());
      if (item.open) next.delete(item.folder);
      else next.add(item.folder);
      folders.set(next);
      return;
    }
    if (item.file) {
      if(all()){
        const next=new Set(closed());
        if(item.open)next.add(item.file);else next.delete(item.file);
        closed.set(next);
      }
      reveal.set(undefined);
      const selected = r.mode() === "file" && r.source() === item.file;
      expanded.set(item.branch && (!item.open || !selected) ? item.file : "");
      folded.set(new Set());
      if (!selected) r.choose("file", item.file);
      if (expanded()) {
        const index = rows().findIndex(s => s.key === item.key);
        if (index >= 0) list?.scrollToIndex({ index, animated: false });
      }
      return;
    }
    const next = new Set(folded());
    if (item.open) next.add(item.key);
    else next.delete(item.key);
    folded.set(next);
  }

  function jump(item: Row) {
    if (item.id === undefined) return toggle(item);
    const detail = r.overlay() === "detail";
    const source=item.source??name();
    if(detail)r.jumpChapter({name:source,id:item.id});
    else r.choose("file", source, item.id, r.source() === source && r.sequential());
  }
  function locate() {
    query.set("");all.set(false);
    const card = r.current();
    if (!card || card.rss) return;
    reveal.set(card.dismissed ? card.id : undefined);
    const paths = new Set(folders());
    let parent = root();
    for (const part of card.name.split("/").slice(0, -1)) {
      const child = parent.children.get(part);
      if (!child) break;
      paths.add(child.path);
      parent = child;
    }
    folders.set(paths);
    expanded.set(card.name);
    // Reopen just the path to this card. Keep unrelated branches folded.
    const next = new Set(folded());
    function unfold(nodes: Node[]): boolean {
      for (const node of nodes) {
        if (node.id === card!.id) return true;
        if (unfold(node.children)) { next.delete(node.key); return true; }
      }
      return false;
    }
    unfold(tree());
    folded.set(next);
    // Wait for the virtual list to accept the expanded row count.
    setTimeout(() => {
      if (r.current()?.id !== card.id || name() !== card.name) return;
      const index = rows().findIndex(row => row.id === card.id);
      if (index >= 0) list?.scrollToIndex({index, animated: false, viewPosition: 0.5});
    }, 0);
  }
  const hasOpen = computed(() => rows().some(row => row.open));
  function expand(){
    const paths=new Set<string>();
    function visit(node:Folder){for(const child of node.children.values()){paths.add(child.path);visit(child);}}
    visit(root());query.set("");folders.set(paths);closed.set(new Set());folded.set(new Set());all.set(true);
  }
  function collapse(){query.set("");all.set(false);expanded.set("");reveal.set(undefined);folders.set(new Set());}
  function percent(path?:string){
    const pair=path&&progress().get(path);
    return pair?Math.floor(pair[0]*100/pair[1])+"%":"";
  }
  function menu(item:Row|undefined,at?:{x:number;y:number}){
    const source=item?.file??item?.folder;
    showMenu([
      !!item&&{group:"read",glyph:"book",label:tr("打开"),onSelect:()=>jump(item)},
      !!source&&{group:"read",glyph:"shuffle",label:t("在这里随机读","Shuffle this source"),onSelect:()=>r.readSet(r.cards().filter(c=>item?.folder?c.name.startsWith(source+"/"):c.name===source),true)},
      !!source&&{group:"manage",glyph:"stream",label:tr("管理这些卡片"),onSelect:()=>r.study.open("cards",source+(item?.folder?"/":""))},
      !item&&{group:"outline",glyph:"search",label:tr("筛选目录"),onSelect:()=>filtering.set(true)},
      !item&&{group:"outline",glyph:"locate",label:tr("定位当前卡片"),onSelect:locate},
      !item&&{group:"outline",glyph:"down",label:tr("全部展开"),onSelect:expand},
      !item&&{group:"outline",glyph:"up",label:tr("全部收起"),onSelect:collapse},
    ],at);
  }
  return { name, hasOpen, rows, jump, toggle, locate,percent,collapse,menu,query,filtering,bind: (node: ListRef | undefined) => { list = node; }};
}

export function SourceTree(p: { r: Reader; outline: ReturnType<typeof createOutline>; compact: () => boolean }) {
  const { r, outline, compact } = p;
  const progressKey=signal("");
  const current = (entry: Row) => entry.depth > 0 && entry.id !== undefined && r.current()?.id === entry.id;
  const active = (entry: Row) => entry.file
    ? r.mode() === "file" && r.source() === entry.file || r.current()?.name === entry.file
    : current(entry);
  function press(entry: Row) {
    outline.jump(entry);
  }
  return (
    <View style={{flex:1}}>
    {outline.filtering()?<View style={{...row,gap:3}}>
      <Input autoFocus testID="tree-filter" value={outline.query()} placeholder={tr("筛选目录")} onChange={e=>outline.query.set(e.value)}
        style={{flex:1,height:32,paddingHorizontal:6,backgroundColor:palette().surface,color:palette().ink,borderRadius:5}}/>
      <View role="button" testID="tree-clear" onPress={()=>{outline.query.set("");outline.filtering.set(false);}} style={{padding:5,cursor:"pointer"}}><Icon name="close" color={palette().body} size={16}/></View>
    </View>:null}
    <List testID="source-list" ref={node => outline.bind(node)} style={{ flex: 1 }}
      each={outline.rows()} estimatedItemSize={compact() ? 32 : 36}>
      {(item, i) => (
        <View style={{ ...row, height: compact() ? 32 : 36, borderRadius: 6,
          paddingLeft: 4 + Math.min(item().depth, 6) * (compact() ? 8 : 12),
          paddingRight: 4, gap: 2, backgroundColor: current(item()) ? palette().tint : palette().side }}>
          {i()>0&&!current(item())?<View style={{position:"absolute",top:0,left:8+Math.min(item().depth,6)*(compact()?8:12),right:4,height:1,backgroundColor:palette().line}}/>:null}
          {current(item()) || (active(item()) && !item().open) ?
            <View testID={current(item())?"toc-current-item":"source-current"} style={{position:"absolute",left:0,width:2,height:20,borderRadius:1,backgroundColor:palette().accent}}/> : null}
          {item().branch && !item().file && !item().folder ? (
            <View role="button" testID={"toc-toggle-" + i()} accessibilityLabel={item().open ? tr("收起章节") : tr("展开章节")}
              style={{ width: 20, height: 30,borderRadius:6, alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              onPress={() => outline.toggle(item())} hoverStyle={{ backgroundColor: palette().control }}>
              <Icon name={item().open ? "down" : "right"} size={14} color={palette().muted} />
            </View>
          ) : null}
          <View testID={(item().folder ? "dir-" : item().file ? "source-" : "toc-") + i()} role="button"
            onMouseEnter={()=>progressKey.set(item().key)} onMouseLeave={()=>progressKey.set("")}
            onFocusIn={()=>progressKey.set(item().key)} onFocusOut={()=>progressKey.set("")}
            onContextMenu={e=>outline.menu(item(),e.pagePosition)}
            focusVisibleStyle={focusRing()} accessibilityState={{selected:active(item())}}
            accessibilityLabel={item().file || item().folder || item().title} onPress={() => press(item())}
            tooltip={<Tip label={item().file || item().folder || item().title}/>}
            style={{ ...row, flex: 1, height: "100%", cursor: "pointer", gap: 6,paddingRight:4,borderRadius: 6 }}
            hoverStyle={{ backgroundColor: palette().control }}>
            {item().folder || item().file ? (
              <Icon name={!item().branch ? "file" : item().open ? "down" : "right"} color={palette().faint} size={14} />
            ) : !item().branch ? (
              <View style={{ width: 2, height: 16, marginHorizontal: 9, borderRadius: 1,
                backgroundColor: palette().line }} />
            ) : null}
            {item().folder ? <Icon name="folder" size={16} color={palette().faint} /> : null}
            <Text style={{ flex: 1, numberOfLines: 1, fontSize: compact() ? 12 : 13,
              fontWeight: active(item()) ? "600" : "400",
              color: active(item()) ? palette().accent : palette().body }}>
              {item().title}
            </Text>
            {progressKey()===item().key&&outline.percent(item().file||item().folder)&&outline.percent(item().file||item().folder)!=="0%"?<Text style={{...small(),fontSize:12,fontVariant:"tabular-nums"}}>{outline.percent(item().file||item().folder)}</Text>:null}
          </View>
        </View>
      )}
    </List>
    </View>
  );
}
