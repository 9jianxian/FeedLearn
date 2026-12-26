import type {Card} from "../../reader";
import {neighbors} from "../study/Practice";
import type {Mark} from "../study/study";

export type Candidates={tags:number[];incoming:number[];hits:number[][]};
const generic=new Set("the and that with this for from how are into using use notes note chapter section part about example return true false const let http https www com 图片 说明 示例 使用方法 注意事项 参考资料 以下内容 主要内容 代码示例 基本概念 第一步 第二步".split(" "));

// The library's trigram index needs at least three characters. Prefer complete
// terms in the title and use repeated words in the body only as supporting clues.
function words(value:string){
  const terms:string[]=[];
  for(const token of value.match(/[A-Za-z][A-Za-z0-9]{2,47}|[\u3400-\u9fff]{3,}/g)??[]){
    const word=token.toLowerCase();
    if(generic.has(word))continue;
    if(/^[a-z]/.test(word)||word.length<=4)terms.push(word);
    else{
      if(word.length<=12)terms.push(word);
      for(let i=0;i+3<=word.length;i+=2)terms.push(word.slice(i,i+3));
      terms.push(word.slice(-3));
    }
  }
  return terms;
}
export function keywords(title:string,body:string){
  const primary=[...new Set(words(title.slice(0,160)))].slice(0,6);
  const stats=new Map<string,number>();
  for(const word of words(body.slice(0,4096).replace(/https?:\/\/\S+/gi," "))){
    if(!primary.includes(word))stats.set(word,1+(stats.get(word)??0));
  }
  const secondary=[...stats].filter(([,count])=>count>=2).sort((a,b)=>b[1]-a[1]).map(([key])=>key);
  return {terms:[...primary,...secondary].slice(0,8),primary:primary.length};
}

export function related(from:Card,body:string,all:Map<number,Card>,marks:Mark[],
  resolve:(href:string)=>Card|undefined,lookup:(terms:string[])=>Candidates){
  const scores=new Map<number,number>();
  function add(id:number,points:number){
    const card=all.get(id);
    if(!card||card.id===from.id||card.dismissed||card.sample!==from.sample)return;
    scores.set(id,(scores.get(id)??0)+points);
  }
  for(const c of neighbors(from.id,marks,all))add(c.id,100);
  if(!from.rss&&/\.(md|markdown)$/i.test(from.name)){
    const links=new Set<string>();
    for(const match of body.matchAll(/(?<!!)\[[^\]\n]*\]\(([^)\n]+)\)/g)){
      const url=match[1].trim();
      if(url.includes(":")||url.startsWith("/")||links.has(url))continue;
      links.add(url);
      const target=resolve(url);
      if(target)add(target.id,65);
      if(links.size>=12)break;
    }
  }
  const {terms,primary}=keywords(from.title,body);
  const results=lookup(terms);
  for(const id of results.incoming)add(id,100);
  for(const id of results.tags)add(id,26);
  results.hits.forEach((ids,i)=>{
    const term=terms[i];
    for(const id of ids){
      const card=all.get(id);
      if(!card||card.name===from.name&&card.title===from.title)continue;
      const inTitle=card.title.toLowerCase().includes(term);
      const exact=inTitle&&(/^[a-z]/.test(term)||term.length>=4);
      add(id,i<primary?(exact?12:inTitle?7:3):(inTitle?6:2));
    }
  });
  const scored=[...scores].map(([id,score])=>{
    const card=all.get(id)!;
    return {card,score:score-(card.name===from.name?4:0)};
  });
  return scored.filter(v=>v.score>=10).sort((a,b)=>b.score-a.score||a.card.id-b.card.id)
    .slice(0,3).map(v=>v.card);
}
