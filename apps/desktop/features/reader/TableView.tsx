import {computed,List,Scroll,signal,Text,View,windowSize} from "nsh";
import {Dialog,TextView,type TextViewTable} from "nsh/base";
import {Button,palette as c,row,small} from "../../Ui";
import {local as t} from "../i18n";

type Cells=TextViewTable["head"];
const plain=(cells:Cells)=>cells.map(cell=>TextView.plainText({blocks:[{type:"paragraph",content:cell.content}]}));

// The outer scroll moves the header and body together. Only the rows scroll vertically.
export function TableView(p:{table?:TextViewTable;pdf?:string}){
  const open=signal(false);
  const rows=computed(()=>{
    if(!open())return [];
    if(p.pdf)return p.pdf.trimEnd().split("\n").map(line=>line.split("\t"));
    const table=p.table!;
    return [plain(table.head),...(table.rows??[]).map(plain)];
  });
  const body=computed(()=>rows().slice(1));
  const widths=computed(()=>{
    const widths:number[]=[];
    for(const cells of rows())cells.forEach((s,j)=>widths[j]=Math.max(widths[j]??90,Math.min(290,26+s.length*13)));
    return widths;
  });
  const cells=(values:string[],header=false)=><View style={{flexDirection:"row",backgroundColor:header?c().control:c().surface}}>
    {widths().map((width,j)=><Text style={{width,padding:10,fontSize:15,lineHeight:23,fontWeight:header?"600":"400",
      color:header?c().ink:c().body,borderRightWidth:1,borderBottomWidth:1,borderColor:c().line,userSelect:"text"}}>{values[j]??""}</Text>)}
  </View>;
  return <View style={{alignItems:"flex-end",paddingVertical:4}}>
    <Button id="table-expand" label={t("展开表格","Expand table")} press={()=>open.set(true)}/>
    {open()?<Dialog open onOpenChange={e=>open.set(e.open)} style={{alignItems:"center",justifyContent:"center"}} backdropStyle={{backgroundColor:c().dim}}>
      <View testID="table-view" style={{backgroundColor:c().surface,width:"96%",maxWidth:1400,height:windowSize().height*0.84,borderRadius:12,overflow:"hidden"}}>
        <Scroll horizontal style={{flex:1}}>
          <View style={{width:widths().reduce((n,w)=>n+w,0),height:"100%"}}>
            {cells(rows()[0]??[],true)}
            <List each={body()} estimatedItemSize={48} style={{flex:1}}>{item=>cells(item())}</List>
          </View>
        </Scroll>
        <View style={{...row,padding:10,borderTopWidth:1,borderColor:c().line}}>
          <Text style={{...small(),flex:1}}>{body().length+t(" 行 · "," rows · ")+widths().length+t(" 列"," columns")}</Text>
          <Button id="table-close" label={t("关闭","Close")} press={()=>open.set(false)}/>
        </View>
      </View>
    </Dialog>:null}
  </View>;
}
