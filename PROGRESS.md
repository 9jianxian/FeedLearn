# FeedLearn 开发进度

**当前版本**　0.7.2 Windows 开发预览，构建号 19。**文档版本**　3.0。**数据库版本**　7。

## v0.7.3 工程维护

- [工作区空间管理](docs/09-测试规范.md#工作区空间管理)接入验证流程。兼容构建共享缓存，成功后按校验记录轮换，失败现场保留。维护编号仅用于开发脚本，桌面包、数据库和构建号不变。下一项仍为 M8-01。
- 隔离清理测试通过。共享缓存下记录到 85 项 Rust 测试、28 项桌面测试、6000 次翻页及双包共 6 次启动成功。性能测试本次未采到内存样本。启动副本回收约 92.5 MiB，两个原包校验一致。单项核心验证确认自动统计与轮换入口可用。PDF 对照样本已回收，两种探针的差异与[已有记录](docs/performance/v0.6.2-pdf.md)一致。本轮未重打包或重跑完整 Windows 专项。

## v0.7.2 交接

- [M7-02 和 M7-03](docs/tasks/M7/README.md) 一起交付。支持 PDF 书签多选、指定页码、按文件保存字数和切分方式。缩小范围时保留未选页的旧卡和标记。PDF 限制提高至 128 MiB、6000 页、32 MiB 提取正文、20000 张卡。
- 详情可查看原页，使用 Windows 系统组件在内存中渲染。应用只暂存最近一个原件，重启后需重新选取。复杂排版需人工核对。命名目的地书签可能无法列出，可手动选页。暂不支持 OCR 和加密文件。
- 顺序阅读按当前笔记的章节或页码顺序前进并跳过隐藏卡。混合阅读每 10 张可选 1～9 篇订阅，默认 3。原件不写入知识库。
- 版本 1～6 的库升级前自动生成 `pre-v7` 快照。PDF 规则与配额随迁移包恢复。使用自选目录请保留 EXE 旁的 `FeedLearn-*.local`。见[恢复说明](docs/03-数据库设计.md)。

## 本地便携包

按 `release` 范围合并验证，记录见 `.tools/verify/20261220-231733-755/`。85 项 Rust 测试通过。桌面测试发现提示遮挡顺读按钮，修复后从桌面回归续跑，28 项无头测试、4 项 Windows 测试、6000 次翻页、33 张截图、500 次 Windows 代理按键及万张卡片更新通过。另在 `.tools/pdf072/` 用合成资料验证 128 MiB 虚拟选择器、6000 页及 20000 卡上限。Windows 视觉测试在选择器返回位置注入合成文件，未手动操作系统文件选择框。

两个包均单独解压，用合成资料核对全新启动、旧库迁移和自选路径重开，检查资源、版本、数据库完整性和原库哈希。测试窗口隐藏时由脚本停止对应进程，未验证手动退出。真实 WebDAV 服务、实体触控板、高 DPI 和干净机器仍需现场验证。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.7.2-windows.zip | 37.93 MiB | 91.01 MiB | 69.36 MiB | `D25CA7934828898D877927358AE8FC751373851C24D0EDEBBFDD4B772FEDD85A` |
| FeedLearn-0.7.2-windows-compact.zip | 11.55 MiB | 22.93 MiB | 22.71 MiB | `CEC73E9120E40EFE3724732EEB91E027385BE132A9DF8C88833786FF86701363` |

精简包为实验性构建。两个包均未签名，未上传。本机缺少 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M8-01](docs/tasks/README.md)，统一设置中心并优化阅读体验。

## 已保留的历史成果

- v0.7.0 首次支持单份文本型 PDF，包含逐页解析、预览和部分更新保护。见 [M7](docs/tasks/M7/README.md) 和 Git 提交 `05344c7`。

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
