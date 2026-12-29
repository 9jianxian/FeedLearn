import {Input} from "nsh/base";
import {linkedSignal,signal,Text, View} from "nsh";
import {Button,small,row,palette} from "../../Ui";
import {local as t} from "../i18n";
import type {createReader} from "../../reader";

type Choice={id:string;label:string;active:boolean;disabled:boolean;press:()=>void;expand:boolean};
export function ReadingExtras(props:{r:ReturnType<typeof createReader>;action?:(choice:Choice)=>ReturnType<typeof View>}){
  const r=props.r,a=r.appearance;
  const Option=props.action??((p:Choice)=><Button id={p.id} label={p.label} selected={p.active} disabled={p.disabled} press={p.press}/>);
  const name=linkedSignal(()=>a.fontName()),custom=signal(false);
  const fields=["font","letters","paragraph","margin","indent","justify","hide",...(r.phone?["haptic","fade","shortcut","hold","recall"] as const:["recall"] as const)] as const;
  const choices=()=>{
    const binary=[t("关","Off"),t("开","On")];
    return {
      font:[t("字体","Font"),[t("默认","Default"),t("宋体","Serif"),r.phone?t("等宽","Mono"):t("楷体","Kai")]],
      letters:[t("字距","Tracking"),[t("默认","Auto"),"+0.6","+1.2"]],
      justify:[t("两端对齐","Justify"),binary],
      shortcut:[t("浮窗","Tap"),[t("全文","Read"),t("收藏","Save"),t("稍后","Later")]],
      hold:[t("长按","Hold"),[t("排版","Style"),t("全文","Read"),t("收藏","Save")]],
      paragraph:[t("段距","Paragraph"),[t("紧凑","Tight"),t("标准","Normal"),t("宽松","Loose")]],
      margin:[t("页边距","Margins"),[t("窄","Slim"),t("中","Mid"),t("宽","Wide")]],
      indent:[t("首行缩进","Indent"),binary],hide:[t("自动隐藏工具栏","Auto-hide bars"),binary],
      recall:[t("回顾时先回想","Recall first"),binary],
      haptic:[t("触感反馈","Haptics"),binary],
      fade:[t("浮窗闲置时","Idle tools"),[t("常亮","Solid"),t("淡化","Dim"),t("半透","Faint")]]
    } as const;
  };
  return <View style={{gap:10}}>
    {fields.map(field=><View style={{gap:8,borderBottomWidth:r.phone?0:1,borderColor:palette().line,paddingBottom:r.phone?0:8}}>
      {r.phone&&(field==="margin"||field==="hide")?<View style={{height:1,marginVertical:5,backgroundColor:palette().line}}/>:null}
      <View style={{...row,flexWrap:r.phone?"nowrap":"wrap",gap:r.phone?4:6}}>
      <Text style={{...small(),flexGrow:r.phone?0:1,width:r.phone?(choices()[field][1].length===3?56:112):undefined}}>{choices()[field][0]}</Text>
      {choices()[field][1].map((label,i)=><Option id={field+"-option-"+i} label={label} expand={r.phone}
        active={a.value()[field]===i} disabled={a.busy()} press={()=>void a.change({[field]:i})}/>)}
      </View>
    </View>)}
    <View style={{...row,flexWrap:"wrap"}}>
      <Text style={{...small(),flex:1}}>{t("夜间底色","Night palette")}</Text>
      {[3,4].map(i=><Button id={"paper-"+i} label={i===3?t("深灰","Charcoal"):"OLED"} selected={a.value().paper===i} press={()=>void a.change({paper:a.value().paper===i?0:i})}/>)}
    </View>
    <View style={{...row,flexWrap:"wrap"}}>
      <Button id="custom-family" label={t("指定本机字体","Installed font")} selected={custom()} press={()=>custom.set(!custom())}/>
      <Text style={{...small(),flex:1}}>{a.fontName()||t("使用上方字体","Use preset")}</Text>
    </View>
    {custom()?<View style={{gap:6}}>
      <Text style={small()}>{t("输入已安装的字体名称，留空恢复预设。系统找不到时使用默认字体。","Enter an installed family. Clear to use presets. Unknown fonts fall back to the system.")}</Text>
      <View style={row}>
        <Input testID="font-name" value={name()} onChange={e=>name.set(e.value.slice(0,80))} style={{flex:1,height:44,color:palette().ink,backgroundColor:palette().control,borderRadius:8,paddingHorizontal:10}}/>
        <Button id="apply-family" label={t("应用","Apply")} press={()=>void a.familyName(name())}/>
      </View>
    </View>:null}
    {a.value().hide?<Text style={small()}>{t("全文向下滚动时收起，轻点正文或向上滚动恢复。","Scroll down to hide. Tap the text or scroll up to restore.")}</Text>:null}
  </View>;
}
