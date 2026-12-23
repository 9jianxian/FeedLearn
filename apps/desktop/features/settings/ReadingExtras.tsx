import {Text, View} from "nsh";
import {Button,small,row} from "../../Ui";
import {local as t} from "../i18n";
import type {createReader} from "../../reader";

type Choice={id:string;label:string;active:boolean;disabled:boolean;press:()=>void;expand:boolean};
export function ReadingExtras(props:{r:ReturnType<typeof createReader>;action?:(choice:Choice)=>ReturnType<typeof View>}){
  const r=props.r,a=r.appearance;
  const Option=props.action??((p:Choice)=><Button id={p.id} label={p.label} selected={p.active} disabled={p.disabled} press={p.press}/>);
  const fields=["font","paragraph","margin","indent","hide",...(r.phone?["haptic","fade"] as const:["recall"] as const)] as const;
  const choices=()=>{
    const binary=[t("关","Off"),t("开","On")];
    return {
      font:[t("字体","Font"),[t("默认","Default"),t("宋体","Serif"),r.phone?t("等宽","Mono"):t("楷体","Kai")]],
      paragraph:[t("段距","Paragraph"),[t("紧凑","Tight"),t("标准","Normal"),t("宽松","Loose")]],
      margin:[t("页边距","Margins"),[t("窄","Slim"),t("中","Mid"),t("宽","Wide")]],
      indent:[t("首行缩进","Indent"),binary],hide:[t("自动隐藏工具栏","Auto-hide bars"),binary],
      recall:[t("回顾时先回想","Recall first"),binary],
      haptic:[t("触感反馈","Haptics"),binary],
      fade:[t("浮窗闲置时","Idle tools"),[t("常亮","Solid"),t("淡化","Dim"),t("半透","Faint")]]
    } as const;
  };
  return <View style={{gap:12}}>
    {fields.map(field=><View style={{...row,flexWrap:r.phone?"nowrap":"wrap",gap:r.phone?4:6}}>
      <Text style={{...small(),flexGrow:r.phone?0:1,width:r.phone?(choices()[field][1].length===3?56:112):undefined}}>{choices()[field][0]}</Text>
      {choices()[field][1].map((label,i)=><Option id={field+"-option-"+i} label={label} expand={r.phone}
        active={a.value()[field]===i} disabled={a.busy()} press={()=>void a.change({[field]:i})}/>)}
    </View>)}
    {a.value().hide?<Text style={small()}>{t("全文向下滚动时收起，轻点正文或向上滚动恢复。","Scroll down to hide. Tap the text or scroll up to restore.")}</Text>:null}
  </View>;
}
