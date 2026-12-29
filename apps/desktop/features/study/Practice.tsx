import type {Card} from "../../reader";
import type {Mark} from "./study";
import type {FormulaSpan} from "../reader/formulas";

// The store keys marks by (card, anchor, offset, quote). Keep the original
// block address as a suffix; unprefixed legacy marks stay readable in place.
export const coverPrefix="cover:1:";
export const isCover=(m:Mark)=>!m.memo&&m.anchor.startsWith(coverPrefix);
export type MarkKind="highlight"|"memo"|"cover";
export type MarkFilter="all"|MarkKind;
const prefixes={highlight:"highlight-1-",memo:"memo-1-",cover:coverPrefix};
export function markKind(m:Mark):MarkKind{
  return isCover(m)?"cover":(m.memo||!m.anchor)?"memo":"highlight";
}
export const passageBlock=(m:Mark)=>m.anchor.replace(/^(?:cover:1:|highlight-1-|memo-1-)/,"");
export const markAnchor=(kind:MarkKind,block:string)=>block?prefixes[kind]+block:"";
export function samePassage(a:Mark,b:Mark){
  return a.card===b.card&&a.start===b.start&&a.quote===b.quote&&passageBlock(a)===passageBlock(b);
}
export const displayMemo=(memo:string)=>memo.replace(/\[\[\d+\|([^\]]+)\]\]/g,"$1").replace(/\{\{([^{}]+)\}\}/g,"$1");
export function quoteRange(text:string,m:Mark){
  if(!m.quote)return null;
  const start=text.startsWith(m.quote,m.start)?m.start:text.indexOf(m.quote);
  if(start<0 || (start!==m.start && text.indexOf(m.quote,start+1)>=0))return null;
  return {start,end:start+m.quote.length};
}

// Suggest a changed phrase only if both ends occur together exactly once.
// This is a preview, never an automatic change to the user's note.
export function replacement(text:string,m:Mark){
  if(m.quote.length<6||m.quote.length>512||text.includes(m.quote))return null;
  const edge=Math.max(2,Math.min(16,Math.floor(m.quote.length/4)));
  const left=m.quote.slice(0,edge),right=m.quote.slice(-edge);
  if(!left.trim()||!right.trim())return null;
  let start=-1,found:Mark|null=null;
  while((start=text.indexOf(left,start+1))>=0){
    const end=text.indexOf(right,start+edge);
    if(end<0)break;
    const quote=text.slice(start,end+edge);
    if(Math.abs(quote.length-m.quote.length)>Math.max(3,m.quote.length/4)||quote.includes("\n"))continue;
    const next=text.indexOf(right,end+1);
    if(found||next>=0&&next-start+edge<=m.quote.length+Math.max(3,m.quote.length/4))return null;
    found={...m,anchor:passageBlock(m),quote,start};
  }
  return found;
}

export function mask(text:string){
  return text.replace(/\{\{([^{}]+)\}\}/g,"〔　　　　〕");
}
export function reference(card:Card){
  return "[["+card.id+"|"+(card.name+" · "+card.title).replace(/\]/g,"］")+"]]";
}
export function neighbors(id:number,marks:Mark[],cards:Map<number,Card>){
  const found=new Set<number>();
  for(const mark of marks){
    for(const match of mark.memo.matchAll(/\[\[(\d+)\|[^\]]+\]\]/g)){
      const target=cards.get(Number(match[1]));
      if(!target||reference(target)!==match[0])continue;
      if(id===target.id)found.add(mark.card);
      if(id===mark.card)found.add(target.id);
    }
  }
  found.delete(id);
  return [...found].map(key=>cards.get(key)).filter((c):c is Card=>!!c&&!c.dismissed);
}
export function markdown(marks:Mark[],cards:Map<number,Card>){
  const plain=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/([\\*_`#\[\]!])/g,"\\$1");
  return "# FeedLearn\n\n"+marks.map(m=>{
    const card=cards.get(m.card);
    return ["## "+plain(card?.title??""),plain(card?.name??""),m.quote?"> "+plain(m.quote).replace(/\n/g,"\n> "):"",plain(m.memo)].filter(Boolean).join("\n\n");
  }).join("\n\n---\n\n")+"\n";
}

export type Part={text:string;answer?:number;formula?:FormulaSpan};

// Merge close selections into one prompt so the next sentence cannot give
// away a second answer. Never guess which occurrence to hide after an edit.
export function questions(marks:Mark[],blockText:(block:string)=>string,math?:Map<string,FormulaSpan[]>){
  const blocks=new Map<string,Mark[]>(), rows:Part[][]=[];
  const missing=new Set<number>();
  let serial=0;
  for(const m of marks){
    if(isCover(m)){
      const key=m.anchor.slice(coverPrefix.length);
      const list=blocks.get(key)??[];list.push(m);blocks.set(key,list);
    }else if(mask(m.memo)!==m.memo){
      const memo=m.memo.replace(/\[\[\d+\|([^\]]+)\]\]/g,"$1");
      const row:Part[]=[];let at=0;
      for(const match of memo.matchAll(/\{\{([^{}]+)\}\}/g)){
        if(match.index>at)row.push({text:memo.slice(at,match.index)});
        row.push({text:match[1],answer:serial++});at=match.index+match[0].length;
      }
      if(at<memo.length)row.push({text:memo.slice(at)});
      if(row.some(v=>v.answer!==undefined))rows.push(row);
    }
  }
  for(const [key,list] of blocks){
    const text=blockText(key);
    const formulas=math?.get(key)??[];
    const byStart=new Map(formulas.map(f=>[f.start,f]));
    const formulaAt=(start:number,end:number)=>{
      const f=byStart.get(start);
      return f&&start+f.tex.length===end?f:undefined;
    };
    let nextFormula=0;
    const spans=list.flatMap(m=>{const span=quoteRange(text,m);if(!span)missing.add(m.id);return span?[span]:[];}).sort((a,b)=>a.start-b.start);
    for(let i=0;i<spans.length;){
      const left=Math.max(0,spans[i].start-100);
      const prefix=text.slice(left,spans[i].start);
      // A display equation often occupies the entire paragraph. Carry the
      // preceding prompt, otherwise the blank has no clue to recall.
      const display=formulaAt(spans[i].start,spans[i].end)?.display;
      const lead=display?prefix.trimEnd().replace(/。$/,""):prefix;
      let at=left+Math.max(0,lead.lastIndexOf("\n")+1,lead.lastIndexOf("。")+1);
      if(at>0&&/[\uDC00-\uDFFF]/.test(text[at]))at--;
      const row:Part[]=[];
      function context(start:number,end:number){
        const append=(chunk:string)=>{
          const value=formulas.length?chunk.replace(/^\n+|\n+$/g,""):chunk;
          if(value)row.push({text:value});
        };
        while(nextFormula<formulas.length&&formulas[nextFormula].start<end){
          const f=formulas[nextFormula++];
          if(f.start<start||f.start+f.tex.length>end)continue;
          append(text.slice(start,f.start));
          row.push({text:f.tex,formula:f});
          start=f.start+f.tex.length;
        }
        append(text.slice(start,end));
      }
      if(at===left&&left>0)row.push({text:"…"});
      do{
        const span=spans[i++];
        let end=span.end;
        while(i<spans.length&&spans[i].start<end)end=Math.max(end,spans[i++].end);
        if(span.start>at)context(at,span.start);
        const formula=formulaAt(span.start,end);
        row.push({text:text.slice(span.start,end),answer:serial++,...(formula?{formula}:{})});at=end;
      }while(i<spans.length&&spans[i].start-at<=200);
      const tail=text.slice(at,at+100);
      const stop=tail.search(/[。！？\n]/);
      const suffix=stop<0?tail.replace(/[\uD800-\uDBFF]$/,""):tail.slice(0,stop+1);
      const more=stop<0&&text.length>at+100;
      if(formulas.length){
        context(at,at+suffix.length);
        if(more)row.push({text:"…"});
      }else if(suffix)row.push({text:suffix+(more?"…":"")});
      rows.push(row);
    }
  }
  return {rows,count:serial,missing};
}
