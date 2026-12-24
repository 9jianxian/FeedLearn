import { batch } from "nsh";
import type { Glyph } from "../Art";
import { tr,local as t } from "./i18n";
import type { createReader } from "../reader";

type Reader=ReturnType<typeof createReader>;
export type Entry={id:string;title:string;icon:Glyph;active:boolean;go:()=>void};
export function libraryEntries(r:Reader,study=false):Entry[]{
  const s=r.study;
  function go(run:()=>void){
    // Commit the route change together. The shared dialog stays mounted.
    batch(()=>{
      if(study)s.close();
      if(r.overlay())r.close();
      run();
    });
  }
  const source=(id:string,title:string,icon:Glyph,run:()=>void):Entry=>({
    id:"library-"+id,title,icon,active:!study&&r.overlay()===id,go:()=>{if(study||r.overlay()!==id)go(run);}
  });
  const tab=(id:ReturnType<typeof s.tab>,title:string,icon:Glyph):Entry=>({
    id:"study-"+id,title,icon,active:study&&s.tab()===id,go:()=>{if(study){if(s.tab()!==id)s.show(id);}else go(()=>s.open(id));}
  });
  return [
    source("notes",tr("笔记管理"),"library",r.notes.open),
    source("folder",tr("文件夹管理"),"folder",r.folder.open),
    source("feeds",tr("订阅管理"),"rss",r.feeds.open),
    source("archive",tr("归档卡片"),"archive",()=>r.openArchives()),
    tab("cards",tr("卡片管理"),"stream"),tab("labels",t("卡片标签与分类","Tags & categories"),"bookmark"),
    tab("marks",tr("高亮与批注"),"edit"),tab("stats",tr("阅读统计"),"chart"),
  ];
}
