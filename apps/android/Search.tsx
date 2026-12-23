import {List,Text,View} from "nsh";
import {Input} from "nsh/base";
import {palette as c,small} from "../desktop/Ui";
import {tr} from "../desktop/features/i18n";
import {Icon} from "../shared/Art";
import {Action,center,Line,row,Tray} from "./MobileUi";
import {t,type Props} from "./reader";

function Match(p:{text:string;term:string;titleSize?:number;source?:boolean}){
  const start=()=>p.text.toLowerCase().indexOf(p.term.toLowerCase());
  const offset=()=>Math.max(0,start()-12);
  const end=()=>start()+p.term.length;
  return <Text style={{...small(),numberOfLines:1,
    ...(p.titleSize?{fontSize:p.titleSize,fontWeight:"600" as const,color:c().ink}:
      p.source?{fontSize:13,color:c().accent}:{})}}>
    {start()<0||!p.term?p.text:(offset()?"…":"")+p.text.slice(offset(),start())}
    {start()>=0&&p.term?<Text style={{color:c().accent,backgroundColor:c().tint,fontWeight:"600"}}>{p.text.slice(start(),end())}</Text>:null}
    {start()>=0&&p.term?p.text.slice(end()):""}
  </Text>;
}

export function Search(props:Props){
  const p=props.p,r=p.r;
  function source(id:number,name:string){
    const term=r.query().trim().toLowerCase();
    if(!term||name.toLowerCase().includes(term))return name;
    const trail=r.study.byId().get(id)?.trail;
    return trail?.toLowerCase().includes(term)?name+" / "+trail:name;
  }
  const scopes=()=>[["",tr("全部")],["notes",tr("本地笔记")],["rss",tr("订阅文章")],["favorite",tr("我的收藏")],
    ...(r.current()?[["file:"+r.current()!.name,tr("当前来源")]]:[])];
  const page=()=>r.page()?.page??0,pages=()=>r.page()?.pages??0;
  return <View style={{flex:1,gap:8}}>
    <View style={{...row,backgroundColor:c().control,borderRadius:8}}>
      <Input testID="query" autoFocus value={r.query()} onChange={e=>r.setQuery(e.value)}
        placeholder={tr("搜索标题、来源、章节路径和完整正文")}
        style={{height:48,flex:1,paddingHorizontal:12,fontSize:16,color:c().ink}}/>
      {r.query()?<Action id="search-clear" icon="close" label={tr("清除筛选")} press={()=>r.setQuery("")}/>:null}
    </View>
    <View style={{...row,justifyContent:"space-between"}}>
      <View testID="search-range" role="button" onPress={()=>p.sheet.set("search")} style={{...row,minHeight:44,gap:4}}>
        <Text style={{color:c().ink,fontSize:16,fontWeight:"600"}}>{scopes().find(([id])=>id===r.scope())?.[1]??tr("全部")}</Text>
        <Icon name="down" color={c().muted} size={16}/>
      </View>
      <Text style={{...small(),fontVariant:"tabular-nums",flexShrink:1}}>{r.searching()?tr("正在搜索…"):(r.page()?.total??0)+tr(" 张匹配的卡片")}</Text>
    </View>
    <Tray p={p} kind="search" title={t("搜索范围","Search in")}>
      {scopes().map(([key,label])=><Line id={"scope-search-"+key.split(":")[0]} icon={key==="favorite"?"bookmark":key==="rss"?"rss":"book"}
        label={label} choice active={r.scope()===key} press={()=>{p.closeSheet();r.filterSource(key);}}/>)}
    </Tray>
    {!r.searching()&&!r.results().length?<View style={{flex:1,...center,gap:12}}>
      <Text style={small()}>{tr("试试更短的关键词，或到归档中查找")}</Text>
      {r.archiveCount()?<Action id="search-archives" label={tr("查看归档")} press={()=>{
        const q=r.query();r.close();r.openArchives();r.archiveQuery.set(q);
      }}/>:null}
    </View>:<List style={{flex:1}} each={r.searching()?[]:r.results()} estimatedItemSize={96}>
      {item=><View testID={"hit-"+item().id} role="button" onPress={()=>r.choose("file",item().name,item().id)}
        pressedStyle={{backgroundColor:c().hover}}
        style={{height:96,gap:4,justifyContent:"center",borderBottomWidth:1,borderColor:c().line}}>
        <Match text={item().title} term={r.query().trim()} titleSize={16}/>
        <Match text={item().summary.replace(/\s+/g," ")} term={r.query().trim()}/>
        <Match text={source(item().id,item().name)} term={r.query().trim()} source/>
      </View>}
    </List>}
    {pages()>1?<View style={{...row,justifyContent:"space-between"}}>
      <Action id="search-prev" icon="back" label={tr("上一页")} disabled={!page()} press={()=>r.turnPage(-1)}/>
      <Text style={small()}>{page()+1+" / "+pages()}</Text>
      <Action id="search-next" icon="arrow" label={tr("下一页")} disabled={page()+1>=pages()} press={()=>r.turnPage(1)}/>
    </View>:null}
  </View>;
}
