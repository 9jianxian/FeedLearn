import type { Card } from "./library";

type PreferencesStore = {
  getItem(key:string):Promise<string|null>;
  setItem(key:string, value:string):Promise<void>;
};

type Entry = { id:number; fingerprint:number; y:number; page:number };
type Session = { entries:Entry[]; open:boolean; file:boolean; ordered:boolean };

// Do not persist note contents, names or article URLs. A changed card starts at the top.
export function fingerprint(c:Card, body:string) {
  let hash=5381;
  for(const text of [c.name,c.title,body])
    for(let i=0;i<text.length;i++)hash=(hash*33 ^ text.charCodeAt(i)) | 0;
  return hash;
}

export function createPosition(prefs:PreferencesStore, root:string, failed:()=>void) {
  const key="feedlearn.reading.v1:"+root;
  let state:Session={entries:[],open:false,file:false,ordered:false};
  let timer:number|undefined, dirty=false, saving=false, touched=false;
  function flush(){
    clearTimeout(timer);
    if(!dirty || saving)return;
    saving=true;
    dirty=false;
    void prefs.setItem(key,JSON.stringify(state)).catch(failed).then(()=>{
      saving=false;
      if(dirty)flush();
    });
  }
  function change(){
    dirty=true;
    clearTimeout(timer);
    timer=setTimeout(flush,280);
  }
  async function load(resume:(entry:Entry,file:boolean,ordered:boolean)=>void){
    try{
      const raw=await prefs.getItem(key);
      if(!raw || touched)return;
      const s:Session=JSON.parse(raw);
      if(!Array.isArray(s.entries) || s.entries.length>128 || !s.entries.every(e=>
        e && Number.isSafeInteger(e.id) && Number.isInteger(e.fingerprint) &&
        Number.isSafeInteger(e.y) && e.y>=0 && Number.isSafeInteger(e.page) && e.page>=0))return;
      state=s;
      if(s.open===true && s.entries[0])resume(s.entries[0],s.file===true,s.ordered===true);
    }catch{ /* Reading is still possible without device settings. */ }
  }
  function enter(c:Card,body:string,file:boolean,ordered:boolean){
    touched=true;
    const hash=fingerprint(c,body);
    const entry=state.entries.find(e=>e.id===c.id && e.fingerprint===hash) ??
      {id:c.id,fingerprint:hash,y:0,page:0};
    state={open:true,file,ordered,entries:[entry,...state.entries.filter(e=>e.id!==c.id).slice(0,127)]};
    change();
    flush();
  }
  function scroll(y:number){
    const entry=state.entries[0];
    if(!state.open || !entry || !Number.isFinite(y))return;
    const next=Math.max(0,Math.round(y));
    if(entry.y!==next){entry.y=next;change();}
  }
  function page(value:number){
    if(!state.open || !state.entries[0])return;
    state.entries[0].page=value;
    change();
  }
  function leave(){
    if(!state.open)return;
    state.open=false;
    change();
    flush();
  }
  function reset(){
    touched=true;
    state={entries:[],open:false,file:false,ordered:false};
    change();
    flush();
  }
  return {load,enter,leave,scroll,page,reset,flush,interrupt:()=>{touched=true;},
    y:()=>state.entries[0]?.y??0, lastPage:()=>state.entries[0]?.page??0};
}
