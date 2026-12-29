import {cleanup,context,Text,View,type ViewRef} from "nsh";
import type {TextViewBlock,TextViewDocument,TextViewInline} from "nsh/base";
import {palette,focusRing} from "../../Ui";
import {local as t} from "../i18n";
import {darkPaper} from "./Callout";
import type {NoteLink} from "./noteContext";

export const footnoteColor=()=>darkPaper()?"#83b7ff":"#125ebe";
export type FootnoteEntry={key:string;number:number;from:number;to:number;body?:string};
export const Footnotes=context<ReturnType<typeof footnoteNavigation>|undefined>(undefined);
export const FootnotePage=context(0);

// Read the same parsed inlines as the body, skipping code and link targets.
export function references(doc:TextViewDocument){
  const keys=new Set<string>();
  function walk(nodes:(TextViewBlock|TextViewInline)[]){
    for(const node of nodes){
      if(node.type==="custom"&&node.name==="library-link"){
        const link=node.data as NoteLink;
        if(link.kind==="footnote")keys.add(link.target.toLowerCase());
      }
      if(node.type==="details")walk(node.summary);
      if("content" in node&&node.content)walk(node.content);
      if("children" in node&&node.children)walk(node.children);
      if(node.type==="list")for(const item of node.items)walk(item.children);
      if(node.type==="table")for(const row of [node.head,...(node.rows??[])])for(const cell of row)walk(cell.content);
    }
  }
  walk(doc.blocks);
  return keys;
}

export function appendReturn(blocks:TextViewBlock[],key:string){
  const link:TextViewInline={type:"custom",name:"footnote-back",text:"",data:key};
  const last=blocks[blocks.length-1];
  if(last?.type==="paragraph")last.content.push(link);
  else blocks.push({type:"paragraph",content:[link]});
}

// The two ends of a link can be in different virtual list items. Keep only
// mounted nodes and a logical page for a reference that has scrolled away.
export function footnoteNavigation(entries:()=>Map<string,FootnoteEntry>,jump?:(page:number)=>void){
  const rows=new Map<string,ViewRef>(),markers=new Map<string,Map<ViewRef,number>>();
  const origins=new Map<string,{page:number;node?:ViewRef}>();
  let pending:{key:string;row:boolean;page:number}|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  cleanup(()=>clearTimeout(timer));
  function align(){
    if(!pending)return;
    const {key,page,row}=pending;
    const node=row?rows.get(key):origins.get(key)?.node??Array.from(markers.get(key)??[]).find(([,i])=>i===page)?.[0];
    if(!node)return;
    pending=undefined;
    node.reveal({vertical:"center",animated:false});
  }
  function move(key:string,page:number,row:boolean){
    clearTimeout(timer);
    pending={key,page,row};
    // A virtual list can keep a focused inline alive outside its visible
    // rows. Bring the logical row back first, then align its inline.
    if(jump){jump(page);timer=setTimeout(align,45);}
    else align();
  }
  function track(key:string,node:ViewRef,row=false,page=0){
    if(row)rows.set(key,node);
    else{
      if(!markers.has(key))markers.set(key,new Map());
      markers.get(key)!.set(node,page);
    }
    if(pending?.key===key&&pending.row===row&&(row||pending.page===page)){
      clearTimeout(timer);timer=setTimeout(align,45);
    }
    return ()=>{
      if(row){if(rows.get(key)===node)rows.delete(key);return;}
      const list=markers.get(key);
      list?.delete(node);
      if(!list?.size)markers.delete(key);
      const origin=origins.get(key);
      if(origin?.node===node)origin.node=undefined;
    };
  }
  function visit(key:string,node:ViewRef|undefined,page?:number){
    const entry=entries().get(key);
    if(!entry)return false;
    origins.set(key,{page:page??entry.from,node});
    if(!jump&&!rows.has(key))return false;
    move(key,entry.to,true);
    return true;
  }
  function back(key:string){
    const entry=entries().get(key),origin=origins.get(key);
    if(entry)move(key,origin?.page??entry.from,false);
  }
  return {entries,track,visit,back};
}

export function FootnoteRow(p:{entry:FootnoteEntry;first:boolean;size:number;line:number;children?:ReturnType<typeof View>}){
  const nav=Footnotes();
  let untrack:(()=>void)|undefined;
  cleanup(()=>untrack?.());
  return <View ref={node=>{untrack?.();untrack=nav?.track(p.entry.key,node,true);}} testID={"footnote-row-"+p.entry.number}
    style={{flexDirection:"row",alignItems:"flex-start",gap:10,borderTopColor:palette().line,
      borderTopWidth:p.first?1:0,paddingTop:p.first?16:0,marginTop:p.first?12:0}}>
    <Text style={{fontSize:p.size,lineHeight:p.line,fontVariant:"tabular-nums",textAlign:"right",minWidth:p.size*1.65,color:palette().muted}}>{p.entry.number+"."}</Text>
    <View style={{flex:1}}>{p.children}</View>
  </View>;
}

export function FootnoteReturn(p:{name:string;size:number}){
  const nav=Footnotes(),number=()=>nav?.entries().get(p.name)?.number;
  return <View testID={"footnote-back-"+number()} role="link" accessibilityLabel={t("返回脚注引用 ","Back to reference ")+number()}
    onPress={()=>nav?.back(p.name)} focusVisibleStyle={focusRing()} hoverStyle={{backgroundColor:palette().tint}}
    style={{verticalAlign:"middle",cursor:"pointer",userSelect:"none",paddingHorizontal:7,borderRadius:4}}>
    <Text style={{cursor:"pointer",fontSize:p.size,color:footnoteColor()}}>↩</Text>
  </View>;
}
