import {cleanup,Image,Text,View} from "nsh";
import type {Card,createReader} from "../../reader";
import { Button,small } from "../../Ui";
import {local as t} from "../i18n";
import {TextView} from "nsh/base";
import {NoteText,noteStyles,noteDocument} from "./NoteText";
import {displayExcerpt} from "./rounds";
import {richMarkdown} from "./pictures";
import type {bookMedia} from "./bookMedia";
import type {HorizontalEdges} from "./HorizontalBlock";

export function BookText(p:{card:Card;text:string;r:ReturnType<typeof createReader>;media:ReturnType<typeof bookMedia>;horizontal?:HorizontalEdges}){
  const {card,text,r,media}=p;
  const markdown=(raw:string,i=0)=>{
    const value=i?raw:displayExcerpt(raw,card.title);
    // The book heading replaces a duplicate Markdown heading. Persist offsets
    // against the same original text used by the card and review.
    const offset=raw===value?0:Math.max(0,TextView.plainText(noteDocument(raw)).lastIndexOf(TextView.plainText(noteDocument(value))));
    return <NoteText horizontal={p.horizontal} openWeb={r.openWeb} selectable markdown={value} styles={noteStyles(r)}
      study={r.study} bookCard={card.id} sourceOffset={offset} block={"md-"+i}/>;
  };
  if(!richMarkdown(card.name,text))return markdown(text);
  const blocks=media.section(card.id);
  cleanup(()=>media.remove(card.id));
  return <View style={{gap:10}}>
    {blocks.map((part,i)=>{
      const key=card.id+"/"+i;
      const image=()=>media.assets().get(key);
      if(part.text!==undefined)return markdown(part.text,i);
      if(!part.mermaid&&!part.src)return <Text style={small()}>{part.details??part.alert??""}</Text>;
      return <View style={{gap:6}}>
        {image()?<View testID={part.mermaid?"book-diagram-"+i:"book-art-"+key} role="button" onPress={()=>r.pictures.viewer.open({...image()!,title:part.alt||card.title})}
          style={{alignSelf:"center",width:"100%",maxWidth:Math.max(part.mermaid?320:1,image()!.width),backgroundColor:part.mermaid?"#ffffff":"transparent",cursor:"pointer"}}>
          <Image src={image()!.url} style={{width:"100%",aspectRatio:image()!.width/image()!.height}}/>
        </View>:media.failed().has(key)||part.host&&!part.saved&&!part.cached?
          <View style={{gap:6,alignItems:"flex-start"}}>
            <Text style={small()}>{part.mermaid?t("图表可在本节中查看","Open the section to view the diagram"):part.alt||t("插图暂不可用","Image unavailable")}</Text>
            <Button id={"book-rich-"+key} label={t("在本节中查看","Open section")} press={()=>{r.sectionView();if(card.id!==r.current()?.id)r.jumpChapter(card);}}/>
          </View>:<Text style={small()}>{t("加载图文…","Loading illustration…")}</Text>}
      </View>;
    })}
  </View>;
}
