import {computed,Text,View,windowSize} from "nsh";
import {Command,Dialog} from "nsh/base";
import {palette as c,popupSurface,small,box,IconButton,row} from "../Ui";
import {Icon,type Glyph} from "../Art";
import {libraryEntries} from "./LibraryEntries";
import {tr,local as t} from "./i18n";
import {catalog} from "./settings/catalog";
import type {createReader} from "../reader";

export function QuickOpen(p:{r:ReturnType<typeof createReader>;open:boolean;close:()=>void}){
  const r=p.r;
  type Action={id:string;icon:Glyph;label:string;group:string;shortcut?:string;keywords?:string[];go:()=>void};
  const actions=computed<Action[]>(()=>{
    const group=tr("阅读"),k=r.controls.keys();
    const icons={smart:"review",later:"clock",favorite:"bookmark",history:"history"} as const;
    return [
      {id:"search",icon:"search",label:tr("搜索卡片"),group,shortcut:k.search,go:r.search},
      {id:"file",icon:"file",label:tr("导入文件"),group,shortcut:k.importFile,go:()=>void r.pick()},
      ...(["smart","later","favorite","history"] as const).map((mode,i)=>({id:mode,icon:icons[mode],label:[t("回顾","Review"),tr("稍后再看"),tr("我的收藏"),tr("阅读历史")][i],group,go:()=>r.choose(mode)})),
      ...libraryEntries(r).map(e=>({id:e.id,icon:e.icon,label:e.title,group:tr("知识库"),go:e.go})),
      ...catalog().map(e=>({id:e.id,icon:e.icon,label:e.label,group:tr("设置"),keywords:e.keywords,go:()=>r.openSettings(e.id)})),
    ];
  });
  const commands=computed(()=>actions().map(({go,icon,group,...item})=>({
    ...item,keywords:[group,...(item.keywords??[])]
  })));
  function choose(id:string){
    const action=actions().find(a=>a.id===id);
    p.close();
    if(!action)return;
    if(r.overlay()==="detail")r.close();
    if(r.overlay()||r.study.opened())return;
    action.go();
  }
  return <Dialog animation="none" open={p.open} onOpenChange={e=>{if(!e.open)p.close();}} style={{...box,justifyContent:"flex-start",paddingTop:Math.min(116,windowSize().height*.14),cursor:"default"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="quick-palette" style={{...popupSurface(),width:"90%",maxWidth:550,padding:10,gap:8,borderRadius:15}}>
      <Command autoFocus accessibilityLabel={tr("快速打开")} items={commands()} separator={false}
        placeholder={t("快速打开页面、操作或设置","Quick open a page, action or setting")}
        searchPrefix={<Icon name="search" color={c().muted} size={19}/>}
        searchSuffix={<IconButton id="quick-close" icon="close" label={t("关闭","Close")} press={p.close}/>}
        searchBarStyle={{flexDirection:"row",height:48,paddingLeft:13,paddingRight:5,gap:10,borderRadius:10,backgroundColor:c().raised,alignItems:"center"}}
        searchStyle={{height:42,color:c().ink,fontSize:16,flex:1,backgroundColor:"transparent",placeholderColor:c().muted}}
        listStyle={{marginTop:7,maxHeight:Math.min(294,windowSize().height*.52)}} itemClass={"focus:bg-["+c().tint+"]"}
        itemStyle={{borderRadius:8,height:42,paddingHorizontal:13}}
        renderItem={item=><View style={{...row,height:42,gap:12}}>
          <Icon name={actions().find(a=>a.id===item.id)?.icon??"file"} size={16} color={c().muted}/>
          <Text style={{flex:1,color:c().ink,fontSize:14,numberOfLines:1}}>{item.label}</Text>
          {item.shortcutLabel?<Text style={{...small(),fontSize:12}}>{item.shortcutLabel}</Text>:null}
        </View>}
        empty={<Text style={{...small(),padding:18}}>{t("未找到对应操作","No matching actions")}</Text>}
        onSelect={e=>choose(e.id)} onCancel={p.close}/>
      <View style={{...row,paddingHorizontal:12,paddingVertical:5,gap:16,borderTopWidth:1,borderColor:c().line}}>
        <Text style={{...small(),fontSize:12,flex:1}}>{tr("快速打开")+"   "+r.controls.label("quick")}</Text>
        <Text style={{...small(),fontSize:12}}>{t("↑ ↓ 选择    Enter 打开    Esc 关闭","↑ ↓ Select    Enter Open    Esc Close")}</Text>
      </View>
    </View>
  </Dialog>;
}
