# FeedLearn 开发进度

**当前版本**　0.7.0 Windows 开发预览，构建号 17。**文档版本**　3.0。**数据库版本**　6。

## v0.7.0 交接

- [M7-01](docs/tasks/M7/README.md) 支持在“导入笔记”选择单份文本型 PDF。逐页提取、进度与取消、跳页提示、按卡预览、同名更新和备份恢复均已接入。单份最多 32 MiB、1500 页、8 MiB 提取正文和 5000 张卡。
- [独立提取器](crates/feedlearn-pdf/src/lib.rs)使用纯 Rust。页码和长页分段写入现有 `trail`。只保存提取文字和相关元数据，原件需自行保留。跳过页面的更新不能归档活动卡或替换其正文。数据库及迁移包格式不变。
- 仍需人工核对复杂排版和字体。暂不支持 OCR、加密文件、按章节或页码选择、文件夹批量 PDF 及打开原文件。使用自选目录请保留 EXE 旁的 `FeedLearn-*.local`。见[恢复说明](docs/03-数据库设计.md)。

## 本地便携包

按 `release` 范围合并验证，记录见 `.tools/verify/20261220-204924-564/`。79 项 Rust 回归通过，后补正文覆盖保护用例并重跑全部 7 项 PDF 集成测试，去重后合计 80 项。26 项无头测试和 4 项 Windows 用例通过。中断后从类型检查和 Windows 宿主续跑。6000 次翻页、30 张截图、500 次 Windows 代理按键及万张卡片更新通过。另复核 7 份合成 PDF。无头测试使用虚拟选择器，Windows 截图在选择器返回位置注入合成 PDF，未手动操作系统文件选择框。

两个包均单独解压，用合成资料核对全新启动、旧库迁移和自选路径重开，检查资源、版本、数据库完整性和原库哈希。测试窗口隐藏时由脚本停止对应进程，未验证手动退出。真实 WebDAV 服务、实体触控板、高 DPI 和干净机器仍需现场验证。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.7.0-windows.zip | 37.84 MiB | 90.73 MiB | 69.09 MiB | `FF628F68A60288FAF9DAF518D6424319C972DF90CCB06356E4F5E5A7D23C85CA` |
| FeedLearn-0.7.0-windows-compact.zip | 11.51 MiB | 22.84 MiB | 22.64 MiB | `84AEB24ECF54CED045BDB4B173AF1B39539FFB3625540F660D61F4A749A344F9` |

精简包为实验性构建。两个包均未签名，未上传。本机没有 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M7-02](docs/tasks/README.md)，设计章节、页码范围与单文件切分设置。缩小选择范围时要区分未选择的页和已删除的内容。

## 已保留的历史成果

- v0.6.1 和 v0.6.2 合并交付。拆分桌面模块、统一文本解析与后台任务，完成 [PDF 引擎对照](docs/performance/v0.6.2-pdf.md)。见 [M6](docs/tasks/M6/README.md) 和 Git 提交 `229709c`。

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
