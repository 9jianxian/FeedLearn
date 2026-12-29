import {computed,effect,signal,untracked,View} from "nsh";
import type {Card,createReader} from "../../reader";
import {noteDocument,noteStyles,readingStyles} from "./NoteText";
import {AnnotatedText} from "./AnnotatedText";
import {appendReturn,FootnoteRow,footnoteColor,footnoteNavigation,references,type FootnoteEntry} from "./Footnotes";

type Reader=ReturnType<typeof createReader>;

// Split cards keep their definitions in the document metadata. Number by
// first use, never by the dictionary order of the author's Markdown labels.
export function splitFootnotes(r:Reader,chapters?:Card[],jump?:(index:number)=>void){
  const entries=signal(new Map<string,FootnoteEntry>());
  effect(()=>{
    const card=chapters?.[0]??r.current();
    const result=new Map<string,FootnoteEntry>();
    const meta=card&&!card.rss&&/\.(md|markdown)$/i.test(card.name)?r.study.context.info(card.id).meta:undefined;
    const definitions=meta?.footnotes;
    if(!definitions){if(untracked(()=>entries().size))entries.set(result);return;}
    const count=Object.keys(definitions).length,total=chapters?.length??1;
    let cursor=0,timer:ReturnType<typeof setTimeout>|undefined;
    function collect(){
      // Bound foreground work on long notes. Once all definitions are
      // accounted for no further chapter bodies are requested.
      const initial=cursor===0,before=result.size,stop=Math.min(cursor+12,total);
      while(cursor<stop&&result.size<count){
        const from=cursor++,text=chapters?r.sectionText(chapters[from].id):r.body();
        if(!text.includes("[^"))continue;
        for(const key of references(noteDocument(text,undefined,meta))){
          if(result.has(key)||typeof definitions?.[key]!=="string")continue;
          result.set(key,{key,number:result.size+1,from,to:total-1,body:definitions[key]});
        }
      }
      if(result.size!==before||initial&&untracked(()=>entries().size))entries.set(new Map(result));
      if(cursor<total&&result.size<count)timer=setTimeout(collect,16);
    }
    collect();
    return ()=>clearTimeout(timer);
  });
  return footnoteNavigation(entries,jump);
}

export function FootnoteList(p:{r:Reader;nav:ReturnType<typeof footnoteNavigation>;card:Card}){
  const {r}=p;
  const notes=computed(()=>[...p.nav.entries().values()]);
  const type=()=>r.appearance.type(false);
  const styles=computed(()=>({...readingStyles(noteStyles(r),r.phone),link:{color:footnoteColor(),cursor:"pointer" as const},paragraph:{marginBottom:0}}));
  return notes().length?<View testID="footnotes" style={{gap:6}}>
    {notes().map(entry=>{
      const meta=r.study.context.info(p.card.id).meta;
      const doc=noteDocument(entry.body!,[],meta);
      appendReturn(doc.blocks,entry.key);
      return <FootnoteRow entry={entry} first={entry.number===1} size={type().fontSize} line={type().lineHeight}>
        <AnnotatedText study={r.study} bookCard={p.card.id} readOnly block={"footnote-"+entry.number}
          document={doc} styles={styles()} horizontal={r.horizontal} link={url=>void r.openWeb(url)}/>
      </FootnoteRow>;
    })}
  </View>:null;
}
