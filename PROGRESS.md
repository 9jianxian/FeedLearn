# FeedLearn 开发进度

**当前版本**　0.6.2 Windows 开发预览，构建号 16。**文档版本**　3.0。**数据库版本**　6。

## v0.6.2 交接

- [M6-02 和 M6-03](docs/tasks/M6/README.md) 合并交付，未单独发布 0.6.1。阅读、导入、搜索、归档和备份视图已拆分，笔记、搜索、备份与存储选择状态有独立模块。继续通过阅读会话装配。边界见[当前架构](docs/02-技术架构设计.md)和[目标架构](docs/11-目标架构与演进规划.md)。
- Markdown 与 TXT 共用解析入口，保留既有切分、匹配和继承行为。搜索和文件夹扫描共用任务控制器，检查文件时可见进度。订阅与 WebDAV 各自的后台逻辑未改。
- [PDF 引擎实测](docs/performance/v0.6.2-pdf.md)用 7 份合成资料运行 70 次。两个引擎均出现双栏顺序错误。纯 Rust 探针还需处理图片页和加密文档，正式包不含 PDF 功能。
- 使用过自选目录的用户请保留 EXE 旁的 `FeedLearn-*.local`。见[恢复说明](docs/03-数据库设计.md)。真实 WebDAV 服务、实体触控板、高 DPI 和干净机器仍需现场验证。

## 本地便携包

按 `release` 范围合并验证，记录见 `.tools/verify/20261220-201810-931/`。73 项 Rust 测试通过。拆分阅读视图后首次回归发现滚轮节流失效，修复后从类型检查续跑，25 项无头和 4 项 Windows 用例通过。6000 次翻页、28 张截图、500 次 Windows 代理按键与万张卡片更新通过。另在 `.tools/compare062/` 对比 72 组新旧内核输入，切分、预览、收藏和导出一致。

两个包均单独解压，用合成资料核对全新启动、旧库迁移和自选路径重开，检查资源、版本、数据库完整性和原库哈希。测试窗口隐藏时由脚本停止对应进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.6.2-windows.zip | 36.70 MiB | 88.14 MiB | 66.51 MiB | `795CDFF5E39B9598EBEA243BB2A9CC134F279331745588617616475513078D9E` |
| FeedLearn-0.6.2-windows-compact.zip | 10.83 MiB | 21.58 MiB | 21.38 MiB | `870676F558572A94CC1A1F29F8F0C3BB3896FA30B69202D667ED1BC85D7DB20C` |

精简包为实验性构建。两包均未签名，未上传。当前环境没有 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M7-01](docs/tasks/README.md)，按[选型实测](docs/performance/v0.6.2-pdf.md)先验证逐页容错、加密识别和中文文本质量，再接入正式 PDF 预览。

## 已保留的历史成果

- v0.6.0 新增手动 WebDAV 版本备份、回读校验和独立库恢复，移除开发签名流程。见 [M6](docs/tasks/M6/README.md) 和 Git 提交 `42bc55a`。

- v0.5.3 支持启动失败后选择数据目录，增加图标和最小化到托盘。见 [M5](docs/tasks/M5/README.md) 和 Git 提交 `fbfab8d`。

- v0.5.2 将 Windows 默认库迁移到本机目录，见 [M5](docs/tasks/M5/README.md) 和 Git 提交 `2cf058f`。

- v0.5.1 增加笔记管理，统一阅读和管理入口。见 [M5](docs/tasks/M5/README.md) 和 Git 提交 `28bdb15`。

- v0.5.0 提供订阅定时刷新、退订清理及 JSON 整库迁移。见 [M4](docs/tasks/M4/README.md)、[M5](docs/tasks/M5/README.md) 和 Git 提交 `59e2ca3`。

- v0.4.1 补齐正文、摘要回退及逐源解析，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `cb1eeb6`。

- v0.4.0 引入 RSS、Atom 与 7∶3 混合阅读，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `10e7f99`。

- v0.3.0 引入全文检索、稍后再看与可选的智能回顾，见[性能记录](docs/performance/v0.3.0.md)和 Git 提交 `6acf044`。

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
