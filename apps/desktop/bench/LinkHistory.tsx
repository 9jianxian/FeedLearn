import {mount, Text, untracked, View} from "nsh";
import {Window} from "nsh/desktop";
import {createReader} from "../reader";

// Use a memory database and real chapter links without relying on text hit coordinates.
function LinkHistory(){
  const r=untracked(()=>createReader(""));
  const next=()=>{
    const chapter=r.chapterList()[r.chapterIndex()+1];
    if(chapter)void r.openWeb("#"+encodeURIComponent(chapter.title));
  };
  return <View style={{gap:12}}>
    <Text>{(r.overlay()||"card")+" "+(r.chapterIndex()+1)}</Text>
    <View testID="link" onPress={next}><Text>Next link</Text></View>
    <View testID="back" onPress={()=>r.navigateLink("back")}><Text>Back</Text></View>
    <View testID="forward" onPress={()=>r.navigateLink("forward")}><Text>Forward</Text></View>
  </View>;
}
mount(()=><Window id="main" title="Link history">{LinkHistory}</Window>);
