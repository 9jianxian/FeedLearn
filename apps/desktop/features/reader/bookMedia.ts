import {signal} from "nsh";
import type {Notebook} from "feedlearn-native";
import {read} from "../native";

export type Part={text?:string;alt?:string;src?:string;mermaid?:string;details?:string;alert?:string;host?:string;cached?:boolean;saved?:boolean};
type Asset={width:number;height:number;url:string;blob?:Blob};
type Job={key:string;id:number;index:number};

// One cancellable offline queue per open book. The original card owns a separate renderer.
export function bookMedia(db:Notebook){
  const assets=signal(new Map<string,Asset>()),failed=signal(new Set<string>());
  const pending:Job[]=[],mounted=new Set<number>();
  let timer:number|undefined,busy=false,disposed=false;
  function release(item:Asset){if(item.blob)URL.revokeObjectURL(item.url);}
  function pump(){
    if(busy||disposed)return;
    let job=pending.shift();
    while(job&&!mounted.has(job.id))job=pending.shift();
    if(!job)return;
    const {id,key,index}=job;
    busy=true;
    function finish(asset?:Asset){
      if(!mounted.has(id)){if(asset)release(asset);}
      else if(!asset)failed.set(new Set(failed()).add(key));
      else{
        const next=new Map(assets()),unavailable=new Set(failed());
        let pixels=asset.width*asset.height;
        for(const entry of next.values())pixels+=entry.width*entry.height;
        for(const [old,item] of next){
          if(next.size<18&&pixels<=24_000_000)break;
          pixels-=item.width*item.height;release(item);next.delete(old);unavailable.add(old);
        }
        if(pixels>24_000_000){release(asset);unavailable.add(key);}
        else{next.set(key,asset);unavailable.delete(key);}
        assets.set(next);failed.set(unavailable);
      }
      busy=false;timer=setTimeout(pump,0);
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
    try{read(db.bookMedia(id,index));timer=setTimeout(poll,25);}catch{finish();}
  }
  function section(id:number){
    const blocks=read<Part[]>(db.pictureBlocks(id,false));
    mounted.add(id);
    blocks.forEach((part,index)=>{
      const key=id+"/"+index;
      if(part.mermaid||part.src&&(!part.host||part.cached||part.saved))pending.push({key,id,index});
    });
    if(!busy)timer=setTimeout(pump,0);
    return blocks;
  }
  function remove(id:number){
    mounted.delete(id);
    const stale=[...failed()].filter(key=>!key.startsWith(id+"/"));
    if(stale.length!==failed().size)failed.set(new Set(stale));
    const next=new Map(assets());
    for(const [key,item] of next)if(key.startsWith(id+"/")){release(item);next.delete(key);}
    if(assets().size!==next.size)assets.set(next);
  }
  function close(){
    disposed=true;clearTimeout(timer);db.closeBookMedia();pending.length=0;
    for(const asset of assets().values())release(asset);
  }
  return {assets,failed,section,remove,close};
}
