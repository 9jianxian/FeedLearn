import {computed,Text,View} from "nsh";
import {palette,small,row} from "../../Ui";
import {local as t} from "../i18n";
import type {createReader} from "../../reader";
import {shortPath} from "../presentation";

export function pieces(text:string,term:string,multi:boolean){
  if(!term)return [{value:text,hit:false}];
  const words=multi?term.split(/\s+/).filter(Boolean).slice(0,12):[term];
  const lower=text.toLowerCase(),keys=words.map(w=>w.toLowerCase());
  const out:{value:string;hit:boolean}[]=[];
  let i=0;
  while(i<text.length&&out.length<40){
    let first=-1,len=0;
    for(const w of keys){
      const at=lower.indexOf(w,i);
      if(at!==-1&&(first<0||at<first||at===first&&len<w.length)){first=at;len=w.length;}
    }
    if(first<0)break;
    const start=i===0?Math.max(0,first-12):i;
    if(first>start)out.push({value:(!i&&start?"…":"")+text.slice(start,first),hit:false});
    i=first+len;
    out.push({value:text.slice(first,i),hit:true});
  }
  if(i<text.length)out.push({value:text.slice(i),hit:false});
  return out;
}
export function Match(p:{text:string;term:string;multi:boolean;titleSize?:number;source?:boolean}){
  const chunks=computed(()=>pieces(p.text,p.term,p.multi));
  return <Text style={{...small(),numberOfLines:p.titleSize||p.source?1:2,...(p.titleSize||p.source?{}:{fontSize:14,lineHeight:21,color:palette().body}),...(p.titleSize?{fontSize:p.titleSize,fontWeight:"600" as const,color:palette().ink}:p.source?{fontSize:12,color:palette().muted}:{})}}>
    {chunks().map(piece=><Text style={piece.hit?{color:palette().ink,backgroundColor:palette().match,fontWeight:"600"}:{}}>{piece.value}</Text>)}
  </Text>;
}
export function HitSource(p:{r:ReturnType<typeof createReader>;item:ReturnType<ReturnType<typeof createReader>["results"]>[number]}){
  const r=p.r;
  const field=()=>({
    title:t("标题","Title"),body:t("正文","Body"),memo:t("批注","Note"),quote:t("摘录","Excerpt"),
    tag:t("标签","Tag"),source:t("资料","Source"),chapter:t("章节","Chapter"),code:t("代码","Code")
  } as Record<string,string>)[p.item.field];
  const label=()=>{
    const v=p.item,term=r.query().trim().toLowerCase();
    if(r.grouped()&&r.canGroup()&&!v.groupStart)return "";
    const name=term&&v.name.toLowerCase().includes(term)?v.name:shortPath(v.name,r.phone?26:44);
    const count=r.grouped()&&r.canGroup()&&v.matches>1?v.matches+t(" 条 · "," hits · "):"";
    return count+name;
  };
  return <View style={{...row,gap:8}}>
    {field()?<Text style={{fontSize:12,color:palette().accent,fontWeight:"500"}}>{field()}</Text>:null}
    {label()?<View style={{flex:1}}><Match text={label()} term={r.query().trim()} multi={r.allWords()} source/></View>:null}
  </View>;
}
