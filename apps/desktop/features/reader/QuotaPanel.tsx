import { tr } from "../i18n";
import { Text, View } from "nsh";
import type { createReader } from "../../reader";
import { Icon } from "../../Art";
import { Button, hint, row, palette } from "../../Ui";

export function QuotaPanel(p: { r: ReturnType<typeof createReader> }) {
  const r = p.r;
  return (
    <View style={{ gap: 18 }}>
      <Text style={hint()}>{tr("每 10 张卡片的来源比例。一类读完后，另一类自动补足。保存后随知识库迁移。")}</Text>
      <View style={{ ...row, justifyContent: "center",flexWrap:"wrap", gap: p.r.phone?8:18 }}>
        <Button id="quota-less" label={tr("− 订阅")} disabled={r.quota() <= 1} press={() => r.quota.set(r.quota() - 1)} />
        <Text style={{ fontSize: 17, color: palette().ink, fontWeight: "600" }}>
          {tr("笔记 ") + (10 - r.quota()) + tr("    /    订阅 ") + r.quota()}
        </Text>
        <Button id="quota-more" label={tr("+ 订阅")} disabled={r.quota() >= 9} press={() => r.quota.set(r.quota() + 1)} />
      </View>
      <View style={{ ...row, gap: 5,justifyContent:"center",paddingVertical:14 }}>
        {[0,1,2,3,4,5,6,7,8,9].map(n => (
          <View style={{flex:1,maxWidth:58,height:r.phone?48:78,borderRadius:6,alignItems:"center",justifyContent:"center",backgroundColor:n<10-r.quota()?palette().tint:palette().warningBg}}>
            <Icon name={n<10-r.quota()?"book":"rss"} size={p.r.phone?14:20} color={n<10-r.quota()?palette().accent:palette().warning}/>
          </View>
        ))}
      </View>
      <View style={{...row,flexWrap:"wrap"}}>
        <Button id="quota-default" label={tr("恢复默认")} press={() => r.quota.set(3)} />
        <View style={{ flex: 1 }} />
        <Button id="quota-cancel" label={tr("取消")} press={r.close} />
        <Button id="quota-save" label={r.mode() === "mixed" ? tr("保存并从头阅读") : tr("保存比例")} press={r.saveQuota} primary />
      </View>
    </View>
  );
}
