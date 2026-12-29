import {computed,mount,signal,untracked,windowSize,View,Scroll,Text} from "nsh";
import {Window} from "nsh/desktop";
import {createReader} from "../reader";
import {NotesPanel} from "../NotesPanel";
import {MarkdownBody} from "../features/reader/MarkdownBody";
import {BookText,OriginalText} from "../features/reader/BookText";
import {parseSource} from "../features/reader/NoteText";

function Fixture(){
  const r=untracked(()=>createReader("",windowSize().width<550?{scope:"qa",selected:()=>{},restored:async()=>{}}:undefined));
  r.notes.imports.set(["a/first.md","ab/next.md","top.pdf"].map((relative,i)=>({
    id:100+i,revision:1,root:"library/Notes",relative,name:"Notes [1]/"+relative
  })));
  const images=untracked(()=>r.pictures.images());
  images.set(0,{width:480,height:1120,mime:"image/png",url:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII="});
  r.pictures.blocks.set([{src:"illustration.png",local:true}]);
  const mode=signal("sources"),text="![Illustration](illustration.png)";
  const card={...untracked(()=>r.current())!,id:1,name:"read.md",rss:false};
  const reader={...r,current:computed(()=>({...card,rss:mode()==="rss"}))};
  const media={...untracked(()=>r.bookMedia()),section:()=>[{src:"illustration.png"}],
    track:()=>{},remove:()=>{},add:()=>"-1/0"};
  media.assets.set(new Map([["1/0",images.get(0)!],["-1/0",images.get(0)!]]));
  return <View style={{flex:1}}>
    <View style={{flexDirection:"row",gap:10}}>
      {["image","rss","preview","book","original"].map(id=>
        <View testID={id+"-mode"} onPress={()=>mode.set(id)}><Text>{id}</Text></View>)}
    </View>
    {mode()!=="sources"?<Scroll testID="image-scroll" style={{flex:1}} onScroll={()=>r.pictures.zoomTip.set(null)}>
      {mode()==="book"?<BookText r={r} card={card} text={text} media={media}/>:
        mode()==="original"?<OriginalText r={r} card={card} index={0} media={media} document={parseSource(text)} query="" anchor={()=>false}/>:
        <MarkdownBody r={reader} compact={()=>false} preview={mode()==="preview"}/>}
      <View style={{height:700}}/>
    </Scroll>:<NotesPanel r={r}/>}
  </View>;
}
mount(()=><Window id="main" title="Local sources">{Fixture}</Window>);
