import {computed,Text,View} from "nsh";
import {Button,palette,small,row} from "../../Ui";
import {local as t} from "../i18n";
import type {createReader} from "../../reader";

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
    {chunks().map(piece=><Text style={piece.hit?{color:palette().highlightInk,backgroundColor:palette().highlight,fontWeight:"600"}:{}}>{piece.value}</Text>)}
  </Text>;
}
export function SearchTools(p:{r:ReturnType<typeof createReader>}){
  const r=p.r;
  return <View style={{...row,gap:4,flexWrap:"wrap"}}>
    <Button id="search-words" label={r.allWords()?t("包含所有词","All words"):t("精确短语","Phrase")} selected={r.allWords()} press={r.toggleWords}/>
    {r.canGroup()?<Button id="group-results" label={t("按资料分组","Group by source")} selected={r.grouped()} press={r.toggleGroup}/>:null}
    {(!r.query()||r.returnedSearch())&&r.recentQueries().length?<View style={{...row,flexWrap:"wrap",gap:4,flex:1}}>
      {r.recentQueries().slice(0,r.phone?2:4).map((q,i)=><Button id={"recent-"+i} label={q.length>9?q.slice(0,8)+"…":q} press={()=>r.setQuery(q)}/>)}
      <Button id="forget-search" label={t("清空","Clear")} press={()=>r.historySearch("")}/>
    </View>:<Text style={{...small(),flex:1}}>{r.allWords()?t("用空格分隔，最多 12 个词","Separate up to 12 words with spaces"):""}</Text>}
  </View>;
}
