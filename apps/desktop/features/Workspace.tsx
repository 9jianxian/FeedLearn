import {TaskButton,TaskToast,type Tasks} from "./Tasks";
import {computed,signal,Image,Scroll,Text,View,windowSize,fontScale} from "nsh";
import {Input} from "nsh/base";
import logo from "../icon.svg";
import {Icon} from "../Art";
import {clickable,IconButton,row,palette as c,HintView,feedback,focusRing} from "../Ui";
import {tr,local as t} from "./i18n";
import {catalog,matchesSetting} from "./settings/catalog";
import type {DeviceSettings} from "./settings/device";
import type {Entry} from "./LibraryEntries";
export {libraryEntries,type Entry} from "./LibraryEntries";

export function Workspace(p:{device:DeviceSettings;settings?:boolean;group:string;title:string;entries:Entry[];back:()=>void;study?:boolean;tasks:Tasks;children?:ReturnType<typeof View>}){
  const small=()=>windowSize().width<850||windowSize().height<610;
  const shortLibrary=()=>!p.settings&&(windowSize().height<630||windowSize().height<720&&fontScale()>1.15);
  const dense=()=>!p.settings&&windowSize().height<520;
  const rail=()=>p.device.value().rail===true;
  const inset=()=>small()?16:windowSize().width<990?24:32;
  const query=signal("");
  const active=computed(()=>p.entries.find(e=>e.active));
  const entries=computed(()=>{
    if(!p.settings||!query().trim()||rail())return p.entries;
    const ids=catalog().filter(page=>matchesSetting(page,query())).map(page=>"settings-"+page.id);
    return p.entries.filter(item=>ids.includes(item.id));
  });
  return <View testID="workspace" style={{flex:1,flexDirection:"row",backgroundColor:c().surface,cursor:"default"}}>
    <View style={{width:rail()?60:small()?146:fontScale()>1.2?192:216,paddingHorizontal:rail()||small()?8:12,backgroundColor:c().side,borderRightWidth:1,borderColor:c().line}}>
      <View style={{...row,height:small()?48:60,paddingLeft:rail()?0:small()?4:10,justifyContent:rail()?"center":"flex-start"}}>
        <Image src={logo} style={{width:small()?20:26,height:small()?20:26}}/>
        {!rail()?<Text style={{color:c().ink,fontWeight:"600",fontSize:small()?15:18}}>FeedLearn</Text>:null}
      </View>
      {p.settings&&!rail()?<Input testID="find-settings" value={query()} onChange={e=>query.set(e.value)}
        placeholder={t("搜索设置","Find settings")} style={{fontSize:13,height:36,color:c().ink,backgroundColor:c().surface,borderWidth:1,borderColor:c().line,borderRadius:6,paddingHorizontal:12,marginBottom:16}}/>:null}
      <Scroll style={{flex:1}}>
        {entries().map((item,i)=><View>
          {p.settings&&!query().trim()&&(item.id==="settings-space"||item.id==="settings-keys")?
            <View style={{height:1,marginHorizontal:8,marginVertical:small()?4:8,backgroundColor:c().line}}/>:null}
          {!p.settings&&(item.id==="library-notes"||item.id==="study-cards"||item.id==="study-marks")?rail()||dense()?<View style={{height:1,marginVertical:dense()?3:6,backgroundColor:c().border}}/>:
            <Text style={{color:c().muted,fontWeight:"500",fontSize:12,marginLeft:10,marginTop:shortLibrary()?4:i?16:4,marginBottom:shortLibrary()?3:8}}>{item.id==="study-marks"?t("阅读记录","Reading"):item.id==="study-cards"?t("内容整理","Organize"):t("资料来源","Sources")}</Text>:null}
          <HintView testID={item.id} role="button" accessibilityLabel={item.title} hint={item.title}
            onPress={()=>{query.set("");item.go();}} accessibilityState={{selected:item.active}} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:c().hover}}
            style={{...row,...feedback,gap:12,paddingHorizontal:small()?8:12,justifyContent:rail()?"center":"flex-start",
              height:dense()?27:shortLibrary()?29:36,marginBottom:shortLibrary()?1:small()?2:4,borderRadius:6,...clickable,backgroundColor:item.active?c().tint:c().side}}>
            <Icon name={item.icon} size={small()?16:18} color={item.active?c().accent:c().muted}/>
            {!rail()?<Text style={{flex:1,numberOfLines:1,fontSize:small()?13:14,fontWeight:item.active?"600":"400",color:item.active?c().accent:c().body}}>{item.title}</Text>:null}
          </HintView>
        </View>)}
        {!entries().length?<Text style={{color:c().muted,fontSize:13,padding:8}}>{t("未找到设置项","No settings found")}</Text>:null}
      </Scroll>
      <View style={{...row,justifyContent:"center",paddingVertical:6,borderTopWidth:1,borderColor:c().line}}>
        <IconButton id="workspace-rail" icon="sidebar" label={rail()?tr("展开侧栏"):tr("收起侧栏")} press={()=>void p.device.save({rail:!rail()})}/>
        {!rail()?<Text style={{fontSize:13,color:c().muted,flex:1}}>{p.group}</Text>:null}
      </View>
    </View>
    <View style={{flex:1}}>
    <View style={{flex:1,width:"100%",alignSelf:"center",maxWidth:1120,paddingHorizontal:inset(),paddingBottom:small()?12:24,gap:small()?10:20,height:"100%"}}>
      <View style={{...row,height:small()?52:68,gap:12}}>
        <IconButton id={p.study?"study-close":"close"} icon="back" label={tr("返回卡片")+" · Esc"} press={p.back}/>
        <Text style={{fontSize:small()?20:26,fontWeight:"600",numberOfLines:1,color:c().ink,flex:1}}>{p.title}</Text>
        {rail()&&active()?<Icon name={active()!.icon} size={18} color={c().accent}/>:null}
        <TaskButton tasks={p.tasks} workspace/>
      </View>
      {p.children}
    </View>
    </View>
    <TaskToast tasks={p.tasks}/>
  </View>;
}
