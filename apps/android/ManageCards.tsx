import {keyboardFrame,safeArea,Text,View} from "nsh";
import {Cards} from "../desktop/features/study/Cards";
import {palette as c,small} from "../desktop/Ui";
import type {Props} from "./reader";

export function ManageCards(props:Props){
  const r=props.p.r;
  return <View style={{flex:1,paddingBottom:Math.max(0,keyboardFrame().height-safeArea().bottom)}}>
    {r.study.error()?<Text style={{...small(),color:c().danger}}>{r.study.error()}</Text>:null}
    <Cards r={r}/>
  </View>;
}
