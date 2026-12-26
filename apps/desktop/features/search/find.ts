import {computed,signal} from "nsh";

type Range={start:number;end:number};
type Block={name:string;matches:Range[]};
export function findRanges(text:string,words:string[]){
  const ranges:Range[]=[];
  if(!words.length)return ranges;
  // Literal alternatives, including punctuation and command-line switches.
  const pattern=words.filter(Boolean).sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|");
  if(!pattern)return ranges;
  const regex=new RegExp(pattern,"giu");
  for(const m of text.matchAll(regex)){
    ranges.push({start:m.index!,end:m.index!+m[0].length});
    if(ranges.length>=2000)break;
  }
  return ranges;
}
export function createFind(){
  const codeOnly=signal(false);
  const words=signal<string[]>([]),blocks=signal<Block[]>([]),index=signal(0);
  const hits=computed(()=>blocks().flatMap(b=>b.matches.map(m=>({name:b.name,...m}))));
  const current=computed(()=>hits()[index()]);
  function start(query:string,all:boolean,code=false){
    codeOnly.set(code);
    blocks.set([]);index.set(0);
    const q=query.trim();
    words.set(!q?[]:all?q.split(/\s+/).slice(0,12):[q]);
  }
  function register(name:string,matches:Range[]){
    if(!matches.length)return;
    const block={name,matches};
    const timer=setTimeout(()=>blocks.set([...blocks().filter(b=>b.name!==name),block]),0);
    return ()=>{
      clearTimeout(timer);
      setTimeout(()=>{
        if(!blocks().includes(block))return;
        blocks.set(blocks().filter(b=>b!==block));
        if(index()>=hits().length)index.set(0);
      },0);
    };
  }
  function step(delta:number){
    const n=hits().length;
    if(n)index.set((index()+delta+n)%n);
  }
  return {codeOnly,words,index,hits,current,step,start,register};
}
