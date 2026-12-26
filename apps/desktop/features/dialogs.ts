import { computed,windowSize } from "nsh";
import type {createReader} from "../reader";
import {tr,local as t} from "./i18n";

export function dialogLayout(r:ReturnType<typeof createReader>,compact:()=>boolean){
  const workspace=computed(()=>r.study.opened()||["settings","notes","folder","feeds","archive","archiveDetail","preview","pdfOptions"].includes(r.overlay()));
  const dialogPadding=computed(()=>workspace()?0:compact()?14:36);
  const dialogMax=computed(()=>workspace()?windowSize().height:Math.min(760,Math.max(280,windowSize().height-dialogPadding()*2)));
  const dialogHeight=computed(()=>{
    if(workspace())return dialogMax();
    const cap=(size:number)=>Math.min(size,dialogMax());
    switch(r.overlay()){
      case "search":return cap(compact()?460:620);
      default:return undefined;
    }
  });
  const dialogTitle=computed(()=>{
    if(r.study.opened())return tr(({cards:"卡片管理",labels:"标签与收藏夹",marks:"高亮与批注",stats:"阅读统计"} as const)[r.study.tab()]);
    switch(r.overlay()){
      case "pdfOptions":return tr("章节与切分");
      case "pdf":return tr("解析 PDF");
      case "notes":return r.duplicates()?t("查重","Duplicates"):r.bookshelf()?t("我的资料","My library"):r.notes.deleting().length?tr("删除笔记"):tr("笔记管理");
      case "feeds":
        if(r.feeds.removing())return tr("确认退订");
        if(r.feeds.scheduleOpen())return tr("自动刷新");
        return r.feeds.editing()?tr("解析设置"):tr("订阅管理");
      case "folder":return tr("文件夹管理");
      case "preview":return r.draft()?.revision?tr("更新预览"):tr("导入预览");
      case "search":return tr("搜索卡片");
      case "archive":return tr("归档卡片");
      case "archiveDetail":return r.archiveSelected()?.title??tr("归档正文");
      default:return "FeedLearn";
    }
  });
  return {workspace,dialogPadding,dialogMax,dialogHeight,dialogTitle};
}
