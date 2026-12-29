import type {Mark} from "./study";
import {markKind} from "./Practice";

type Hit={start:number;end:number;mark:Mark};
export type PassageRun=Hit&{highlight:boolean;cover:boolean;note?:Mark;noteEnd?:number};

// Split only for painting. The action still addresses a complete original
// selection, with the innermost one first when ranges partially overlap.
export function passageRuns(hits:Hit[]){
  const starts=[...hits].sort((a,b)=>a.start-b.start);
  const edges=[...new Set(hits.flatMap(h=>[h.start,h.end]))].sort((a,b)=>a-b);
  const runs:PassageRun[]=[];
  let active:Hit[]=[],next=0;
  for(let i=0;i+1<edges.length;i++){
    const start=edges[i],end=edges[i+1];
    active=active.filter(h=>h.end>start);
    while(next<starts.length&&starts[next].start<=start)active.push(starts[next++]);
    if(!active.length)continue;
    const shortest=(a:Hit,b:Hit)=>b.end-b.start<a.end-a.start?b:a;
    const {mark}=active.reduce(shortest);
    const notes=active.filter(h=>markKind(h.mark)==="memo");
    const note=notes.length?notes.reduce(shortest):undefined;
    const highlight=active.some(h=>markKind(h.mark)==="highlight");
    const cover=active.some(h=>markKind(h.mark)==="cover");
    const last=runs[runs.length-1];
    if(last?.mark===mark&&last.end===start&&last.highlight===highlight&&last.cover===cover&&last.note===note?.mark)last.end=end;
    else runs.push({mark,start,end,highlight,cover,note:note?.mark,noteEnd:note?.end});
  }
  return runs;
}
