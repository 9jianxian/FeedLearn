import {tr,local as t} from "../i18n";
import type {Glyph} from "../../Art";
import type {createReader} from "../../reader";

export type Page=ReturnType<ReturnType<typeof createReader>["settingsPage"]>;
type Item={id:Page;label:string;icon:Glyph;keywords:string[]};
export function catalog(phone=false):Item[]{
  const pages:Item[]=[
    {id:"general",label:tr("通用"),icon:"settings",
      keywords:["外观 语言 深色 浅色 主题 跟随系统 English 中文 暗色 theme dark language appearance",phone?"":"托盘 退出 关闭 启动 窗口 tray quit"]},
    {id:"reading",label:t("阅读设置","Reading"),icon:"book",keywords:["阅读排版 行为 字号 字体 行距 纸张 护眼 纯黑 字距 段距 页边距 首行缩进 工具栏 自动隐藏 段落 对齐 背景 OLED font spacing paper typography",phone?"浮窗 悬浮 长按 触感 震动 渐隐 haptic hold fade":"正文宽度 回顾 回想 width recall"]},
    {id:"mix",label:t("内容与订阅","Content & feeds"),icon:"rss",keywords:["混合阅读 来源配额 比例 订阅刷新 定时 自动刷新 文章 RSS quota mix refresh interval"]},
    {id:"images",label:t("图片与离线","Images & offline"),icon:"photos",keywords:["插图 自动加载 在线 下载 离线缓存 网络图片 image download"]},
    {id:"space",label:t("存储空间","Storage"),icon:"archive",keywords:["空间与回收站 图片缓存 清空 清理 上限 容量 不限 附件 用量 storage trash cache limit"]},
    {id:"data",label:t("备份与同步","Backup & sync"),icon:"backup",
      keywords:["数据管理 本机恢复点 自动备份 策略 同步 迁移 目录 知识库 切换 导出 WebDAV ZIP sync backup restore library",phone?"":"快照 位置 snapshot folder"]},
    {id:"keys",label:tr("快捷键"),icon:"keys",keywords:["键盘 按键 快速打开 keyboard shortcut"]},
    {id:"about",label:t("关于与诊断","About & diagnostics"),icon:"memo",keywords:["运行日志 本版说明 版本记录 许可 检查更新 问题 log update version license GPL FeedLearn"]},
  ];
  return pages.filter(page=>!phone||page.id!=="keys");
}
export function matchesSetting(page:Item,query:string){
  const text=[page.label,...page.keywords].join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word=>text.includes(word));
}
