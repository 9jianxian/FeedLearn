import {Scroll,signal,View} from "nsh";
import {TextView,type TextViewDocument,type TextViewStyles,type TextViewTable} from "nsh/base";
import {palette as c} from "../../Ui";
import {HorizontalBlock,type HorizontalEdges} from "./HorizontalBlock";

// Keep a single selectable copy of every cell. The ranges are still measured
// against the complete Markdown block, including its tab and row separators.
export function ReadingTable(p:{table:TextViewTable;plain:string;base:number;font:number;edges?:HorizontalEdges;
  column:()=>number|null;index:number;render:(document:()=>TextViewDocument,base:number,end:number,styles:TextViewStyles)=>ReturnType<typeof TextView>}){
  const x=signal(0),width=signal(0);
  const size=Math.max(14,p.font-2),columns=p.table.head.length;
  const widths=Array<number>(columns).fill(Math.round(size*5.6));
  let pos=p.base;
  const rows=[p.table.head,...(p.table.rows??[])].map(row=>row.map((cell,j)=>{
    const doc:TextViewDocument={blocks:[{type:"paragraph",content:cell.content}]};
    const value=TextView.plainText(doc);
    const start=value?Math.max(pos,p.plain.indexOf(value,pos)):pos;
    pos=start+value.length;
    const units=Array.from(value.slice(0,48)).reduce((n,ch)=>n+(ch.charCodeAt(0)<128 ? 0.58 : 1),0);
    widths[j]=Math.max(widths[j],Math.min(Math.ceil(units*size+28),size*(j===0?10:17)));
    return {doc,start,end:pos};
  }));
  const total=widths.reduce((sum,w)=>sum+w,0);
  const grid=(start=0,end=rows.length)=><View style={{minWidth:"100%",width:Math.max(width(),total+1),flexShrink:0,
    borderTopWidth:start?0:1,borderLeftWidth:1,borderColor:c().line,left:!p.edges&&!start?-x():0}}>
    {rows.slice(start,end).map((cells,offset)=>{
      const i=offset+start;
      return <View testID={i?undefined:"table-head-"+p.index}
      style={{flexDirection:"row",position:!i&&p.edges?"sticky":"relative",top:0,zIndex:i?0:2,backgroundColor:i?c().surface:c().control}}>
      {cells.map((cell,j)=>{
        const align=p.table.align?.[j];
        const first=j===0;
        const fixed=()=>first&&width()>220;
        const w=()=>widths[j]+Math.max(0,(width()-total-2)/columns);
        const styles=():TextViewStyles=>({root:{fontSize:size,lineHeight:Math.ceil(size*1.5),color:i?c().body:c().ink,fontWeight:i?"400":"600",
          textAlign:align==="right"||align==="center"?align:"left"},paragraph:{marginVertical:0,marginBottom:0}});
        return <View testID={first?"table-key-"+p.index+"-"+i:undefined}
          style={{width:w(),flexShrink:0,justifyContent:"center",paddingHorizontal:10,paddingVertical:9,
            borderBottomWidth:1,borderRightWidth:1,borderColor:c().line,backgroundColor:i?c().surface:c().control,
            zIndex:first?1:0,position:fixed()&&!p.edges&&i?"sticky":"relative",left:fixed()&&(p.edges||!i)?x():0}}>
          {cell.end>cell.start?p.render(()=>cell.doc,cell.start,cell.end,styles()):null}
        </View>;
      })}
    </View>;})}
  </View>;
  return <View style={{width:"100%"}} onLayout={e=>width.set(e.bounds.size.width)}>
    {p.edges?<HorizontalBlock table index={p.index} edges={p.edges} scrollX={v=>x.set(v)} column={p.column}>{grid()}</HorizontalBlock>:
      <View>
        <View style={{position:"sticky",top:0,zIndex:2,overflow:"hidden"}}>{grid(0,1)}</View>
        <Scroll horizontal onScroll={e=>x.set(e.offset.x)} scrollEventThrottle={16} style={{flexGrow:0}}>{grid(1)}</Scroll>
      </View>}
  </View>;
}
