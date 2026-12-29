export type Label=[number,"tag"|"folder",string,number];
type Data={labels:Label[];members:[number,number][]};
export const parentPath=(path:string)=>path.slice(0,Math.max(0,path.lastIndexOf("/")));
export const leaf=(path:string)=>path.split("/").pop()!;
// Older libraries allow a path with no explicit parent. Nest it under
// the closest real ancestor and retain its full relative name.
export function labelIndex(data:Data,allowed?:Set<number>){
  const paths=new Map<string,number>(),groups=new Map<number,Label[]>(),parent=new Map<number,number>();
  const members=new Map<number,Set<number>>(),assigned=new Set<number>();
  for(const [id,kind,name] of data.labels){
    if(kind==="folder")paths.set(name,id);
    members.set(id,new Set());
  }
  for(const label of data.labels){
    if(label[1]!=="folder")continue;
    let path=parentPath(label[2]);
    while(path&&!paths.has(path))path=parentPath(path);
    const id=paths.get(path)??0;
    parent.set(label[0],id);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(label);
  }
  for(const [card,id] of data.members){
    if(allowed&&!allowed.has(card))continue;
    if(parent.has(id))assigned.add(card);
    for(let i=id;i;i=parent.get(i)??0)members.get(i)?.add(card);
  }
  if(allowed)members.set(-1,new Set([...allowed].filter(id=>!assigned.has(id))));
  function rows(kind:Label[1],query:string,folded:Set<number>){
    const term=query.trim().toLowerCase();
    const out:{label:Label;title:string;depth:number;branch:boolean}[]=[];
    if(kind==="tag"||term){
      for(const label of data.labels)if(label[1]===kind&&label[2].toLowerCase().includes(term))
        out.push({label,title:label[2],depth:0,branch:false});
    }else{
      function visit(id:number,prefix:string,depth:number){
        for(const label of groups.get(id)??[]){
          const key=label[0];
          out.push({label,title:label[2].slice(prefix.length),depth,branch:groups.has(key)});
          if(!folded.has(key))visit(key,label[2]+"/",depth+1);
        }
      }
      visit(0,"",0);
    }
    return out;
  }
  return {rows,members,groups};
}
