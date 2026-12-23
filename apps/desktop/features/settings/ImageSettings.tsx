import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Button, Tip, hint, palette, row } from "../../Ui";
import { tr } from "../i18n";
import type { createReader } from "../../reader";
import type { Scope } from "./imageCache";

const heading=()=>({fontSize:15,fontWeight:"600",color:palette().ink} as const);
export function ImageSettings(p:{r:ReturnType<typeof createReader>}) {
  const c=p.r.imageCache, store=p.r.transfer, progress=c.progress;
  const tab=(id:Scope,label:string)=><Button id={"scope-"+id} label={label} selected={c.scope()===id} press={()=>c.mode(id)}/>;
  const toggle=(card:boolean)=>{
    const value=card?c.preview:c.automatic;
    const title=()=>card?tr("卡片自动加载在线图片"):tr("全文自动加载在线图片");
    return <View style={{...row,paddingVertical:9,borderBottomWidth:1,borderColor:palette().line}}>
      <View style={{flex:1,gap:5}}>
        <Text style={heading()}>{title()}</Text>
        <Text style={hint()}>{card?tr("翻到卡片时加载预览中的图片。"):tr("打开文章时加载正文图片。")}</Text>
      </View>
      <View role="button" testID={card?"images-preview":"images-auto"} accessibilityLabel={title()+" · "+(value()?tr("开启"):tr("关闭"))}
        onPress={()=>c.change(!value(),card)}
        style={{width:44,height:25,borderRadius:13,padding:3,cursor:"pointer",alignItems:value()?"flex-end":"flex-start",backgroundColor:value()?palette().fill:palette().faint}}>
        <View style={{width:19,height:19,borderRadius:10,backgroundColor:"#ffffff"}}/>
      </View>
    </View>;
  };
  return <Scroll testID="image-settings" style={{flex:1}}>
    <View style={{gap:12,paddingVertical:3}}>
      {toggle(true)}
      {toggle(false)}
      <Text style={{...hint(),padding:12,borderRadius:9,color:palette().blue,backgroundColor:palette().blueBg}}>{tr("仅本机生效。自动加载和批量缓存会访问图片网站，对方可看到你的 IP 地址。")}</Text>
      {c.error()?<Text style={{...hint(),color:palette().danger}}>{c.error()}</Text>:null}
      <View style={{borderTopWidth:1,borderColor:palette().line,paddingTop:14,gap:10}}>
        <Text style={heading()}>{tr("批量缓存")}</Text>
        <View style={{...row,flexWrap:"wrap"}}>
          {tab("all",tr("全部"))}{tab("folder",tr("文件夹"))}{tab("note",tr("笔记"))}{tab("article",tr("文章与章节"))}
        </View>
        <Text style={hint()}>{tr("包含子文件夹、折叠内容和订阅文章。仅缓存 HTTPS 图片，已有缓存直接复用。")}</Text>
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
          {item.label?<View tooltip={<Tip label={item.label}/>} style={{flex:1}}>
            <Text style={{color:palette().ink,fontSize:14,numberOfLines:2}}>{item.label}</Text>
          </View>:null}
          <Button id={"run-cache-"+item.index} primary disabled={c.busy()} label={item.kind==="all"?tr("缓存全部图片 ({0})",item.count):tr("缓存 ({0})",item.count)} press={()=>c.start(item.index)}/>
        </View>)}
        {c.pages()>1?<View style={row}>
          <Button id="cache-prev" label={tr("上一页")} disabled={!c.page()} press={()=>c.page.set(c.page()-1)}/>
          <Text style={hint()}>{(c.page()+1)+" / "+c.pages()}</Text>
          <Button id="cache-next" label={tr("下一页")} disabled={c.page()+1>=c.pages()} press={()=>c.page.set(c.page()+1)}/>
        </View>:null}
      </View>
      <View style={{borderTopWidth:1,borderColor:palette().line,paddingTop:14,gap:9}}>
        <View style={row}>
          <Text style={{...heading(),flex:1}}>{tr("图片存储")}</Text>
          <Button id="cache-audit" disabled={c.busy()||!c.available()} label={tr("离线检查缓存")} press={()=>c.manage("audit")}/>
        </View>
        <Text style={hint()}>{tr("副本 {0} MiB · 缓存 {1} MiB · 缓存上限",(store.usage().saved/1048576).toFixed(1),(store.usage().cached/1048576).toFixed(1))}</Text>
        <View style={{...row, flexWrap:"wrap"}}>
          {[64,256,512,1024].map(v => <Button id={"cache-"+v} disabled={c.busy()} label={v+" MiB"} primary={store.usage().limit===v} press={() => store.inspect(v)} />)}
          <Button id="clear-images" disabled={c.busy()} label={tr("清除图片缓存")} press={() => {store.inspect(0);c.reset();}} />
        </View>
        <Text style={hint()}>{tr("超出上限会淘汰较早的缓存。清理缓存会保留永久副本。")}</Text>
      </View>
    </View>
  </Scroll>;
}
