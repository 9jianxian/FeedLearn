import {readingBudget} from "./resources";
import {signal,type ViewRef,windowSize} from "nsh";
import type {Notebook} from "feedlearn-native";
import {read} from "../native";

type Part={pdf?:boolean;text?:string;alt?:string;src?:string;mermaid?:string;details?:string;until?:number;open?:boolean;alert?:import("./Callout").AlertKind;host?:string;cached?:boolean;saved?:boolean};
type Asset={width:number;height:number;url:string;blob?:Blob};
type Job={key:string;id:number;slot:number;index:number;part:Part;online:boolean;choose?:boolean};

// One cancellable offline queue per open book. The original card owns a separate renderer.
export function bookMedia(db:Notebook,rememberSize:(key:string,size:Asset)=>void,link:(name:string)=>Promise<string|undefined>,name:string,limits=readingBudget(false)){
  const assets=signal(new Map<string,Asset>()),failed=signal(new Set<string>());
  const pending:Job[]=[],jobs=new Map<string,Job>(),mounted=new Set<number>();
  const online=read<boolean>(db.autoImages(-1));
  let visible=new Set<number>();
  const refs=new Map<string,ViewRef>(),near=new Set<string>();
  let measureTimer:number|undefined;
  // A single long section can be much bigger than the in-memory cache.
  // Only re-request evicted images once they enter the actual viewport.
  function measure(){
    if(disposed||measureTimer!==undefined)return;
    measureTimer=setTimeout(()=>{
      measureTimer=undefined;
      const h=windowSize().height;
      for(const [key,node] of refs){
        const job=jobs.get(key);
        if(!job||!visible.has(job.slot)){near.delete(key);continue;}
        void node.measure().then(box=>{
          if(!box||disposed||refs.get(key)!==node)return;
          if(box.pagePosition.y>h+80||box.pagePosition.y+box.bounds.size.height< -80){near.delete(key);return;}
          near.add(key);
          if(!assets().has(key)&&!failed().has(key)&&running!==key&&!pending.some(j=>j.key===key)){
            pending.unshift(job);pump();
          }
        }).catch(()=>{});
      }
    },70);
  }
  function track(key:string,node:ViewRef){refs.set(key,node);measure();}
  let timer:number|undefined,busy=false,disposed=false,running="";
  function release(item:Asset){if(item.blob)URL.revokeObjectURL(item.url);}
  function pump(){
    if(busy||disposed)return;
    const front=pending.findIndex(item=>near.has(item.key)||item.choose);
    const shown=front<0?pending.findIndex(item=>visible.has(item.slot)):front;
    let job=shown<0?pending.shift():pending.splice(shown,1)[0];
    while(job&&!mounted.has(job.slot))job=pending.shift();
    if(!job)return;
    const {id,key,slot,index,part,online,choose}=job;
    busy=true;running=key;
    function finish(asset?:Asset){
      if(!mounted.has(slot)||assets().has(key)){if(asset)release(asset);}
      else if(!asset)failed.set(new Set(failed()).add(key));
      else{
        rememberSize(key,asset);
        const next=new Map(assets()),unavailable=new Set(failed());
        let pixels=asset.width*asset.height;
        for(const entry of next.values())pixels+=entry.width*entry.height;
        // Prefer evicting off-screen media. Bound a single illustration-heavy
        // chapter too, without a loop that reloads every evicted image.
        for(const onScreen of [false,true]){
          if(onScreen&&near.size&&!near.has(key))break;
          if(onScreen&&!visible.has(slot))break;
          for(const [old,item] of next){
            if(next.size<limits.photos&&pixels<=limits.pixels)break;
            if((near.size?near.has(old):visible.has(jobs.get(old)?.slot??-1))!==onScreen)continue;
            pixels-=item.width*item.height;release(item);next.delete(old);
          }
        }
        if((pixels>limits.pixels||next.size>=limits.photos)&&next.size){release(asset);}
        else{next.set(key,asset);unavailable.delete(key);}
        // An explicitly chosen folder can resolve other missing local images.
        if(choose)for(const k of unavailable){
          const other=jobs.get(k);
          if(other?.part.src&&!other.part.host&&!other.part.pdf){
            unavailable.delete(k);pending.push(other);
          }
        }
        assets.set(next);failed.set(unavailable);
      }
      busy=false;running="";timer=setTimeout(pump,0);
    }
    function poll(){
      if(disposed)return;
      try{
        const data=read<null|false|{width:number;height:number;mime:string;svg?:string}>(db.pollBookMedia());
        if(data===null){timer=setTimeout(poll,45);return;}
        if(!data){finish();return;}
        if(data.svg){finish({...data,url:"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(data.svg)});return;}
        const blob=new Blob([db.takeBookMedia()],{type:data.mime});
        finish({...data,blob,url:URL.createObjectURL(blob)});
      }catch{finish();}
    }
    async function start(){
      try{
        const path=part.pdf&&!part.saved?await link(name):undefined;
        if(disposed)return;
        if(!mounted.has(slot)){finish();return;}
        if(slot<0&&part.mermaid)read(db.noteSource("sourceDiagram",String(id),part.mermaid));
        else if(!part.pdf&&part.src&&(slot<0||!part.host&&/\.(md|markdown)$/i.test(name)))
          read(db.noteSource("sourcePicture",String(id),JSON.stringify([part.src,online,!!choose])));
        else if(path||part.host&&online)read(db.noteSource("bookPicture",String(id),JSON.stringify([index,path??null,!online])));
        else read(db.bookMedia(id,index));
        timer=setTimeout(poll,25);
      }catch{if(!disposed)finish();}
    }
    void start();
  }
  function add(id:number,slot:number,index:number,part:Part){
    const key=slot+"/"+index;
    if(jobs.has(key))return key;
    mounted.add(slot);
    const job={key,id,slot,index,part,online};
    jobs.set(key,job);pending.push(job);
    if(!busy)timer=setTimeout(pump,0);
    return key;
  }
  function section(id:number){
    const blocks=read<Part[]>(db.pictureBlocks(id,false));
    blocks.forEach((part,i)=>{if(part.src||part.mermaid)add(id,id,i,part);});
    return blocks;
  }
  function retry(key:string){
    const job=jobs.get(key);
    if(!job||running===key||pending.some(j=>j.key===key))return;
    const next=new Set(failed());next.delete(key);failed.set(next);
    pending.unshift({...job,online:!!job.part.host,choose:!job.part.host&&!!job.part.src});
    if(!busy)timer=setTimeout(pump,0);
  }
  function show(ids:number[]){
    const previous=visible;
    visible=new Set(ids);measure();
    for(const [key,job] of jobs){
      if(running!==key&&!previous.has(job.slot)&&visible.has(job.slot)&&!assets().has(key)&&!failed().has(key)&&!pending.some(j=>j.key===key))pending.push(job);
    }
    pending.sort((a,b)=>Number(visible.has(b.slot))-Number(visible.has(a.slot)));
    if(!busy)timer=setTimeout(pump,0);
  }
  function remove(id:number){
    mounted.delete(id);
    for(let i=pending.length-1;i>=0;i--)if(pending[i].slot===id)pending.splice(i,1);
    for(const key of jobs.keys())if(key.startsWith(id+"/")){jobs.delete(key);refs.delete(key);near.delete(key);}
    const stale=[...failed()].filter(key=>!key.startsWith(id+"/"));
    if(stale.length!==failed().size)failed.set(new Set(stale));
    const next=new Map(assets());
    for(const [key,item] of next)if(key.startsWith(id+"/")){release(item);next.delete(key);}
    if(assets().size!==next.size)assets.set(next);
  }
  function close(){
    disposed=true;clearTimeout(measureTimer);refs.clear();clearTimeout(timer);db.closeBookMedia();pending.length=0;
    for(const asset of assets().values())release(asset);
    jobs.clear();mounted.clear();near.clear();visible.clear();
    assets.set(new Map());failed.set(new Set());
  }
  return {assets,failed,add,track,measure,section,remove,show,retry,canRetry:(key:string)=>jobs.has(key),close};
}
