import { computed,windowSize } from "nsh";
import type {createReader} from "../reader";
import {tr} from "./i18n";

export function dialogLayout(r:ReturnType<typeof createReader>,compact:()=>boolean){
  const dialogPadding=computed(()=>compact()?14:36);
  const dialogMax=computed(()=>Math.min(760,Math.max(280,windowSize().height-dialogPadding()*2)));
  const dialogHeight=computed(()=>{
    const cap=(size:number)=>Math.min(size,dialogMax());
    switch(r.overlay()){
      case "settings":return cap(574);
      case "notes":return cap(r.notes.deleting().length?396:634);
      case "transfer":return cap(r.transfer.dav.visible()?615:490);
      case "pdfOptions":case "feeds":case "folder":case "archive":case "archiveDetail":return dialogMax();
      case "search":return cap(compact()?380:490);
      case "preview":return cap(compact()?470:670);
      default:return undefined;
    }
  });
  const dialogTitle=computed(()=>{
    switch(r.overlay()){
      case "pdfOptions":return tr("章节与切分");
      case "pdf":return tr("解析 PDF");
      case "notes":return r.notes.deleting().length?tr("删除笔记"):tr("笔记管理");
      case "transfer":return r.transfer.info()?tr("确认恢复知识库"):r.transfer.dav.visible()?tr("WebDAV 备份"):tr("备份与迁移");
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
  return {dialogPadding,dialogMax,dialogHeight,dialogTitle};
}
