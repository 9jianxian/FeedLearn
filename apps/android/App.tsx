import { cleanup, colorScheme, Image, mount, safeArea, Scroll, signal, Text, untracked, View } from "nsh";
import { BackHandler } from "nsh/mobile";
import { TextView } from "nsh/base";
import { Icon, type Glyph } from "../shared/Art";
import { createReader, type Reader, type Tab } from "./reader";
import logo from "./icon.svg";

const light={bg:"#ffffff",ink:"#16231f",muted:"#53675e",line:"#e1e9e5",accent:"#006949",tint:"#def4e9",panel:"#f3f7f5",error:"#ad3028"};
const dark={bg:"#121b19",ink:"#eff7f3",muted:"#abc1b8",line:"#30433c",accent:"#79dfb4",tint:"#193f32",panel:"#1c2925",error:"#ffaaa2"};
const c=()=>colorScheme()==="dark"?dark:light;
const row={flexDirection:"row",alignItems:"center"} as const;
const center={justifyContent:"center",alignItems:"center"} as const;
const title=()=>({fontSize:25,fontWeight:"700",lineHeight:34,color:c().ink} as const);
const hint=()=>({fontSize:14,lineHeight:21,color:c().muted});
const strip=()=>({...row,paddingHorizontal:12,minHeight:58,borderTopWidth:1,borderColor:c().line});
type Props={r:Reader};
const tabs:[Tab,Glyph,string][]=[["read","book","阅读"],["review","review","回顾"],["library","library","知识库"],["settings","settings","设置"]];

function Action(p:{id:string;label:string;icon?:Glyph;active?:boolean;primary?:boolean;disabled?:boolean;press:()=>void}){
  return <View testID={p.id} accessibilityLabel={p.label} role="button" onPress={()=>{if(!p.disabled)p.press();}}
    style={{...center,minWidth:48,minHeight:48,opacity:p.disabled?0.35:1}}>
    <View style={{...center,minHeight:39,paddingHorizontal:p.icon?10:14,borderRadius:12,
      backgroundColor:p.primary?"#006949":p.active?c().tint:"transparent"}}>
      {p.icon?<Icon name={p.icon} size={22} color={p.active?c().accent:c().ink}/>:
        <Text style={{fontSize:15,fontWeight:"600",color:p.primary?"#ffffff":c().accent}}>{p.label}</Text>}
    </View>
  </View>;
}

function Body(p:{r:Reader;text:string;plain?:boolean}){
  const style=()=>({fontSize:p.r.size(),lineHeight:Math.round(p.r.size()*1.67),color:c().ink});
  return p.plain?<Text style={{...style(),userSelect:"text"}}>{p.text}</Text>:
    <TextView markdown={p.text} selectable options={{images:false,links:false,html:false,math:true}} links="report"
      styles={{root:style(),paragraph:{marginBottom:12},listItem:{marginBottom:5},heading:{marginVertical:10,color:c().ink},
        blockquote:{padding:12,borderLeftWidth:3,borderLeftColor:c().accent,backgroundColor:c().panel}}}/>;
}

function Bottom(props:Props){
  const r=props.r;
  return <View style={{...strip,paddingHorizontal:4,paddingVertical:5}}>
    {tabs.map(([id,icon,label])=><View testID={"tab-"+id} role="button" accessibilityLabel={label}
      onPress={()=>r.navigate(id)} style={{...center,flex:1,minHeight:56,gap:3}}>
      <View style={{...center,width:60,height:32,borderRadius:18,backgroundColor:r.tab()===id?c().tint:"transparent"}}>
        <Icon name={icon} size={21} color={r.tab()===id?c().accent:c().muted}/>
      </View>
      <Text style={{fontSize:13,fontWeight:r.tab()===id?"600":"400",color:r.tab()===id?c().accent:c().muted}}>{label}</Text>
    </View>)}
  </View>;
}

function Header(props:Props){
  const r=props.r;
  const name=()=>({main:{read:"FeedLearn",review:"今日回顾",library:"知识库",settings:"设置"}[r.tab()],
    preview:"导入预览",full:r.current()?.name,source:"卡片来源",chapters:r.document()})[r.page()];
  return <View style={{...row,minHeight:58,paddingLeft:r.page()==="main"?18:2,paddingRight:8,gap:6}}>
    {r.page()!=="main"?<Action id="back" icon="back" label="返回" press={r.back}/>:r.tab()==="read"?
      <Image src={logo} style={{width:29,height:29,marginRight:3}}/>:null}
    <Text style={{flex:1,fontSize:r.page()==="main"?23:17,fontWeight:"700",color:c().ink,numberOfLines:1}}>{name()}</Text>
    {r.page()==="main"&&(r.tab()==="read"||r.tab()==="library")?
      <Action id="import" icon="import" label="导入笔记" disabled={r.busy()} press={()=>void r.pick()}/>:null}
    {r.page()==="full"?<Action id="font" label={"Aa "+r.size()} press={()=>r.font(r.size()>=21?15:r.size()+2)}/>:null}
  </View>;
}

function Reading(props:Props){
  const r=props.r;
  const filters=[["all","全部"],["favorite","收藏"],["later","稍后阅读"]] as const;
  return <View style={{flex:1}}>
    <View style={{...row,paddingHorizontal:10,borderBottomWidth:1,borderColor:c().line}}>
      {filters.map(([id,label])=><View role="button" testID={"filter-"+id} onPress={()=>r.choose(id)}
        style={{...center,minHeight:48,paddingHorizontal:13,borderBottomWidth:3,borderColor:!r.scope()&&r.filter()===id?c().accent:"transparent"}}>
        <Text style={{fontSize:16,fontWeight:"600",color:!r.scope()&&r.filter()===id?c().accent:c().muted}}>{label}</Text>
      </View>)}
      <View style={{flex:1}}/>
      {r.scope()?<Action id="sequence" label="本篇" active press={()=>r.chapters(r.scope())}/>:null}
    </View>
    {r.current()?<View style={{flex:1}}>
      <View style={{flex:1,paddingHorizontal:20,overflow:"hidden"}}>
        <View testID="source" role="button" onPress={r.source} style={{...row,gap:7,minHeight:51}}>
          <Icon name="book" color={c().accent} size={17}/>
          <Text style={{flex:1,fontSize:14,color:c().accent,numberOfLines:1}}>{r.current().name.split(/[\\/]/).pop()}</Text>
          <Icon name="right" color={c().muted} size={15}/>
        </View>
        <Text style={{...title(),numberOfLines:2,marginBottom:13}}>{r.current().title}</Text>
        <View testID="excerpt" onPress={r.open} style={{flex:1,overflow:"hidden"}}>
          <Body r={r} text={r.content()} plain={/\.txt$/i.test(r.current().name)}/>
        </View>
      </View>
      <View style={{...row,paddingHorizontal:7}}>
        <Action id="detail" label="阅读全文  →" press={r.open}/>
      </View>
      <View style={strip()}>
        <Action id="favorite" label={r.current().favorite?"取消收藏":"收藏"} icon="bookmark" active={r.current().favorite} press={()=>r.toggle("favorite")}/>
        <Action id="later" label={r.current().later?"移出稍后阅读":"稍后阅读"} icon="clock" active={r.current().later} press={()=>r.toggle("later")}/>
        <Text style={{...hint(),flex:1,textAlign:"center"}}>{(r.index()+1)+" / "+r.list().length}</Text>
        <Action id="prev" icon="back" label="上一张" disabled={r.index()<=0} press={()=>r.move(-1)}/>
        <Action id="next" primary label="下一张" disabled={r.index()+1>=r.list().length} press={()=>r.move(1)}/>
      </View>
    </View>:<View style={{...center,flex:1,gap:12}}>
      <Icon name="book" size={42} color={c().muted}/>
      <Text style={hint()}>这里还没有卡片</Text>
      <Action id="all" label="查看全部" press={()=>r.choose("all")}/>
    </View>}
  </View>;
}

function Full(props:Props){
  const r=props.r;
  return <View style={{flex:1}}>
    <Scroll testID="full" style={{flex:1}} contentOffset={{y:r.position.y()}}
      scrollEventThrottle={100} onScroll={e=>r.position.scroll(e.offset.y)}>
      <View style={{padding:20,gap:16}}>
        <Text style={title()}>{r.current().title}</Text>
        <Body r={r} text={r.content()} plain={/\.txt$/i.test(r.current().name)}/>
      </View>
    </Scroll>
    <View style={strip()}>
      <Action id="return-card" label="返回卡片" press={r.back}/>
      <View style={{flex:1}}/>
      {r.filter()!=="favorite"?<Action id="full-favorite" label={r.current().favorite?"已收藏":"收藏"}
        active={r.current().favorite} press={()=>r.toggle("favorite")}/>:null}
    </View>
  </View>;
}

function Line(p:{id:string;title:string;sub?:string;icon:Glyph;press:()=>void}){
  return <View role="button" testID={p.id} onPress={p.press}
    style={{...row,gap:12,paddingVertical:13,minHeight:60,borderBottomWidth:1,borderColor:c().line}}>
    <Icon name={p.icon} size={21} color={c().accent}/>
    <View style={{flex:1,gap:3}}>
      <Text style={{fontSize:17,lineHeight:24,fontWeight:"500",numberOfLines:2,color:c().ink}}>{p.title}</Text>
      {p.sub?<Text style={{...hint(),numberOfLines:1}}>{p.sub}</Text>:null}
    </View>
    <Icon name="right" color={c().muted} size={16}/>
  </View>;
}

function Notes(props:Props){
  const r=props.r;
  return <Scroll style={{flex:1}}><View style={{paddingHorizontal:20,paddingVertical:12}}>
    <Text style={hint()}>{"笔记  ·  "+r.docs().size+" 份"}</Text>
    {Array.from(r.docs()).map(([name,items],i)=>
      <Line id={"doc-"+i} icon="file" title={name} sub={items.length+" 张卡片"} press={()=>r.chapters(name)}/>)}
    <Text style={{...hint(),marginTop:28}}>快捷筛选</Text>
    <Line id="saved" icon="bookmark" title="我的收藏" press={()=>r.choose("favorite")}/>
    <Line id="later-list" icon="clock" title="稍后阅读" press={()=>r.choose("later")}/>
  </View></Scroll>;
}

function Sections(props:Props){
  const r=props.r;
  const limit=signal(60);
  const entries=()=>r.docs().get(r.document())??[];
  return <Scroll style={{flex:1}}><View style={{paddingHorizontal:20}}>
    {entries().slice(0,limit()).map((card,i)=><Line id={"chapter-"+i} icon={r.current()?.id===card.id?"locate":"book"}
      title={card.title} sub={card.trail} press={()=>r.jump(card)}/>)}
    {entries().length>limit()?<Action id="more" label="更多章节" press={()=>limit.set(limit()+60)}/>:null}
  </View></Scroll>;
}

function Preview(props:Props){
  const r=props.r;
  const plan=r.draft()!;
  const blocked=plan.counts.toArchive>0||plan.counts.conflicts>0;
  return <View style={{flex:1,paddingHorizontal:20,gap:10}}>
    <Text style={{...title(),fontSize:21,numberOfLines:2}}>{plan.name}</Text>
    <Text style={hint()}>{plan.titles.length+" 张卡片 · 新增 "+plan.counts.added+" · 修改 "+plan.counts.modified+" · 不变 "+plan.counts.unchanged}</Text>
    <Scroll style={{flex:1}}>
      {plan.titles.slice(0,60).map((t,i)=><Text style={{fontSize:16,color:c().ink,lineHeight:25,marginVertical:8}}>{(i+1)+".  "+t}</Text>)}
      {plan.titles.length>60?<Text style={hint()}>仅预览前 60 个标题，确认后导入全部。</Text>:null}
    </Scroll>
    {blocked?<Text style={{...hint(),color:c().error}}>同名更新涉及归档或匹配冲突，已保留旧卡。请改名后另行导入。</Text>:null}
    <View style={{...strip(),paddingHorizontal:0}}>
      <Action id="cancel" label="取消" press={r.back}/><View style={{flex:1}}/>
      {!blocked?<Action id="confirm" primary label="确认导入" press={r.confirm}/>:null}
    </View>
  </View>;
}

function Review(props:Props){
  const r=props.r;
  return <View style={{flex:1,paddingHorizontal:20,gap:14}}>
    <Text style={hint()}>{"本轮已完成 "+r.step()+" / "+r.reviewIds().length}</Text>
    <View style={{height:5,backgroundColor:c().panel,borderRadius:3}}>
      <View style={{height:5,borderRadius:3,backgroundColor:c().accent,width:(100*r.step()/Math.max(1,r.reviewIds().length))+"%" as `${number}%`}}/>
    </View>
    {r.question()?<View style={{flex:1,gap:16}}>
      <Text style={{...title(),marginTop:10,numberOfLines:3}}>{r.question()!.title}</Text>
      {r.answer()===null?<View style={{...center,flex:1,gap:18}}>
        <Icon name="review" color={c().accent} size={42}/>
        <Text style={hint()}>先回想一下，再对照原文。</Text>
        <Action id="reveal" primary label="显示内容" press={r.reveal}/>
      </View>:<View style={{flex:1}}>
        <Scroll style={{flex:1}}><Body r={r} text={r.answer()!} plain={/\.txt$/i.test(r.question()!.name)}/></Scroll>
        <View style={{...strip(),justifyContent:"space-between",paddingHorizontal:0}}>
          {["忘记了","有印象","已掌握"].map((label,i)=><Action id={"rate-"+i} label={label} primary={i===2} press={()=>r.rate(i)}/>)}
        </View>
      </View>}
    </View>:<View style={{...center,flex:1,gap:12}}>
      <Text style={title()}>本轮回顾已完成</Text>
      <Action id="again" label="再来一轮" press={r.restart}/>
    </View>}
  </View>;
}

function Settings(props:Props){
  const r=props.r;
  return <Scroll style={{flex:1}}><View style={{padding:20,gap:18}}>
    <Text style={hint()}>正文字号</Text>
    <View style={{...row,justifyContent:"space-between"}}>
      {[15,17,19,21].map(n=><Action id={"font-"+n} label={String(n)} active={r.size()===n} press={()=>r.font(n)}/>)}
    </View>
    <View style={{padding:16,borderRadius:12,backgroundColor:c().panel}}>
      <Body r={r} text="阅读让零散的知识彼此连接。"/>
    </View>
    <Text style={hint()}>外观跟随系统深浅色。点击右上角导入 UTF-8 编码的 Markdown 或 TXT 笔记，单个文件最多 5 MiB。此版本仅读取文字，不加载外部图片。</Text>
    <Text style={hint()}>笔记和学习进度保存在应用私有目录。卸载应用或清除应用数据会丢失本机记录，请保留笔记原件。</Text>
    <Text style={hint()}>FeedLearn  ·  Android 0.15.0</Text>
  </View></Scroll>;
}

mount(()=>{
  const r=untracked(createReader);
  BackHandler.on("press",r.back);
  cleanup(r.position.flush);
  return <View style={{flex:1,backgroundColor:c().bg,paddingTop:safeArea().top,paddingBottom:safeArea().bottom,
    paddingLeft:safeArea().left,paddingRight:safeArea().right,alignItems:"center"}}>
    <View style={{flex:1,width:"100%",maxWidth:720}}>
      {r.ready()?<Header r={r}/>:null}
      {r.error()||r.busy()?<View style={{...row,paddingHorizontal:15,paddingVertical:10,backgroundColor:c().panel}}>
        <Text style={{...hint(),color:r.error()?c().error:c().muted,flex:1}}>{r.error()||"正在读取笔记…"}</Text>
        {r.error()?<Action id="dismiss" label={r.ready()?"知道了":"重试"} press={()=>r.ready()?r.error.set(""):r.start()}/>:null}
      </View>:null}
      {!r.ready()?null:r.page()==="preview"?<Preview r={r}/>:r.page()==="full"?<Full r={r}/>:
      r.page()==="source"?<View style={{padding:20,flex:1,gap:15}}>
        <Text style={title()}>{r.current().name}</Text>
        <Text style={hint()}>{r.current().trail}</Text>
        <Text style={{fontSize:18,color:c().ink}}>{r.current().title}</Text>
        <Action id="to-chapters" label="查看本篇目录" press={()=>r.chapters(r.current().name)}/>
      </View>:r.page()==="chapters"?<Sections r={r}/>:r.tab()==="read"?<Reading r={r}/>:
      r.tab()==="review"?<Review r={r}/>:r.tab()==="library"?<Notes r={r}/>:<Settings r={r}/>}
      {r.ready()&&r.page()==="main"?<Bottom r={r}/>:null}
    </View>
  </View>;
});
