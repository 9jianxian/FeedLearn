import { TaskButton,TaskToast,type Tasks } from "./Tasks";
import { batch, Image, Scroll, Text, View, windowSize, fontScale } from "nsh";
import { Icon,logo,type Glyph } from "../Art";
import { IconButton, row, palette, Tip } from "../Ui";
import { tr } from "./i18n";
import type { createReader } from "../reader";

type Reader=ReturnType<typeof createReader>;
export type Entry={id:string;title:string;icon:Glyph;active:boolean;go:()=>void};
export function Workspace(p:{group:string;title:string;entries:Entry[];back:()=>void;study?:boolean;tasks:Tasks;children?:ReturnType<typeof View>}){
  const small=()=>windowSize().width<850;
  const inset=()=>small()?14:windowSize().width<990?22:34;
  return <View testID="workspace" style={{flex:1,flexDirection:"row",backgroundColor:palette().surface,cursor:"default"}}>
    <View style={{width:small()?132:fontScale()>1.2?188:204,paddingHorizontal:small()?7:12,backgroundColor:palette().side,borderRightWidth:1,borderColor:palette().line}}>
      <View style={{...row,height:small()?46:62,paddingLeft:small()?3:10}}>
        <Image src={logo} style={{width:small()?20:26,height:small()?20:26}}/>
        <Text style={{color:palette().ink,fontWeight:"700",fontSize:small()?15:19}}>FeedLearn</Text>
      </View>
      <Text style={{color:palette().ink,fontWeight:"600",fontSize:small()?14:16,marginLeft:10,marginTop:small()?4:18,marginBottom:10}}>{p.group}</Text>
      <Scroll style={{flex:1}}>
        {p.entries.map(item=><View testID={item.id} role="button" accessibilityLabel={item.title} tooltip={<Tip label={item.title}/>}
          onPress={item.go} hoverStyle={{backgroundColor:palette().hover}} style={{...row,gap:small()?6:11,paddingHorizontal:small()?6:11,
          height:small()?35:41,marginBottom:3,borderRadius:6,cursor:"pointer",backgroundColor:item.active?palette().tint:palette().side}}>
          <Icon name={item.icon} size={small()?15:18} color={item.active?palette().accent:palette().body}/>
          <Text style={{flex:1,numberOfLines:1,fontSize:small()?13:14,fontWeight:item.active?"600":"400",color:item.active?palette().accent:palette().body}}>{item.title}</Text>
        </View>)}
      </Scroll>
    </View>
    <View style={{flex:1}}>
      <View style={{...row,paddingHorizontal:small()?8:18,height:small()?43:54,borderBottomWidth:1,borderColor:palette().line}}>
        <IconButton id={p.study?"study-close":"close"} icon="back" label={tr("返回卡片")+" · Esc"} press={p.back}/>
        <Text style={{fontSize:13,color:palette().muted}}>{p.group}</Text>
        <Icon name="right" size={14} color={palette().muted}/>
        <Text style={{fontSize:13,color:palette().body,numberOfLines:1,flex:1}}>{p.title}</Text>
        <TaskButton tasks={p.tasks} workspace/>
      </View>
      <View style={{flex:1,width:"100%",alignSelf:"center",maxWidth:1080,paddingHorizontal:inset(),paddingVertical:small()?10:22,gap:small()?9:17}}>
        <Text style={{fontSize:small()?19:25,fontWeight:"700",numberOfLines:1,color:palette().ink}}>{p.title}</Text>
        {p.children}
      </View>
    </View>
    <TaskToast tasks={p.tasks}/>
  </View>;
}

export function libraryEntries(r:Reader,study=false):Entry[]{
  const s=r.study;
  function go(run:()=>void){
    // Commit the route change together. The shared dialog stays mounted.
    batch(()=>{
      if(study)s.close();
      if(r.overlay())r.close();
      run();
    });
  }
  const source=(id:string,title:string,icon:Glyph,run:()=>void):Entry=>({
    id:"library-"+id,title,icon,active:!study&&r.overlay()===id,go:()=>{if(study||r.overlay()!==id)go(run);}
  });
  const tab=(id:ReturnType<typeof s.tab>,title:string,icon:Glyph):Entry=>({
    id:"study-"+id,title,icon,active:study&&s.tab()===id,go:()=>{if(study){if(s.tab()!==id)s.show(id);}else go(()=>s.open(id));}
  });
  return [
    source("notes",tr("笔记管理"),"library",r.notes.open),
    source("folder",tr("文件夹管理"),"folder",r.folder.open),
    source("feeds",tr("订阅管理"),"rss",r.feeds.open),
    source("archive",tr("归档卡片"),"archive",()=>r.openArchives()),
    tab("cards",tr("卡片管理"),"stream"),tab("labels",tr("标签与收藏夹"),"bookmark"),
    tab("marks",tr("高亮与批注"),"edit"),tab("stats",tr("阅读统计"),"chart"),
    source("transfer",tr("备份与迁移"),"backup",r.transfer.open)
  ];
}
