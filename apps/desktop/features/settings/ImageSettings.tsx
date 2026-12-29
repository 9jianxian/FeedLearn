import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { clickable, Button, HintView, hint, palette, row } from "../../Ui";
import { local as t,tr } from "../i18n";
import type { createReader } from "../../reader";
import { size } from "./CacheStorage";
import type { Scope } from "./imageCache";

const heading=()=>({fontSize:16,fontWeight:"600",color:palette().ink} as const);
export function ImageSettings(p:{r:ReturnType<typeof createReader>}) {
  const c=p.r.imageCache, store=p.r.transfer, progress=c.progress;
  const tab=(id:Scope,label:string)=><Button id={"scope-"+id} label={label} selected={c.scope()===id} press={()=>c.mode(id)}/>;
  const toggle=(card:boolean)=>{
    const value=card?c.preview:c.automatic;
    const title=()=>card?tr("卡片自动加载在线图片"):tr("全文自动加载在线图片");
    return <View role="switch" testID={card?"row-images-preview":"row-images-auto"} accessibilityLabel={title()} accessibilityState={{checked:value()}} onPress={()=>c.change(!value(),card)}
      style={{...row,minHeight:52,paddingVertical:8,...clickable}}>
      <Text style={{flex:1,fontSize:15,color:palette().ink}}>{title()}</Text>
      <View testID={card?"images-preview":"images-auto"}
        style={{width:44,height:25,borderRadius:13,padding:3,cursor:"pointer",alignItems:value()?"flex-end":"flex-start",backgroundColor:value()?palette().fill:palette().faint}}>
        <View style={{width:19,height:19,borderRadius:10,backgroundColor:"#ffffff"}}/>
      </View>
    </View>;
  };
  return <Scroll testID="image-settings" style={{flex:1}}>
    <View style={{gap:20,paddingBottom:24}}>
      <View style={{gap:4}}>
        <Text style={heading()}>{t("在线图片","Online images")}</Text>
        {toggle(true)}
        {toggle(false)}
        <Text style={hint()}>{t("只在本机生效。自动加载和离线下载会向图片网站发送请求，对方可见你的 IP 地址。","These settings apply to this device. Loading and downloading images reveals your IP address to the image host.")}</Text>
      </View>
      <View style={{padding:16,borderRadius:12,gap:8,backgroundColor:palette().raised}}>
        <View style={{...row,gap:10}}>
          <View style={{flex:1,gap:5}}>
            <Text style={{fontSize:15,color:palette().ink}}>{t("缓存上限 · ","Cache limit · ")+(store.usage().limit?store.usage().limit+" MiB":t("不限制","Unlimited"))}</Text>
            <Text style={hint()}>{store.storageError()||(store.usage().cached?t("已用 ","Used ")+size(store.usage().cached):t("暂无缓存","No cached images"))}</Text>
          </View>
          <Button id="manage-cache" label={t("管理缓存","Storage")} press={()=>p.r.openSettings("space",true)}/>
        </View>
      </View>
      <View style={{gap:12}}>
        <View style={row}>
          <Text style={{...heading(),flex:1}}>{t("离线阅读","Offline reading")}</Text>
          {c.available()?<Button id="cache-audit" disabled={c.busy()} label={t("检查缓存","Check cache")} press={()=>c.manage("audit")}/>:null}
        </View>
        {c.available()?<View style={{gap:8}}>
          <Text style={hint()}>{t("下载所选范围内的 HTTPS 图片，已有缓存会复用。检查缓存无需联网。","Download HTTPS images in the selected scope. Existing downloads are reused. Checking works offline.")}</Text>
          <View style={{...row,gap:6,flexWrap:"wrap"}}>
            {tab("all",tr("全部"))}{tab("folder",tr("文件夹"))}{tab("note",tr("笔记"))}{tab("article",tr("文章与章节"))}
          </View>
        </View>:null}
        {c.error()?<Text style={{...hint(),color:palette().danger}}>{c.error()}</Text>:null}
        {progress()?<View testID="cache-result" style={{backgroundColor:palette().side,borderRadius:8,padding:12,gap:7}}>
          <View style={row}>
            <Text style={{...hint(),flex:1,numberOfLines:1}}>{(progress()!.cancelled?tr("已停止"):c.busy()?tr("处理中…"):progress()!.audit?tr("检查完成"):progress()!.purge?tr("清理完成"):tr("缓存完成"))+" · "+(c.active()||tr("全部"))}</Text>
            {c.busy()?<Button id="cancel-cache" label={tr("取消")} press={c.cancel}/>:null}
          </View>
          <View style={{height:4,borderRadius:2,backgroundColor:palette().border}}>
            <View style={{height:4,borderRadius:2,backgroundColor:palette().accent,width:`${100*progress()!.done/Math.max(1,progress()!.total)}%` as const}}/>
          </View>
          <Text style={hint()}>{progress()!.audit?tr("有效 {0} · 未缓存 {1} · 失效 {2}",progress()!.reused,progress()!.missing,progress()!.failed):
            progress()!.purge?tr("清理 {0} · 失败 {1}",progress()!.removed,progress()!.failed):
            tr("已处理 {0}/{1} · 复用 {2} · 失败 {3}",progress()!.done,progress()!.total,progress()!.reused,progress()!.failed)}</Text>
          {!c.busy() && progress()!.failed>0 && c.available()?<View style={{...row,flexWrap:"wrap"}}>
            <Button id="cache-retry" primary label={progress()!.audit?tr("重新下载失效图片"):tr("仅重试失败项")} press={()=>c.manage("retry")}/>
            {progress()!.audit?<Button id="cache-purge" label={tr("清理失效缓存")} press={()=>c.manage("purge")}/>:null}
          </View>:null}
          {progress()!.failed>10?<Text style={hint()}>{tr("仅列前 10 项，重试包含全部失败项")}</Text>:null}
          {progress()!.examples.map(url=><Text style={{...hint(),color:palette().warning,userSelect:"text"}}>{url}</Text>)}
        </View>:null}
        {c.scope()!=="all"?<Input testID="cache-query" placeholder={tr("搜索标题或路径")} value={c.query()}
          onChange={e=>{c.page.set(0);c.query.set(e.value);}} style={{height:36,fontSize:14,color:palette().ink,backgroundColor:palette().control,paddingHorizontal:10,borderRadius:6}}/>:null}
        {c.scanning()?<Text style={hint()}>{tr("正在查找图片…")}</Text>:!c.shown().length?
          <Text testID="cache-empty" style={hint()}>{tr("未找到可缓存的网络图片")}</Text>:null}
        {c.shown().map(item=><View style={row}>
          {item.label?<HintView hint={item.label} style={{flex:1}}>
            <Text style={{color:palette().ink,fontSize:14,numberOfLines:2}}>{item.label}</Text>
          </HintView>:null}
          <Button id={"run-cache-"+item.index} primary disabled={c.busy()} label={item.kind==="all"?tr("缓存全部图片 ({0})",item.count):tr("缓存 ({0})",item.count)} press={()=>c.start(item.index)}/>
        </View>)}
        {c.pages()>1?<View style={row}>
          <Button id="cache-prev" label={tr("上一页")} disabled={!c.page()} press={()=>c.page.set(c.page()-1)}/>
          <Text style={hint()}>{(c.page()+1)+" / "+c.pages()}</Text>
          <Button id="cache-next" label={tr("下一页")} disabled={c.page()+1>=c.pages()} press={()=>c.page.set(c.page()+1)}/>
        </View>:null}
      </View>
    </View>
  </Scroll>;
}
