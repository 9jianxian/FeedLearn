import {signal,Text,View} from "nsh";
import {Input} from "nsh/base";
import {Button,hint,palette,row} from "../../Ui";
import type {createReader} from "../../reader";
import {local as t,tr} from "../i18n";

const mib=1048576;
export function size(bytes:number){
  if(bytes<1024)return bytes+" B";
  if(bytes<mib)return (bytes/1024).toFixed(1)+" KiB";
  if(bytes<1024*mib)return (bytes/mib).toFixed(2)+" MiB";
  return (bytes/(1024*mib)).toFixed(2)+" GiB";
}
export type CacheRequest=number|"clear"|null;
export function CacheStorage(p:{transfer:ReturnType<typeof createReader>["transfer"];confirm:()=>CacheRequest;request:(value:CacheRequest)=>void}){
  const store=p.transfer,usage=store.usage;
  const editing=signal(false),draft=signal(""),confirm=p.confirm;
  const valid=()=>/^\d+$/.test(draft().trim())&&Number(draft())<=2147483647;
  const limit=(v:number)=>v?v+" MiB":t("不限制","Unlimited");
  function apply(value:number|"clear"){
    store.manageCache(value);
    draft.set("");
    p.request(null);
  }
  function choose(value:number){
    if(value>0&&usage().cached>value*mib)p.request(value);
    else apply(value);
  }
  return <View style={{gap:10}}>
    <Text style={{fontSize:16,fontWeight:"600",color:palette().ink}}>{t("图片缓存","Image cache")}</Text>
    {store.storageError()?<Text style={{...hint(),color:palette().danger}}>{store.storageError()}</Text>:null}
    <View style={{...row,flexWrap:"wrap"}}>
      <Text testID="cache-current" style={{flex:1,fontSize:14,color:palette().body}}>{t("缓存上限 · ","Cache limit · ")+limit(usage().limit)}</Text>
      <Button id="edit-cache" selected={editing()} label={editing()?t("收起","Close"):t("调整上限","Edit limit")} press={()=>{p.request(null);editing.set(!editing());draft.set("");}}/>
    </View>
    {usage().saved>0||usage().cached>0?<View style={{gap:8}}>
      {usage().limit&&usage().cached?<View style={{height:5,borderRadius:3,backgroundColor:palette().line}}>
        <View style={{height:5,borderRadius:3,backgroundColor:palette().accent,width:`${Math.min(100,100*usage().cached/(usage().limit*mib))}%`}}/>
      </View>:null}
      {usage().saved?<Text style={hint()}>{t("永久副本 ","Saved copies ")+size(usage().saved)+t("，不计入缓存。"," are excluded from the cache.")}</Text>:null}
    </View>:null}
    {confirm()!==null?<View style={{gap:8}}>
      <Text style={{...hint(),color:palette().warning}}>{confirm()==="clear"?
        t("清空 ","Clear ")+size(usage().cached)+t(" 图片缓存？再次查看需要联网。永久副本和备份会保留。"," of cached images? Viewing them again needs a connection. Saved copies and backups are kept."):
        t("降低至 ","Lower to ")+limit(Number(confirm()))+t("，预计至少清理 "," and remove at least ")+size(Math.max(0,usage().cached-Number(confirm())*mib))+t(" 较早缓存。继续吗？"," of older images?")}</Text>
      <View style={row}>
        <Button id="cache-cancel" label={tr("取消")} press={()=>p.request(null)}/>
        <Button id="cache-confirm" danger disabled={store.locked()} label={confirm()==="clear"?t("确认清空","Clear cache"):t("确认调整","Apply limit")} press={()=>{const v=confirm();if(v!==null)apply(v);}}/>
      </View>
    </View>:<View style={{gap:9}}>
      {editing()?<View style={{gap:8}}>
        <View style={{...row,gap:8,flexWrap:"wrap"}}>
          {[64,256,512,1024,0].map(v=><Button id={"cache-"+v} disabled={store.locked()} selected={usage().limit===v} label={v?String(v):limit(v)} press={()=>choose(v)}/>)}
        </View>
        <View style={row}>
          <Input testID="cache-limit" placeholder={t("自定义上限","Custom limit")} value={draft()} onChange={e=>draft.set(e.value)}
            style={{flex:1,height:40,fontSize:15,color:palette().ink,backgroundColor:palette().control,paddingHorizontal:10,borderRadius:6}}/>
          <Text style={hint()}>MiB</Text>
          <Button id="save-cache-limit" primary disabled={store.locked()||!valid()} label={t("应用","Apply")} press={()=>{if(valid())choose(Number(draft()));}}/>
        </View>
        {draft()&&!valid()?<Text testID="cache-invalid" style={{...hint(),color:palette().warning}}>{t("请输入非负整数，最大值为 2147483647。","Enter a whole number from 0 to 2147483647.")}</Text>:
          <Text style={hint()}>{t("0 表示不限制。超出上限时，优先移除较早的缓存。","0 means unlimited. Older images are removed first when the limit is exceeded.")}</Text>}
      </View>:null}
      <View style={{...row,flexWrap:"wrap"}}>
        <Text style={{...hint(),flex:1}}>{usage().cached?t("已用 ","Used ")+size(usage().cached):t("暂无缓存","No cached images")}</Text>
        <Button id="clear-images" disabled={store.locked()||!usage().cached} label={t("清空图片缓存","Clear image cache")} press={()=>{editing.set(false);p.request("clear");}}/>
      </View>
    </View>}
  </View>;
}
