import type { Notebook } from "feedlearn-native";
import { read } from "../native";

// Only in-memory working sets. The user's disk cache setting is independent.
export function readingBudget(phone:boolean,mb=0){
  if(!phone)return {texts:24,characters:768*1024,pixels:24_000_000,photos:18,pages:9,neighbors:2};
  if(mb>=384)return {texts:16,characters:512*1024,pixels:16_000_000,photos:12,pages:7,neighbors:2};
  if(mb>=192)return {texts:10,characters:320*1024,pixels:10_000_000,photos:9,pages:5,neighbors:1};
  return {texts:6,characters:160*1024,pixels:6_000_000,photos:6,pages:3,neighbors:1};
}

export function readerResources(db:Notebook,phone:boolean){
  let limits=readingBudget(phone),nextCheck=0;
  const cache=new Map<number,string>();
  let used=0;
  function trim(){
    while(cache.size>limits.texts||used>limits.characters){
      const id=cache.keys().next().value!;
      used-=cache.get(id)!.length;
      cache.delete(id);
    }
  }
  function budget(){
    if(phone&&Date.now()>=nextCheck){
      nextCheck=Date.now()+30000;
      try{limits=readingBudget(true,read<number>(db.noteSource("memoryClass","","")));}
      catch{limits=readingBudget(true);}
      trim();
    }
    return limits;
  }
  function text(id:number){
    const old=cache.get(id);
    if(old!==undefined){cache.delete(id);cache.set(id,old);return old;}
    const body=read<string>(db.detail(id));
    if(body.length<=limits.characters/3){
      used+=body.length;
      cache.set(id,body);
      trim();
    }
    return body;
  }
  function clear(){cache.clear();used=0;}
  return {text,budget,clear};
}
