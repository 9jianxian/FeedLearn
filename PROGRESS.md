# FeedLearn 开发进度

**当前版本**　0.1.0 Windows 开发预览。**文档版本**　3.0。**数据库版本**　1。

已完成从原始方案到本地桌面预览的第一轮开发。尚未进行正式发布。下一项是 [M1-03 系统文件选择器与真实笔记重启验收](docs/tasks/M1/README.md)。

## 已落地

- 保留 [2.0 原文](FeedLearn.md) 和初始 Git 历史，增加 [AI 约定](AGENTS.md)、[3.0 文档](docs/README.md) 与 [阶段任务](docs/tasks/README.md)。
- Rust 内核解析 Markdown、TXT，处理预览、同名来源更新、独立状态、续读和 SQLite 快照。
- Windows 使用 NSH 0.10.1 和 TSX，支持示例、单文件导入、浏览、筛选、搜索、详情和本地备份。
- GitHub 远端为 [9jianxian/FeedLearn](https://github.com/9jianxian/FeedLearn)，默认分支 `main`。仓库同步只包含源码、示例、文档与测试。

## 本轮验证记录

| 项目 | 结果 | 范围 |
| --- | --- | --- |
| Rust 内核 | 6 项通过 | 直接解析原提案、异常输入、重排、状态、快照重开 |
| 格式与静态检查 | 通过 | 核心工作区 rustfmt、Clippy，桌面扩展单独格式化 |
| 桌面类型检查 | 通过 | TypeScript 5.9.3，NSH 指定本地 tsc 同时检查 Rust 扩展 |
| 桌面无头测试 | 3 项通过 | 标记、筛选、快捷键、搜索、模拟文件选择、取消和确认导入 |
| Windows 窗口测试 | 2 项通过 | 真实窗口中的阅读操作、键盘和搜索；已查看 [首屏截图](docs/images/reader.png) |
| 打包与重启 | 通过 | ZIP 完整，隔离数据目录启动两次，库完整性为 ok，六张示例及六条状态未重复 |
| 原始文件 | 保留 | FeedLearn.md 的 SHA256 与开发前相同 |

验证环境为 Windows x64、Rust 1.100.1 GNU、GCC 16.2、NSH 0.10.1。本机 NSH 默认类型检查器下载遇到访问限制，改用项目缓存的 TypeScript。便携包未签名，未生成安装器。

## 保留的限制

- Windows 原生文件选择器未完成手工选取和中文路径端到端验收。导入逻辑用模拟选择器和真实 Rust 内核验证。
- 保存的是活动卡片 ID，重启不恢复筛选和洗牌顺序。文件来源按名称识别，归档卡没有恢复界面。
- 首屏仍读取全部摘要。1 万张卡、500 次翻页、滚轮方向、触控板、高 DPI 和干净机器运行待验证。
- 当前没有后台扫描、全文索引、WebDAV、RSS、PDF 或移动端。参见 [路线图](ROADMAP.md)。

## 接手方式

先执行 `git status --short --branch` 和 `git log -3 --oneline`，按 [开发约定](AGENTS.md) 运行检查。在 [M1 任务](docs/tasks/M1/README.md) 里取得验收样本，不使用用户的实际数据库进行恢复演练。
