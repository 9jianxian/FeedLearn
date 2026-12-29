import { batch } from "nsh";
import type { Glyph } from "../Art";
import { tr,local as t } from "./i18n";
import type { createReader } from "../reader";

type Reader=ReturnType<typeof createReader>;
export type Entry={id:string;title:string;icon:Glyph;active:boolean;go:()=>void};
export function libraryEntries(r:Reader,study=false):Entry[]{
  const actions=libraryActions(r,study);
  const shelf:Entry={id:"bookshelf",title:t("书架","Bookshelf"),icon:"library",
    active:!study&&r.bookshelf()&&!r.duplicates(),go:()=>{if(study)r.study.close();r.openShelf();}};
  const duplicates:Entry={id:"manage-duplicates",title:t("内容查重","Duplicates"),icon:"search",
    active:!study&&r.duplicates(),go:()=>{if(study)r.study.close();r.openShelf();r.bookshelf.set(false);r.duplicates.set(true);}};
  return [shelf,actions.notes,actions.feeds,actions.cards,actions.labels,duplicates,actions.archive,actions.marks,actions.stats];
}

export function libraryActions(r:Reader,study=false){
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
    id:"library-"+id,title,icon,active:!study&&(r.overlay()===id||id==="notes"&&r.overlay()==="folder")&&!(id==="notes"&&(r.bookshelf()||r.duplicates())),
    go:()=>{if(study||r.overlay()!==id||r.bookshelf()||r.duplicates())go(run);}
  });
  const tab=(id:ReturnType<typeof s.tab>,title:string,icon:Glyph):Entry=>({
    id:"study-"+id,title,icon,active:study&&s.tab()===id,go:()=>{if(study){if(s.tab()!==id)s.show(id);}else go(()=>s.open(id));}
  });
  return {
    notes:source("notes",t("本地来源","Local sources"),"folder",r.notes.open),
    feeds:source("feeds",tr("订阅管理"),"rss",r.feeds.open),
    archive:source("archive",tr("归档卡片"),"archive",()=>r.openArchives()),
    cards:tab("cards",tr("卡片管理"),"stream"),
    labels:tab("labels",t("标签与收藏夹","Tags & folders"),"bookmark"),
    marks:tab("marks",t("我的摘录","My excerpts"),"edit"),
    stats:tab("stats",tr("阅读统计"),"chart"),
  };
}
