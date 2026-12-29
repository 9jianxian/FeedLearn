import {cleanup,signal,Image,Text,View} from "nsh";
import type {Card,createReader} from "../../reader";
import { clickable, Button,palette,small } from "../../Ui";
import {local as t} from "../i18n";
import {TextView} from "nsh/base";
import {AnnotatedText} from "./AnnotatedText";
import {NoteText,noteStyles,noteDocument,readingStyles} from "./NoteText";
import {displayExcerpt} from "./rounds";
import {PdfText} from "./PdfText";
import {ZoomTarget} from "./ZoomTarget";
import {Callout} from "./Callout";
import {FootnoteRow,footnoteColor,type FootnoteEntry} from "./Footnotes";
import {richMarkdown} from "./pictures";
import type {bookMedia} from "./bookMedia";
import type {HorizontalEdges} from "./HorizontalBlock";

export function BookText(p:{card:Card;text:string;r:ReturnType<typeof createReader>;media:ReturnType<typeof bookMedia>;horizontal?:HorizontalEdges;}){
  const {card,text,r,media}=p;
  const pdf=/\.pdf$/i.test(card.name);
  const slot=card.id;
  const markdown=(raw:string,i=0)=>{
    const value=i?raw:displayExcerpt(raw,card.title);
    // The book heading replaces a duplicate Markdown heading. Persist offsets
    // against the same original text used by the card and review.
    const offset=raw===value?0:Math.max(0,TextView.plainText(noteDocument(raw)).lastIndexOf(TextView.plainText(noteDocument(value))));
    return <NoteText horizontal={p.horizontal} openWeb={r.openWeb} selectable markdown={value} styles={noteStyles(r)}
      study={r.study} bookCard={card.id} sourceOffset={offset} block={"md-"+i}/>;
  };
  if(!pdf&&!richMarkdown(card.name,text))return markdown(text);
  const blocks=media.section(card.id);
  cleanup(()=>media.remove(slot));
  if(pdf&&!blocks.some(b=>b.src))return <PdfText r={r} bookCard={card} compact={()=>false} text={()=>text}/>;
  function group(start:number,end:number,depth:number):ReturnType<typeof View>{
    const visible:number[]=[];
    for(let i=start;i<end;){
      visible.push(i);
      const until=blocks[i].until;
      i=until&&until>i&&until<=end&&depth<24?until:i+1;
    }
    return <View style={{gap:10}}>
    {visible.map(i=>{
      const part=blocks[i];
      if(part.until&&part.until>i&&part.until<=end&&depth<24){
        const expanded=signal(!!part.open);
        return <View style={{borderWidth:1,borderColor:palette().line,borderRadius:8,overflow:"hidden"}}>
          <View role="button" testID={"book-fold-"+card.id+"-"+i} onPress={()=>expanded.set(!expanded())}
            accessibilityState={{expanded:expanded()}} style={{padding:12,backgroundColor:palette().control,...clickable}}>
            <Text style={{fontSize:15,fontWeight:"600",color:palette().ink}}>{(expanded()?"⌄  ":"›  ")+(part.details||t("详细内容","Details"))}</Text>
          </View>
          {expanded()?<View style={{padding:r.phone?8:14}}>{group(i+1,part.until,depth+1)}</View>:null}
        </View>;
      }
      const key=slot+"/"+i;
      const image=()=>media.assets().get(key);
      const size=r.pictures.dimensions(key);
      if(part.text!==undefined){
        if(pdf)return <PdfText r={r} bookCard={card} block={"pdf-"+i} compact={()=>false} text={()=>part.text!}/>;
        if(part.alert)return <Callout kind={part.alert}>{markdown(part.text,i)}</Callout>;
        return markdown(part.text,i);
      }
      if(!part.mermaid&&!part.src)return <Text style={small()}>{part.details??part.alert??""}</Text>;
      return <View ref={node=>media.track(key,node)} style={{gap:6}}>
        {image()?<ZoomTarget pictures={r.pictures} id={part.mermaid?"book-diagram-"+i:"book-art-"+key} open={()=>r.pictures.viewer.open({...image()!,title:part.alt||card.title})}
          style={{alignSelf:"center",width:"100%",maxWidth:Math.max(part.mermaid?320:1,image()!.width),backgroundColor:part.mermaid?"#ffffff":"transparent",cursor:"pointer"}}>
          <Image src={image()!.url} style={{width:"100%",aspectRatio:image()!.width/image()!.height}}/>
        </ZoomTarget>:media.failed().has(key)?
          <View style={{gap:6,alignItems:"flex-start"}}>
            <Text style={small()}>{part.host||part.alt||t("插图暂不可用","Image unavailable")}</Text>
            {media.canRetry(key)?<Button id={"book-rich-"+key} label={part.host?t("加载网络图片","Load remote image"):t("重试","Retry")} press={()=>media.retry(key)}/>:null}
          </View>:<View accessibilityLabel={t("加载图文…","Loading illustration…")} style={{width:"100%",alignSelf:"center",borderRadius:6,
            maxWidth:size?Math.max(part.mermaid?320:1,size.width):undefined,backgroundColor:palette().raised,
            height:size?undefined:136,aspectRatio:size?size.width/size.height:undefined}}/>}
      </View>;
    })}
    </View>;
  }
  return group(0,blocks.length,0);
}

export function OriginalText(p:{r:ReturnType<typeof createReader>;card:Card;index:number;media:ReturnType<typeof bookMedia>;
  footnote?:FootnoteEntry;
  document:import("nsh/base").TextViewDocument;horizontal?:HorizontalEdges;anchor:(target:string)=>boolean;
  query:string;matches?:{start:number;end:number}[];chosen?:number}){
  const {r,media}=p,slot=-1-p.index;
  const ids=new Map<string,number>();
  cleanup(()=>media.remove(slot));
  function art(src:string,alt:string,diagram=false){
    const id=(diagram?"diagram:":"image:")+src;
    if(!ids.has(id))ids.set(id,ids.size);
    const host=/^https:\/\/([^/]+)/i.exec(src)?.[1];
    const key=media.add(p.card.id,slot,ids.get(id)!,diagram?{mermaid:src}:{src,host,alt});
    const image=()=>media.assets().get(key);
    const size=()=>r.pictures.dimensions(key);
    return <View ref={node=>media.track(key,node)} style={{width:"100%",gap:4}}>
      {image()?<ZoomTarget pictures={r.pictures} id={"source-image-"+key} open={()=>r.pictures.viewer.open({...image()!,title:alt||p.card.title})}
        style={{width:"100%",maxWidth:Math.max(diagram?320:1,image()!.width),alignSelf:"center",backgroundColor:diagram?"#ffffff":"transparent",cursor:"pointer"}}>
        <Image src={image()!.url} style={{width:"100%",aspectRatio:image()!.width/image()!.height}}/>
      </ZoomTarget>:media.failed().has(key)?diagram?<Text style={{...small(),userSelect:"text"}}>{src}</Text>:
        <View style={{alignItems:"flex-start",gap:4}}>
          <Text style={small()}>{alt||host||t("插图暂不可用","Image unavailable")}</Text>
          <Button id={"source-retry-"+key} label={host?t("加载网络图片","Load remote image"):t("选择图片目录","Choose image folder")} press={()=>media.retry(key)}/>
        </View>:<View style={{backgroundColor:palette().raised,height:size()?undefined:128,aspectRatio:size()?size()!.width/size()!.height:undefined}}/>}
    </View>;
  }
  const body=()=><AnnotatedText study={r.study} readOnly bookCard={p.card.id} block={"original-"+p.index} document={p.document}
    styles={{...readingStyles(noteStyles(r),r.phone),...(p.footnote?{link:{color:footnoteColor(),cursor:"pointer" as const},paragraph:{marginBottom:0}}:{})}}
    link={url=>void r.openWeb(url)} anchor={p.anchor} horizontal={p.horizontal}
    query={p.query} matches={p.matches} chosen={p.chosen} image={image=>art(image.src,image.alt??"")} diagram={code=>art(code,"Mermaid",true)}/>;
  return p.footnote?<FootnoteRow entry={p.footnote} first={p.footnote.number===1} size={r.appearance.type(false).fontSize}
    line={r.appearance.type(false).lineHeight}>{body()}</FootnoteRow>:body();
}
