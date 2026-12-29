import { Text, View } from "nsh";
import { Icon } from "../../Art";
import { clickable, palette, hint, row } from "../../Ui";
import { tr } from "../i18n";
import type { createStorage } from "./storage";

export function NearbyLibraries(p:{storage:ReturnType<typeof createStorage>;disabled?:boolean}) {
  const s=p.storage;
  return <View>{s.choice()?.counts ?
    <Text testID="library-counts" style={hint()}>{tr("{0} 个来源 · {1} 张卡片（不含示例）",...s.choice()!.counts!)}</Text>
    : !s.choice() && s.nearby().length ? <View style={{gap:6}}>
      <Text style={{...hint(),fontWeight:"600",color:palette().ink}}>{tr("发现的知识库 · 选择后核对")}</Text>
      {s.nearby().map((path,index)=><View testID={"nearby-"+index} role="button"
        onPress={()=>{if(!p.disabled)s.inspect(index);}}
        style={{...row,backgroundColor:palette().control,padding:10,borderRadius:7,...clickable}}
        hoverStyle={{backgroundColor:palette().hover}}>
        <Icon name="folder" size={16} color={palette().accent}/>
        <Text style={{...hint(),flex:1,color:palette().ink}}>{path}</Text>
        <Icon name="right" size={16} color={palette().muted}/>
      </View>)}
    </View>:null}</View>;
}
