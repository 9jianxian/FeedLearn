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
    source("notes",r.phone?tr("笔记管理"):t("全部笔记","Notes"),"library",r.phone||r.notes.query()||r.notes.filter()!=="all"?r.notes.open:r.openShelf),
    source("folder",tr("文件夹管理"),"folder",r.folder.open),
    source("feeds",tr("订阅管理"),"rss",r.feeds.open),
    source("archive",tr("归档卡片"),"archive",()=>r.openArchives()),
    tab("cards",tr("卡片管理"),"stream"),tab("labels",t("标签与收藏夹","Tags & folders"),"bookmark"),
    tab("marks",t("我的摘录","My excerpts"),"edit"),tab("stats",tr("阅读统计"),"chart"),
  ];
}
