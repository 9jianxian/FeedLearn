# FeedLearn 开发进度

**当前版本**　0.6.0 Windows 开发预览，构建号 15。**文档版本**　3.0。**数据库版本**　6。

## v0.6.0 交接

- [M6-01](docs/tasks/M6/README.md) 在“备份与迁移”中新增手动 WebDAV 备份。版本独立保存，备份和清单均回读核对。下载校验后可预览、另存独立库或确认替换，详见[协议](docs/08-同步协议.md)。
- 仅在用户操作时连接已有的 HTTPS 目录。远端 JSON 未加密，请使用可信的私有目录。可主动保存一组连接到 Windows 凭据管理器。未验证第三方服务互通和大包在低内存设备上的表现。
- 已移除项目开发签名流程。保留旧版本地副本和已有证书，未更改系统信任。原电脑的 Local AppData 写入限制原因仍未确认，升级时请带上 EXE 旁的 `FeedLearn-*.local`，见[恢复说明](docs/03-数据库设计.md)。真实托盘操作和隐藏时到期刷新仍待现场确认。

## 本地便携包

按 release 范围分段验证，日志见 `.tools/verify/20261220-183128-169/` 和 `.tools/verify/060-183407/`。Rust 通过 70 项（含后补的中断用例，重复运行去重），无头 24 项、Windows 4 项通过。连续翻页 6000 次、28 张布局截图、500 次 Windows 代理按键和万张更新通过。另用临时凭据验证保存、读取、地址绑定和删除，在隔离桌面副本模拟远端成功响应，验证下载、取消、重试及另存。

两个包均单独解压并核对资源和版本，用隔离资料启动，核对数据库完整性、版本 6 和六张示例卡。另在旧目录禁止创建文件时迁移合成数据，核对笔记、收藏和原库哈希，再验证已选路径重开。隐藏窗口无可关闭句柄时由脚本停止对应测试进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.6.0-windows.zip | 36.68 MiB | 88.12 MiB | 66.48 MiB | `55CD31D9E197736E41E0B59CC33B8CA8F9FFBA967035AB1C9B78AC462E6F00D1` |
| FeedLearn-0.6.0-windows-compact.zip | 10.83 MiB | 21.57 MiB | 21.38 MiB | `1D207914442C0E01565A3FB505B402986BC3377D77CBC50B3DDA7DC2EDD5A1A5` |

精简包为实验性构建。已确认两个解压副本的 EXE 签名状态均为 `NotSigned`，未上传安装包。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M7-01](docs/tasks/README.md)，先用合成样本验证文本 PDF 导入，扫描件给出明确提示。

## 已保留的历史成果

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
