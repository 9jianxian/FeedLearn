import type { Card,Mode } from "../../reader";

export function recentWindow(size:number){
  return Math.max(1,Math.min(80,Math.floor(size/3),Math.ceil(Math.sqrt(size)*1.5)));
}

// Session-only feedback. Count runs of fast forward swipes, never a lone skip.
export function quickPasses(){
  let previous=0,run=0;
  const until=new Map<number,number>();
  function flip(id:number,forward:boolean,now=Date.now()){
    const gap=now-previous;
    previous=forward?now:0;
    run=forward&&gap>0&&gap<1100?run+1:0;
    if(run>=2){
      until.set(id,now+15*60000);
      if(until.size>128)until.delete(until.keys().next().value!);
    }
  }
  function active(now=Date.now()){
    for(const [id,end] of until)if(end<=now)until.delete(id);
    return new Set(until.keys());
  }
  return {flip,active,read:(id:number)=>{until.delete(id);run=0;previous=0;}};
}

export type Hint=[number,number,boolean,boolean?];
export function activeDelays(raw:string|null,now=Date.now()){
  const result=new Map<number,number>();
  try{
    const pairs=JSON.parse(raw??"[]");
    if(Array.isArray(pairs))for(const pair of pairs){
      if(Array.isArray(pair)&&Number.isSafeInteger(pair[0])&&pair[0]>0&&Number.isSafeInteger(pair[1])&&pair[1]>now)result.set(pair[0],pair[1]);
    }
  }catch{}
  return result;
}

// Use IDs only. A round stays fixed while reading, including after opening full text.
type Pick = {id:number; name:string; score:number; fresh:boolean; index:number; hint?:Hint; headline?:string};

// Take the highest ranked alternative even if it is thousands of cards away.
// All deferred cards have the same source. Each card enters the buffer once.
function spread(items:Pick[],last:string|undefined){
  const out:Pick[]=[],held:Pick[]=[];
  let head=0;
  for(const item of items){
    if(head<held.length&&held[head].name!==last){
      last=held[head].name;
      out.push(held[head++]);
    }
    if(item.name===last)held.push(item);
    else{out.push(item);last=item.name;}
  }
  for(;head<held.length;head++)out.push(held[head]);
  return out;
}

export function makeRound(list:Card[],anchor:number|null,recent:number[],now=Math.floor(Date.now()/1000),arrivals=new Map<string,number>(),quiet=new Set<string>(),draw=()=>Math.random(),hints=new Map<number,Hint>(),marked=new Set<number>(),passed=new Set<number>()){
  const sizes=new Map<string,number>();
  for(const c of list)sizes.set(c.name,(sizes.get(c.name)??0)+1);
  // One older saved passage per document can resurface. Recently visited
  // cards still belong to the cooldown tail, even if they are annotated.
  const savedOld=new Map<string,Card>();
  for(const c of list){
    if(c.mastered||quiet.has(c.name)||!(c.favorite||marked.has(c.id)))continue;
    const last=c.lastRead??arrivals.get(c.name)??now;
    const old=savedOld.get(c.name);
    if(now-last>=30*86400&&(!old||last<(old.lastRead??arrivals.get(old.name)??now)))savedOld.set(c.name,c);
  }
  const folders=new Map<string,Set<string>>();
  for(const name of sizes.keys()){
    const root=name.split("/")[0];
    if(root&&name.includes("/")&&!name.startsWith("RSS/")){
      const group=folders.get(root)??new Set<string>();group.add(name);folders.set(root,group);
    }
  }
  const seen=new Map(recent.map((id,i)=>[id,i]));
  const ordinary:Pick[]=[],fresh:Pick[]=[],cooldown:Pick[]=[];
  // File-level factors are constant over a round. Avoid splitting paths and
  // exponentiating the document size on every card of a long book.
  const weights=new Map<string,number>();
  for(const [name,size] of sizes){
    const bulk=folders.get(name.split("/")[0])?.size??1;
    weights.set(name,(bulk>6?(6/bulk)**0.65:1)*(quiet.has(name)?0.12:1)/(size**0.94));
  }
  const picks:Pick[]=[];
  let last=list.find(c=>c.id===recent[recent.length-1])?.name,hasHeadlines=false;
  for(let index=0;index<list.length;index++){
    const c=list[index],hint=hints.get(c.id);
    let headline:string|undefined;
    if(c.rss&&c.title.length>=10){
      const key=c.title.trim().toLowerCase().replace(/\s+/g," ");
      if(key.length>=10){headline=key;hasHeadlines=true;}
    }
    if(c.id===anchor){
      picks.push({id:c.id,name:c.name,score:0,fresh:false,index,hint,headline});
      last=c.name;continue;
    }
    const rank=seen.get(c.id);
    const age=c.lastRead===null?30:Math.max(0,(now-c.lastRead)/86400);
    const arrived=arrivals.get(c.name);
    const isNew=arrived!==undefined&&arrived>now-7*86400;
    const saved=c.favorite||marked.has(c.id);
    const revisit=savedOld.get(c.name)?.id===c.id?2.4:age>=14&&saved?1.35:1;
    const oldEnough=age>=60||(c.lastRead===null&&(arrived??now)<now-60*86400);
    const rediscover=oldEnough?1.35+Math.min(0.65,age/365):1;
    const transient=passed.has(c.id)&&!saved?0.45:1;
    const quality=hint?.[2]&&!saved?0.08:1;
    const weight=weights.get(c.name)!*rediscover*transient*revisit*quality*(0.12+Math.min(1.4,age/14))*(isNew?1.2:1)*(c.mastered?0.15:1);
    const score=rank??(-Math.log(Math.max(1e-12,draw()))/weight);
    (rank!==undefined?cooldown:isNew?fresh:ordinary).push({id:c.id,name:c.name,score,fresh:isNew,index,hint,headline});
  }
  const byScore=(a:Pick,b:Pick)=>a.score-b.score;
  const old=spread(ordinary.sort(byScore),last),added=spread(fresh.sort(byScore),last);
  let i=0,j=0,previousNew=false;
  function put(card:Pick){picks.push(card);last=card.name;previousNew=card.fresh;}
  while(i<old.length||j<added.length){
    // New arrivals can fill gaps, but never form a wall ahead of older notes.
    if(i===old.length||j<added.length&&(old[i].name===last||
      !previousNew&&added[j].name!==last&&added[j].score<old[i].score))put(added[j++]);
    else put(old[i++]);
  }
  if(hints.size||hasHeadlines){
    // One lookup per signature, independent of the size of the history window.
    const span=Math.min(10,Math.max(2,Math.floor(picks.length/6)));
    const first=new Map<number,number>(),second=new Map<number,number>(),titles=new Map<string,number>();
    // A run of similar cards can otherwise rescan the same 23 alternatives
    // at every step. Carry unused probes forward, up to the look-ahead limit.
    let probes=23;
    for(let k=1;k<picks.length;k++){
      const prev=picks[k-1],h=prev.hint;
      if(h?.[0])first.set(h[0],k);
      if(h?.[1])second.set(h[1],k);
      if(prev.headline)titles.set(prev.headline,k);
      probes=Math.min(23,probes+3);
      const cutoff=k-span,limit=Math.min(picks.length,k+1+probes);
      for(let at=k;at<limit;at++){
        if(at!==k)probes--;
        const item=picks[at],v=item.hint;
        if(item.name===prev.name&&(Math.abs(prev.index-item.index)===1||at!==k&&picks[k].name!==prev.name))continue;
        if((v?.[3]&&h?.[3])||
           (v?.[0]&&(first.get(v[0])??-span)>cutoff)||
           (v?.[1]&&(second.get(v[1])??-span)>cutoff)||
           (item.headline&&(titles.get(item.headline)??-span)>cutoff))continue;
        if(at!==k){picks[at]=picks[k];picks[k]=item;}
        break;
      }
    }
    if(picks.length)last=picks[picks.length-1].name;
  }
  const tail=spread(cooldown.sort(byScore),last);
  if(!picks.length&&tail.length>1&&tail[0].id===recent[recent.length-1]){
    [tail[0],tail[1]]=[tail[1],tail[0]];
  }
  const order=new Map<number,number>();
  for(const p of picks)order.set(p.id,order.size);
  for(const p of tail)order.set(p.id,order.size);
  return order;
}

export function orderedCards(list:Card[],order:Map<number,number>){
  const ranked:Card[]=new Array(order.size),extra:Card[]=[];
  for(const c of list){
    const i=order.get(c.id);
    if(i===undefined)extra.push(c);else ranked[i]=c;
  }
  if(!extra.length&&order.size===list.length)return ranked;
  return ranked.filter(Boolean).concat(extra);
}

export function restoreRound(list:Card[],saved:number[]){
  const remaining=new Set(list.map(c=>c.id));
  const order=new Map<number,number>();
  for(const id of saved)if(remaining.delete(id))order.set(id,order.size);
  for(const id of remaining)order.set(id,order.size);
  return order;
}

type Round={scoped?:boolean;mode:Mode;ordered:boolean;id:number|null;ids:number[];prior:number[];forward?:number[];members?:number[];quiet?:number[];skip?:number[]};
export function parseRound(value:string|null):Round|null{
  if(!value)return null;
  try{
    const data:Round=JSON.parse(value);
    const valid=(ids:number[])=>Array.isArray(ids)&&ids.length<=500000&&ids.every(id=>Number.isSafeInteger(id)&&id>0);
    if(!data||!(data.id===null||Number.isSafeInteger(data.id))||typeof data.ordered!=="boolean"||!valid(data.ids)||!valid(data.prior)||
      [data.forward,data.members,data.quiet,data.skip].some(ids=>ids!==undefined&&!valid(ids))||
      !["mixed","articles","notes","later","feed","favorite","mastered","dismissed","history","file"].includes(data.mode))return null;
    return data;
  }catch{return null;}
}

// Only strip a leading display heading if its full text matches the card title.
// Preserve indented code, front matter and any meaningful subtitle.
export function displayExcerpt(text:string,title:string){
  const match=/^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+([^\n]+)\n/.exec(text);
  if(!match)return text;
  const normalize=(s:string)=>s.trim().replace(/^[^\p{L}\p{N}]+\s+/u,"").replace(/[ \t]+#+$/,"").trim();
  if(!normalize(title)||normalize(match[1])!==normalize(title))return text;
  const rest=text.slice(match[0].length).replace(/^(?:(?: {0,3}(?:---+|___+|\*\*\*+))?[ \t]*\r?\n)+/,"");
  return rest.trim()?rest:text;
}

export function contextLabel(c:Card|undefined,short:boolean){
  if(!c)return "";
  if(c.name.startsWith("Clips/"))return c.name.split(" · ")[0].slice(6);
  if(c.rss)return c.name.replace(/^RSS\/\d+\s*·\s*/,"");
  const file=c.name.split(/[\\/]/).pop()??"";
  if(!c.trail||/\.pdf$/i.test(file))return file;
  const stem=file.replace(/\.[^.]+$/,"");
  const parents=c.trail.split(" / ").filter((v,i,a)=>v&&v!==stem&&v!==c.title&&v!==a[i-1]);
  // A generic heading needs the subject even on a narrow phone.
  if(short&&parents.length>1&&/^(?:第?[一二三四五六七八九十0-9]+种?方法|方法[一二三四五六七八九十0-9]+|其他|补充|使用方法|配置示例|常见问题|原理分析|常见错误|注意事项|示例|小结|步骤|说明|总结|排错|问题|解决方案|examples?|notes?|troubleshooting)$/i.test(c.title.trim())){
    return parents.slice(-2).join(" › ");
  }
  if(!parents.length)return file;
  return [short&&stem.length>12?stem.slice(0,10)+"…":file,...parents.slice(short?-1:-2)].join(" › ");
}

// Only add an attributed prompt on a dependent card. Never alter its stored summary.
export function thinExcerpt(title:string,body:string){
  if(body.length>240)return false;
  const text=displayExcerpt(body,title).trim();
  return !!text&&(text.replace(/^#{1,6}\s+/,"")===title.trim()||/^(?:如[下图表]所示|如下|见下[图表]|示意图|例如|示例)[：:。]?$/.test(text)||
    /^!\[[^\]\n]*\]\([^\n]+\)$/.test(text));
}
export function needsLead(title:string,body:string){
  const text=body.trim();
  return thinExcerpt(title,body)||/^(?:参数说明|启动服务|运行命令|执行命令|继续配置|验证结果|第[一二三四五六七八九十0-9]+步|步骤\s*\d+|step\s+\d+)/i.test(title.trim())||
    /^(?:上述|如上|在此基础上|接下来|修改上述|然后|继续上|由此|同理|按照上述|as above\b|after that\b)/i.test(text)||
    /^(?:第?[一二三四五六七八九十0-9]+种?方法|方法[一二三四五六七八九十0-9]+|注意事项|其他|补充|示例|notes?|examples?)$/i.test(title.trim())||
    (/^(?:```|~~~|\|.+\||[a-z]:\\|\/[a-z0-9]+\/|\$ |\.\/|(?:git|pip3?|npm|cargo|docker|curl|sudo|python3?|adb|kubectl)\s)/i.test(text)&&text.length<1800);
}

export function leadFrom(previous:Card,summary:string){
  const blocks=displayExcerpt(summary,previous.title).split("\n");
  let fenced=false;
  const lines:string[]=[];
  for(const block of blocks){
    const text=block.trim();
    if(/^(?:```|~~~)/.test(text)){fenced=!fenced;continue;}
    if(fenced||!text||text===previous.title||/^(?:[|#`~<>!]|https?:|[-*] |\$ |\[.*\]\(|\d+$|第\s*\d+\s*页)/i.test(text))continue;
    const plain=text.replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/\*\*|`/g,"").trim();
    if(plain.length>=4)lines.push(plain);
  }
  if(!lines.length||/^(目录|版权声明|参考链接|参考文献|索引|contents|references|copyright)$/i.test(previous.title.trim()))return "";
  const condition=lines.find(v=>/前提|适用|仅当|注意|需要先|使用前|如果|只有|环境要求|prerequisite|only if|requires? /i.test(v));
  const line=condition??lines[lines.length-1];
  const chars=Array.from(line);
  const value=condition?chars.slice(0,82).join("")+(chars.length>82?"…":""):(chars.length>82?"…":"")+chars.slice(-82).join("");
  return previous.title+" · "+value;
}

// Keep the command and the adjacent explanation together without attaching
// another card's flags, reading position or annotations to the current one.
export function adjacentNote(title:string,body:string,next:Card,text:string){
  if(body.trim().length>240||!needsLead(title,body)||text.length>420)return "";
  if(!thinExcerpt(title,body)&&!/^(?:验证|检查|预期|输出|结果|说明|参数|返回值|注意|示例|下一步|第.{1,4}步|步骤|check|verify|output|result|example|step\s+\d)/i.test(next.title.trim()))return "";
  const plain=displayExcerpt(text,next.title).trim();
  if(!plain||/^(?:!\[|https?:|~~~|```|\||<)/i.test(plain)||/^\s*(?:[|\x60~#<>!]|https?:|\$ )/im.test(plain)||plain.split("\n").length>4||thinExcerpt(next.title,plain))return "";
  const chars=Array.from(plain.replace(/\s+/g," "));
  return next.title+" · "+chars.slice(0,86).join("")+(chars.length>86?"…":"");
}

// Leave technical blocks intact. Only join a paragraph split by PDF line wrapping.
function pdfPreviewLines(text:string){
  const result:string[]=[];
  let previous=false,fence="";
  for(const line of text.split("\n")){
    const marker=/^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    const prose=!fence&&!marker&&/^[\u3400-\u9fff]/.test(line)&&!/[|\t{}\x60]/.test(line);
    if(previous&&prose)result[result.length-1]+=line;
    else result.push(line);
    previous=prose&&line.length>=18&&/[\u3400-\u9fff，、]$/.test(line);
    if(marker&&!fence)fence=marker;
    else if(marker?.startsWith(fence)&&line.trim()===marker)fence="";
  }
  return result.join("\n");
}

export function previewText(text:string,title:string,rss:boolean,pdf=false){
  if(!rss&&!pdf)return text;
  const lines=text.trimEnd().replace(/^(?:[ \t]*\r?\n)+/,"").split(/\r?\n/);
  if(pdf){
    const counter=/^\s*(?:第\s*\d+\s*页|page\s+\d+(?:\s+of\s+\d+)?|[-–—]\s*\d+\s*[-–—]|\d{1,4}\s*\/\s*\d{1,4})\s*$/i;
    if(counter.test(lines[0]))lines.shift();
    if(lines.length&&counter.test(lines[lines.length-1]))lines.pop();
  }else{
    if(lines[0].trim()===title.trim())lines.shift();
    while(lines.length&&/^(?:(?:阅读全文|查看原文|点击阅读原文|点击查看原文|阅读原文|read more|continue reading|view original)[….\s]*)?$/i.test(lines[lines.length-1].trim()))lines.pop();
  }
  const result=pdf?pdfPreviewLines(lines.join("\n")):lines.join("\n");
  return result.trim()?result.replace(/^(?:[ \t]*\n)+/,"").trimEnd():text;
}
