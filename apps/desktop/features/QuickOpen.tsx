import {computed,Text,View,windowSize} from "nsh";
import {Command,Dialog} from "nsh/base";
import {palette as c,popupSurface,small,box,IconButton} from "../Ui";
import {Icon} from "../Art";
import {libraryEntries} from "./LibraryEntries";
import {tr,local as t} from "./i18n";
import {catalog} from "./settings/catalog";
import type {createReader} from "../reader";

export function QuickOpen(p:{r:ReturnType<typeof createReader>;open:boolean;close:()=>void}){
  const r=p.r;
  const actions=computed(()=>{
    const group=tr("阅读"),k=r.controls.keys();
    return [
      {id:"search",label:tr("搜索卡片"),group,shortcut:k.search,go:r.search},
      {id:"file",label:tr("导入文件"),group,shortcut:k.importFile,go:()=>void r.pick()},
      {id:"shelf",label:t("书架","Bookshelf"),group,go:()=>{r.notes.open();r.study.prepareShelf();r.bookshelf.set(true);}},
      ...(["smart","later","favorite","history"] as const).map((mode,i)=>({id:mode,label:[t("回顾","Review"),tr("稍后再看"),tr("我的收藏"),tr("阅读历史")][i],group,go:()=>r.choose(mode)})),
      ...libraryEntries(r).map(e=>({id:e.id,label:e.title,group:tr("知识库"),go:e.go})),
      ...catalog().map(e=>({id:e.id,label:e.label,group:tr("设置"),keywords:e.keywords,go:()=>r.openSettings(e.id)})),
    ];
  });
  function choose(id:string){
    const action=actions().find(a=>a.id===id);
    p.close();
    if(!action)return;
    if(r.overlay()==="detail")r.close();
    if(r.overlay()||r.study.opened())return;
    if(id!=="shelf")r.bookshelf.set(false);
    action.go();
  }
  return <Dialog animation="none" open={p.open} onOpenChange={e=>{if(!e.open)p.close();}} style={{...box,cursor:"default"}} backdropStyle={{backgroundColor:c().dim}}>
    <View testID="quick-palette" style={{...popupSurface(),width:"90%",maxWidth:590,padding:12,gap:8}}>
      <Command autoFocus accessibilityLabel={tr("快速打开")} items={actions().map(({go,...item})=>item)}
        placeholder={t("输入页面、操作或设置名称","Find a page, action or setting")}
        searchPrefix={<Icon name="search" color={c().muted} size={19}/>}
        searchSuffix={<IconButton id="quick-close" icon="close" label={t("关闭","Close")} press={p.close}/>}
        searchBarStyle={{flexDirection:"row",height:48,paddingLeft:10,gap:10,borderBottomWidth:1,borderColor:c().line,alignItems:"center"}}
        searchStyle={{height:42,color:c().ink,fontSize:16,flex:1}}
        listStyle={{maxHeight:Math.min(380,windowSize().height-180)}} itemClass="focus:bg-[#22644f] focus:text-white"
        itemStyle={{height:38,paddingHorizontal:12,color:c().ink,fontSize:14,borderRadius:7}}
        groupStyle={{color:c().muted,fontSize:12,padding:10}} separator={false}
        empty={<Text style={{...small(),padding:18}}>{t("未找到对应操作","No matching actions")}</Text>}
        onSelect={e=>choose(e.id)} onCancel={p.close}/>
      <Text style={{...small(),paddingLeft:10}}>{t("↑ ↓ 选择      Enter 打开      Esc 返回","↑ ↓ Select      Enter Open      Esc Back")}</Text>
    </View>
  </Dialog>;
}
