import {tr,local as t} from "../i18n";
import type {Glyph} from "../../Art";
import type {createReader} from "../../reader";

export type Page=ReturnType<ReturnType<typeof createReader>["settingsPage"]>;
type Item={id:Page;label:string;icon:Glyph;keywords:string[]};
export function catalog(phone=false):Item[]{
  const pages:Item[]=[
    {id:"general",label:phone?t("外观与语言","Appearance and language"):tr("通用"),icon:"settings",
      keywords:["外观 语言 深色 浅色 主题 跟随系统 English 中文 暗色 theme dark language",phone?"":"托盘 退出 关闭 窗口 tray quit"]},
    {id:"reading",label:tr("阅读排版"),icon:"book",keywords:["字号 字体 行距 纸张 护眼 纯黑 字距 段距 页边距 首行缩进 工具栏 自动隐藏 段落 对齐 背景 OLED font spacing paper",phone?"浮窗 长按 触感 震动 渐隐 haptic hold fade":"正文宽度 回顾 回想 width recall"]},
    {id:"keys",label:tr("快捷键"),icon:"keys",keywords:["键盘 按键 快速打开 keyboard shortcut"]},
    {id:"mix",label:phone?tr("来源配额"):tr("混合阅读"),icon:phone?"stream":"shuffle",keywords:["混合 来源 配额 比例 订阅 文章 RSS quota mix"]},
    {id:"images",label:tr("图片与缓存"),icon:"photos",keywords:["缓存 插图 清空 清理 上限 容量 不限 下载 图片 image cache limit"]},
    {id:"data",label:phone?t("数据管理与 WebDAV","Data and WebDAV"):tr("数据管理"),icon:"backup",
      keywords:["空间 回收站 缓存 清空 清理 storage trash cache 备份 数据 恢复 日志 同步 迁移 目录 知识库 更新 版本 导出 WebDAV ZIP sync backup log update"]},
  ];
  if(!phone)return pages;
  return (["general","reading","images","mix","data"] as const).map(id=>pages.find(page=>page.id===id)!);
}
export function matchesSetting(page:Item,query:string){
  const text=[page.label,...page.keywords].join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word=>text.includes(word));
}
