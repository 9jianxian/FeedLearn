import type {Card} from "../../reader";
import {fingerprint} from "./position";

// The existing opt-in anchor stores one signed fingerprint and a percent.
// Retain paragraph positions only while this document is open.
export function relocate(card:Card,text:string,entry:{paragraph?:number;percent?:number}){
  if(card.rss||/\.pdf$/i.test(card.name)||!Number.isInteger(entry.paragraph)||
      entry.percent===undefined||!Number.isInteger(entry.percent)||entry.percent<=0||entry.percent>100||!text.length)return null;
  let at=-1;
  for(const m of text.matchAll(/[^\r\n]+/g)){
    const line=m[0].trim();
    if(!line||fingerprint(card,line)!==entry.paragraph)continue;
    // Repeated headings, separators and short commands are poor anchors.
    if(line.length<10||at>=0)return null;
    at=m.index;
  }
  return at<0?null:Math.round(100*at/text.length);
}

export function passages(card:Card,text:string){
  const parts:{at:number;end:number;hash:number}[]=[];
  if(!card.rss&&/\.pdf$/i.test(card.name)){
    const prefix=fingerprint(card,"pdf-page")&~65535;
    return {
      hash:(_pct:number,page=0)=>prefix|Math.min(65535,Math.max(0,page)),
      locate:(value:number,pct:number)=>({pct,page:(value&~65535)===prefix?value&65535:0})
    };
  }
  const size=Math.max(1,text.length);
  for(const m of text.matchAll(/[^\r\n]+/g)){
    const line=m[0].trim();
    if(!line)continue;
    parts.push({at:100*m.index/size,end:100*(m.index+m[0].length)/size,hash:fingerprint(card,line)});
  }
  function hash(pct:number,_page=0){
    let l=0,h=parts.length;
    while(l<h){const mid=(l+h)>>>1;if(parts[mid].at<=pct)l=mid+1;else h=mid;}
    return parts[Math.max(0,l-1)]?.hash??0;
  }
  function locate(value:number,pct:number){
    if(hash(pct)===value||value===fingerprint(card,text))return {pct,page:0};
    let nearest:number|undefined;
    for(const p of parts)if(p.hash===value&&(nearest===undefined||Math.abs(p.at-pct)<Math.abs(nearest-pct)))nearest=p.at;
    return {pct:Math.round(nearest??pct),page:0};
  }
  return {hash,locate};
}
