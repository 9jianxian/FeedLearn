type Change={added:boolean;line:number;text:string};

// The preview is advisory. Keep the actual comparison and inheritance in core.
// Avoid allocating a quadratic matrix for large chapters or pasted tables.
export function changedLines(before:string,after:string){
  const split=(s:string)=>s.replace(/\r\n?/g,"\n").split("\n");
  const old=split(before),next=split(after);
  let i=0,a=old.length,b=next.length;
  while(i<a&&i<b&&old[i]===next[i])i++;
  while(i<a&&i<b&&old[a-1]===next[b-1]){a--;b--;}
  const start=i,width=b-i+1,size=(a-i+1)*width;
  const preview:Change[]=[];
  const index=(left:number,right:number)=>(left-start)*width+right-start;
  const table=size<=100000?new Uint32Array(size):null;
  if(table)for(let x=a-1;x>=i;x--)for(let y=b-1;y>=i;y--){
    table[index(x,y)]=old[x]===next[y]?1+table[index(x+1,y+1)]:
      Math.max(table[index(x+1,y)],table[index(x,y+1)]);
  }
  let removed=0,added=0,j=i;
  while(i<a||j<b){
    if(table&&i<a&&j<b&&old[i]===next[j]){i++;j++;continue;}
    const insert=i===a||j<b&&!!table&&table[index(i,j+1)]>table[index(i+1,j)];
    const pos=insert?j++:i++;
    if((insert?added++:removed++)<3){
      const source=insert?next:old;
      const text=source[pos],other=insert?old:next;
      // Include the changed portion even when the first paragraph is very long.
      const prior=other[pos]??"";
      let first=0;
      while(first<text.length&&text[first]===prior[first])first++;
      const left=Math.max(0,Math.min(text.length-120,first-36));
      const excerpt=(left?"…":"")+text.slice(left,left+120)+(left+120<text.length?"…":"");
      preview.push({added:insert,line:pos+1,text:excerpt});
    }
  }
  return {preview,removed,added,coarse:!table};
}

export function unmatchedQuotes(body:string,marks:{quote:string}[]){
  const clean=(s:string)=>s.replace(/[\s*`_~]/g,"");
  const text=clean(body);
  return marks.filter(m=>m.quote.trim()&&!text.includes(clean(m.quote))).length;
}
