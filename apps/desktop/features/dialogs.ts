import { computed,windowSize } from "nsh";
import type {createReader} from "../reader";
import {tr,local as t} from "./i18n";

export function dialogLayout(r:ReturnType<typeof createReader>,compact:()=>boolean){
  const workspace=computed(()=>r.study.opened()||["settings","notes","folder","feeds","archive","archiveDetail","preview","pdfOptions"].includes(r.overlay()));
  const dialogPadding=computed(()=>workspace()?0:compact()?14:36);
  const dialogMax=computed(()=>workspace()?windowSize().height:Math.min(760,Math.max(280,windowSize().height-dialogPadding()*2)));
  const dialogHeight=computed(()=>workspace()?dialogMax():undefined);
  const dialogTitle=computed(()=>{
    if(r.study.opened())return tr(({cards:"卡片管理",labels:"标签与收藏夹",marks:"我的摘录",stats:"阅读统计"} as const)[r.study.tab()]);
    switch(r.overlay()){
      case "pdfOptions":return tr("章节与切分");
      case "pdf":return tr("解析 PDF");
      case "notes":return r.notes.deleting().length?tr("删除笔记"):r.duplicates()?t("内容查重","Duplicates"):!r.phone&&r.bookshelf()?t("书架","Bookshelf"):r.notes.managed()?tr("插图管理"):t("本地来源","Local sources");
      case "feeds":
        if(r.feeds.removing())return tr("确认退订");
        if(r.feeds.scheduleOpen())return tr("自动刷新");
        return r.feeds.editing()?tr("解析设置"):tr("订阅管理");
      case "folder":return r.folder.scan()?.repairing?t("迁移原件位置","Relocate originals"):r.folder.scan()||r.folder.scanning()?t("检查更新","Review changes"):t("添加文件夹","Add folder");
      case "preview":return r.draft()?.revision?tr("更新预览"):tr("导入预览");
      case "search":return tr("搜索卡片");
      case "archive":return tr("归档卡片");
      case "archiveDetail":return r.archiveSelected()?.title??tr("归档正文");
      default:return "FeedLearn";
    }
  });
  return {workspace,dialogPadding,dialogMax,dialogHeight,dialogTitle};
}
