import { TaskButton,TaskToast,type Tasks } from "./Tasks";
import { Image, Scroll, Text, View, windowSize, fontScale } from "nsh";
import logo from "../icon.svg";
import { Icon } from "../Art";
import { IconButton, row, palette, Tip, feedback, focusRing } from "../Ui";
import { tr } from "./i18n";
import type { Entry } from "./LibraryEntries";
export { libraryEntries,type Entry } from "./LibraryEntries";
export function Workspace(p:{group:string;title:string;entries:Entry[];back:()=>void;study?:boolean;tasks:Tasks;children?:ReturnType<typeof View>}){
  const small=()=>windowSize().width<850;
  const inset=()=>small()?16:windowSize().width<990?24:32;
  return <View testID="workspace" style={{flex:1,flexDirection:"row",backgroundColor:palette().surface,cursor:"default"}}>
    <View style={{width:small()?132:fontScale()>1.2?188:216,paddingHorizontal:small()?8:12,backgroundColor:palette().side,borderRightWidth:1,borderColor:palette().line}}>
      <View style={{...row,height:small()?48:64,paddingLeft:small()?4:12}}>
        <Image src={logo} style={{width:small()?20:28,height:small()?20:28}}/>
        <Text style={{color:palette().ink,fontWeight:"600",fontSize:small()?15:18}}>FeedLearn</Text>
      </View>
      <Text style={{color:palette().muted,fontWeight:"500",fontSize:13,marginLeft:small()?8:12,marginTop:small()?4:16,marginBottom:8}}>{p.group}</Text>
      <Scroll style={{flex:1}}>
        {p.entries.map(item=><View testID={item.id} role="button" accessibilityLabel={item.title} tooltip={<Tip label={item.title}/>}
          onPress={item.go} accessibilityState={{selected:item.active}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().hover}} style={{...row,...feedback,gap:8,paddingHorizontal:small()?8:12,
          height:small()?32:36,marginBottom:4,borderRadius:8,cursor:"pointer",backgroundColor:item.active?palette().tint:palette().side}}>
          <Icon name={item.icon} size={small()?16:18} color={item.active?palette().accent:palette().body}/>
          <Text style={{flex:1,numberOfLines:1,fontSize:small()?13:14,fontWeight:item.active?"600":"400",color:item.active?palette().accent:palette().body}}>{item.title}</Text>
        </View>)}
      </Scroll>
    </View>
    <View style={{flex:1}}>
      <View style={{...row,paddingHorizontal:small()?8:20,height:small()?44:56,borderBottomWidth:1,borderColor:palette().line}}>
        <IconButton id={p.study?"study-close":"close"} icon="back" label={tr("返回卡片")+" · Esc"} press={p.back}/>
        <Text style={{fontSize:13,color:palette().muted}}>{p.group}</Text>
        <Icon name="right" size={14} color={palette().muted}/>
        <Text style={{fontSize:13,color:palette().body,numberOfLines:1,flex:1}}>{p.title}</Text>
        <TaskButton tasks={p.tasks} workspace/>
      </View>
      <View style={{flex:1,width:"100%",alignSelf:"center",maxWidth:1080,paddingHorizontal:inset(),paddingVertical:small()?12:24,gap:small()?8:16}}>
        <Text style={{fontSize:small()?20:24,fontWeight:"700",numberOfLines:1,color:palette().ink}}>{p.title}</Text>
        {p.children}
      </View>
    </View>
    <TaskToast tasks={p.tasks}/>
  </View>;
}
