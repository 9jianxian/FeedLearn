import { tr,local as t } from "../i18n";
import { signal,Text, View } from "nsh";
import type { createReader } from "../../reader";
import { Button, hint, row, palette } from "../../Ui";

export function QuotaPanel(p: { r: ReturnType<typeof createReader> }) {
  const r=p.r,f=r.feeds,changed=signal(false);
  const heading=()=>({fontSize:16,fontWeight:"600",color:palette().ink} as const);
  return (
    <View style={{gap:16,paddingBottom:24}}>
      <Text style={heading()}>{tr("混合阅读")}</Text>
      <Text style={hint()}>{tr("每 10 张卡片的来源比例。一类读完后，另一类自动补足。保存后随知识库迁移。")}</Text>
      <View style={{ ...row, justifyContent: "center",flexWrap:"wrap", gap: p.r.phone?8:18 }}>
        <Button id="quota-less" label={tr("− 订阅")} disabled={r.quota() <= 1} press={() => r.quota.set(r.quota() - 1)} />
        <Text style={{ fontSize: 17, color: palette().ink, fontWeight: "600" }}>
          {tr("笔记 ") + (10 - r.quota()) + tr("    /    订阅 ") + r.quota()}
        </Text>
        <Button id="quota-more" label={tr("+ 订阅")} disabled={r.quota() >= 9} press={() => r.quota.set(r.quota() + 1)} />
      </View>
      <View style={{flexDirection:"row",gap:4,paddingVertical:4}}>
        {[0,1,2,3,4,5,6,7,8,9].map(n=>
          <View style={{flex:1,height:7,borderRadius:3,backgroundColor:n<10-r.quota()?palette().accent:palette().progress}}/>)}
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="quota-default" label={tr("恢复默认")} press={() => r.quota.set(3)} />
        <View style={{ flex: 1 }} />
        <Button id="quota-cancel" label={tr("取消")} press={r.close} />
        <Button id="quota-save" label={r.mode() === "mixed" ? tr("保存并从头阅读") : tr("保存比例")} press={r.saveQuota} primary />
      </View>
      <View style={{gap:12,borderTopWidth:1,borderColor:palette().line,paddingTop:18}}>
        <Text style={heading()}>{t("订阅刷新","Feed refresh")}</Text>
        <Text style={hint()}>{t("更改后立即生效。仅在应用运行时刷新，已暂停的订阅会跳过。","Applies immediately while the app is running. Paused feeds are skipped.")}</Text>
        <View style={{...row,flexWrap:"wrap",gap:8}}>
          {[0,15,30,60,180].map(n=><Button id={"refresh-every-"+n} selected={f.interval()===n}
            disabled={f.refreshing()} label={n===0?t("仅手动","Manual"):n<60?n+t(" 分钟"," min"):n/60+t(" 小时"," h")}
            press={()=>{f.changeInterval(n);changed.set(true);}}/>)}
        </View>
        {changed()&&f.status()?<Text style={hint()}>{f.status()}</Text>:null}
      </View>
    </View>
  );
}
