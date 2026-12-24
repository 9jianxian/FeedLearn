import {mount,signal,Text,untracked,View} from "nsh";
import {Window} from "nsh/desktop";
import {createReader} from "../reader";

function Folder(){
  const reader=untracked(()=>createReader());
  const f=reader.folder,w=f.watch,status=signal("ready");
  let root="",initial=0,identity=0;
  function check(){
    initial=reader.current()!.id;
    reader.choose("feed","",initial);
    const c=reader.cards().find(item=>item.title==="旧章节")!;
    identity=c.id;
    f.open();
    root=f.roots()[0];
    reader.close();
    w.toggle(root);
    function observed(){
      if(w.busy()){setTimeout(observed,100);return;}
      if(w.error()||w.pending()[0]?.changes!==1||w.automatic().has(root))throw new Error("Watch default");
      reader.choose("feed","",identity);
      if(reader.current()?.summary!=="旧内容")throw new Error("Changed without consent");
      reader.choose("feed","",initial);
      status.set("observed");
    }
    observed();
  }
  function enable(){
    w.toggleAuto(root);
    w.check(false);
    function verify(){
      if(w.busy()||f.scanning()){setTimeout(verify,100);return;}
      if(reader.current()?.id!==initial||w.pending().length||f.scanError())throw new Error("Update failed or changed reading position "+w.error()+f.scanError());
      reader.choose("feed","",identity);
      if(reader.current()?.summary!=="旧内容，补充说明")throw new Error("Missing current content on original ID");
      w.toggle(root);
      if(w.automatic().has(root))throw new Error("Consent remained after disabling watch");
      status.set("applied");
    }
    verify();
  }
  return <View><Text>{status()}</Text><View testID="check" onPress={check}><Text>check</Text></View>
    <View testID="enable" onPress={enable}><Text>enable</Text></View></View>;
}
mount(()=><Window id="main" title="FeedLearn folder test">{Folder}</Window>);
