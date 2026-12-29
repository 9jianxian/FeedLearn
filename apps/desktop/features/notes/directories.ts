import {signal} from "nsh";
import type {Notebook} from "feedlearn-native";
import {read,reason} from "../native";

export type Entry={id:number;revision:number;name:string;root:string|null;relative:string|null};
export type Directory={root:string;prefix:string;label:string};
export type SourceRowData={key:string;level:number;count:number;folder?:Directory;item?:Entry};
export const directoryKey=(d:Directory)=>JSON.stringify([d.root,d.prefix]);
export const belongs=(item:Entry,d:Directory)=>item.root===d.root&&!!item.relative&&item.relative.startsWith(d.prefix);
export const copyable=(item:Entry)=>/\.(md|markdown|pdf)$/i.test(item.relative??"");

// Only flatten the expanded branches. Keys retain the full root identity,
// including when two imported folders have the same visible name.
export function sourceRows(notes:Entry[],expanded:Set<string>,grouped:boolean){
  const out:SourceRowData[]=[];
  function files(list:Entry[],level:number){
    for(const item of list)out.push({key:"file-"+item.id,level,count:1,item});
  }
  if(!grouped){files(notes,0);return out;}
  function group(list:Entry[],level:number,parent?:Directory){
    const children=new Map<string,{folder:Directory;members:Entry[]}>(),leaves:Entry[]=[];
    for(const item of list){
      const {root,relative}=item;
      if(!root||!relative){leaves.push(item);continue;}
      const end=parent?relative.indexOf("/",parent.prefix.length):-1;
      if(parent&&end<0){leaves.push(item);continue;}
      const prefix=parent?relative.slice(0,end+1):"";
      const id=prefix||root;
      let child=children.get(id);
      if(!child){
        const label=parent?relative.slice(parent.prefix.length,end):root.split(/[\\/]/).filter(Boolean).pop()||root;
        child={folder:{root,prefix,label},members:[]};
        children.set(id,child);
      }
      child.members.push(item);
    }
    for(const {folder,members} of children.values()){
      const key=directoryKey(folder);
      out.push({key,level,folder,count:members.length});
      if(expanded.has(key)){
        if(level>=63)files(members,level+1);
        else group(members,level+1,folder);
      }
    }
    files(leaves,level);
  }
  group(notes,0);
  return out;
}

type CopyReport={title:string;total:number;done:number;saved:number;skipped:number;failed:number;examples:string[];stopped:boolean};
export function folderCopies(db:Notebook,refresh:()=>void){
  const busy=signal(false),report=signal<CopyReport|null>(null);
  let timer:number|undefined;
  function stop(stopped=true){
    if(!busy())return;
    clearTimeout(timer);
    const state=report()!;
    try{read(db.noteSource("finishFolderCopies","",""));}
    finally{
      busy.set(false);
      report.set({...state,stopped});
      if(state.saved)refresh();
    }
  }
  function start(dir:Directory,entries:Entry[]){
    if(busy())return;
    const items=entries.filter(n=>belongs(n,dir)&&copyable(n));
    if(!items.length)return;
    busy.set(true);
    report.set({title:dir.label,total:items.length,done:0,saved:0,skipped:0,failed:0,examples:[],stopped:false});
    let pending=false;
    function step(){
      if(!busy())return;
      const state={...report()!},note=items[state.done];
      try{
        if(!pending){
          pending=read<boolean>(db.noteSource("folderCopy",note.name,JSON.stringify([note.id,note.revision,note.root,note.relative])));
          if(!pending)state.skipped++;
        }
        if(pending){
          if(!read<boolean|null>(db.noteSource("pollFolderCopy","",""))){timer=setTimeout(step,70);return;}
          state.saved++;
        }
      }catch(e){
        state.failed++;
        if(state.examples.length<3)state.examples=[...state.examples,note.relative+" · "+reason(e)];
      }
      pending=false;
      state.done++;
      report.set(state);
      if(state.done===state.total)stop(false);
      else timer=setTimeout(step,0);
    }
    timer=setTimeout(step,0);
  }
  return {busy,report,start,stop:()=>stop(),clear:()=>{stop();report.set(null);}};
}
