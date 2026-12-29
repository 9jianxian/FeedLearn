import type {TextViewInline} from "nsh/base";

// TextView delegates syntax coloring to the app as soon as a fenced block
// has custom inline content. Color tokens before intersecting mark ranges,
// so selecting part of a string never changes the rest of the line.
const keywords=new Set(("as async await break case catch class const continue def do else enum except export extends false finally fn for from function if impl import in interface is let match mod new none null of pass private pub public raise return self static struct switch throw true try type use var void while yield select where and or not insert update into order by group join on values create table set").split(" "));
const tokens=/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|#[^\n]*|--[^\n]*|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|[A-Za-z_$][\w$]*/g;
const light={comment:"#586b71",string:"#735218",keyword:"#7b3f88",number:"#1e6369",call:"#285e98"};
const dark={comment:"#acbcc1",string:"#efce8c",keyword:"#edb0f3",number:"#86d6c6",call:"#a4cdfc"};

export function codeInk(source:string,runs:TextViewInline[],language:string,darkMode:boolean){
  if(!language||/^(?:txt|text|plain|plaintext|log)$/i.test(language)||source.length>65536)return runs;
  const colors=darkMode?dark:light;
  const spans:{start:number;end:number;color:string}[]=[];
  for(const token of source.matchAll(tokens)){
    const word=token[0],start=token.index,end=start+word.length;
    const color=/^['"]/.test(word)?colors.string:/^[#/-]/.test(word)?colors.comment:
      /^\d/.test(word)?colors.number:keywords.has(word.toLowerCase())?colors.keyword:source[end]==="("?colors.call:"";
    if(color)spans.push({start,end,color});
  }
  if(!spans.length)return runs;
  const result:TextViewInline[]=[];
  let at=0,i=0;
  for(const run of runs){
    if(run.type!=="text"&&run.type!=="custom")return runs;
    const end=at+(run.text?.length??0);
    while(at<end){
      while(i<spans.length&&spans[i].end<=at)i++;
      const span=spans[i],colored=span&&span.start<=at;
      const stop=span?Math.min(end,colored?span.end:span.start):end;
      const part={...run,text:source.slice(at,stop)};
      result.push(colored?{type:"textStyle",color:span.color,content:[part]}:part);
      at=stop;
    }
  }
  return at===source.length?result:runs;
}
