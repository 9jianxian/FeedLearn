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
type Pick = {id:number; name:string; score:number; fresh:boolean};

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
  const order=new Map<number,number>();
  let last=list.find(c=>c.id===recent[recent.length-1])?.name;
  for(const c of list){
    if(c.id===anchor){order.set(c.id,0);last=c.name;continue;}
    const rank=seen.get(c.id);
    const age=c.lastRead===null?30:Math.max(0,(now-c.lastRead)/86400);
    const isNew=arrivals.has(c.name)&&arrivals.get(c.name)!>now-7*86400;
    const saved=c.favorite||marked.has(c.id);
    const revisit=savedOld.get(c.name)?.id===c.id?2.4:age>=14&&saved?1.35:1;
    const oldEnough=age>=60||(c.lastRead===null&&(arrivals.get(c.name)??now)<now-60*86400);
    const rediscover=oldEnough?1.35+Math.min(0.65,age/365):1;
    const transient=passed.has(c.id)&&!saved?0.45:1;
    const quality=hints.get(c.id)?.[2]&&!c.favorite&&!marked.has(c.id)?0.08:1;
    // Temper the first few screens when many files were imported under one root.
    const bulk=folders.get(c.name.split("/")[0])?.size??1;
    const folderWeight=bulk>6?(6/bulk)**0.65:1;
    const weight=folderWeight*rediscover*transient*revisit*quality*(0.12+Math.min(1.4,age/14))*(isNew?1.2:1)*(quiet.has(c.name)?0.12:1)*
      (c.mastered?0.15:1)/(sizes.get(c.name)!**0.94);
    const score=rank??(-Math.log(Math.max(1e-12,draw()))/weight);
    (rank!==undefined?cooldown:isNew?fresh:ordinary).push({id:c.id,name:c.name,score,fresh:isNew});
  }
  const byScore=(a:Pick,b:Pick)=>a.score-b.score;
  const old=spread(ordinary.sort(byScore),last),added=spread(fresh.sort(byScore),last);
  let i=0,j=0,previousNew=false;
  function put(card:Pick){order.set(card.id,order.size);last=card.name;previousNew=card.fresh;}
  while(i<old.length||j<added.length){
    // New arrivals can fill gaps, but never form a wall ahead of older notes.
    if(i===old.length||j<added.length&&(old[i].name===last||
      !previousNew&&added[j].name!==last&&added[j].score<old[i].score))put(added[j++]);
    else put(old[i++]);
  }
  // Bound the look-ahead even when the entire library contains the same passage.
  if(hints.size){
    const ids=Array.from(order.keys()),names=new Map(list.map(c=>[c.id,c.name]));
    const positions=new Map(list.map((c,i)=>[c.id,i]));
    const adjacent=(a:number,b:number)=>names.get(a)===names.get(b)&&Math.abs(positions.get(a)!-positions.get(b)!)===1;
    const span=Math.min(10,Math.max(2,Math.floor(ids.length/6)));
    const overlaps=(a:number,b:number)=>{
      const x=hints.get(a),y=hints.get(b);
      return !!(x&&y&&(x[0]&&x[0]===y[0]||x[1]&&x[1]===y[1]));
    };
    for(let k=1;k<ids.length;k++){
      const similar=(id:number)=>{
        if(adjacent(ids[k-1],id))return true;
        if(hints.get(id)?.[3]&&hints.get(ids[k-1])?.[3])return true;
        for(let n=k-1;n>=Math.max(0,k-span);n--)if(overlaps(ids[n],id))return true;
        return false;
      };
      if(!similar(ids[k]))continue;
      for(let j=k+1;j<Math.min(ids.length,k+24);j++){
        if(similar(ids[j])||(names.get(ids[j])===names.get(ids[k-1])&&names.get(ids[k])!==names.get(ids[k-1])))continue;
        [ids[k],ids[j]]=[ids[j],ids[k]];
        break;
      }
    }
    order.clear();
    ids.forEach((id,k)=>order.set(id,k));
    if(ids.length)last=names.get(ids[ids.length-1]);
  }
  const tail=spread(cooldown.sort(byScore),last);
  if(!order.size&&tail.length>1&&tail[0].id===recent[recent.length-1]){
    [tail[0],tail[1]]=[tail[1],tail[0]];
  }
  for(const card of tail)put(card);
  return order;
}

export function orderedCards(list:Card[],order:Map<number,number>){
  const ranked:Card[]=new Array(order.size),extra:Card[]=[];
  for(const c of list){
    const i=order.get(c.id);
    if(i===undefined)extra.push(c);else ranked[i]=c;
  }
  return ranked.filter(Boolean).concat(extra);
}

export function restoreRound(list:Card[],saved:number[]){
  const remaining=new Set(list.map(c=>c.id));
  const order=new Map<number,number>();
  for(const id of saved)if(remaining.delete(id))order.set(id,order.size);
  for(const id of remaining)order.set(id,order.size);
  return order;
}

export type Round={scoped?:boolean;mode:Mode;ordered:boolean;id:number|null;ids:number[];prior:number[];forward?:number[];members?:number[];quiet?:number[];skip?:number[]};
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
export function needsLead(title:string,body:string){
  const text=body.trim();
  return /^(?:参数说明|启动服务|运行命令|执行命令|继续配置|验证结果|第[一二三四五六七八九十0-9]+步|步骤\s*\d+|step\s+\d+)/i.test(title.trim())||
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
  if(!/^(?:验证|检查|预期|输出|结果|说明|参数|返回值|注意|示例|下一步|第.{1,4}步|步骤|check|verify|output|result|example|step\s+\d)/i.test(next.title.trim()))return "";
  const plain=displayExcerpt(text,next.title).trim();
  if(!plain||/^(?:!\[|https?:|~~~|```|\||<)/i.test(plain)||plain.split("\n").length>4)return "";
  const chars=Array.from(plain.replace(/\s+/g," "));
  return next.title+" · "+chars.slice(0,86).join("")+(chars.length>86?"…":"");
}

// Leave technical blocks intact. Only join a paragraph split by PDF line wrapping.
export function pdfPreviewLines(text:string){
  return text.replace(/([\u3400-\u9fff，、])\n(?=[\u3400-\u9fff])/g,(_,last:string,offset:number)=>{
    const before=text.slice(Math.max(0,offset-36),offset+1).split("\n").pop()!;
    return before.length>=18&&!/[|\t]/.test(before)?last:last+"\n";
  });
}

export function previewText(text:string,title:string,rss:boolean,pdf=false){
  if(!rss&&!pdf)return text;
  const lines=text.split("\n");
  if(pdf){
    const counter=/^\s*(?:第\s*\d+\s*页|page\s+\d+(?:\s+of\s+\d+)?|[-–—]\s*\d+\s*[-–—])\s*$/i;
    if(counter.test(lines[0]))lines.shift();
    if(lines.length&&counter.test(lines[lines.length-1]))lines.pop();
  }else{
    if(lines[0].trim()===title.trim())lines.shift();
    while(lines.length&&/^(?:阅读全文|查看原文|点击阅读原文|read more|continue reading)[….\s]*$/i.test(lines[lines.length-1].trim()))lines.pop();
  }
  const result=pdf?pdfPreviewLines(lines.join("\n")):lines.join("\n");
  return result.trim()?result.replace(/^\s*\n/,""):text;
}
