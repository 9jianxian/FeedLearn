# FeedLearn 开发进度

**当前版本**　0.5.2 Windows 开发预览，构建号 13。**文档版本**　3.0。**数据库版本**　6。

## v0.5.2 交接

- [M5-03](docs/tasks/M5/README.md) 同一账户普通启动时，旧目录拒绝新建文件可导致 SQLite 在打开 WAL 时报告 `unable to open database file`。本机检查时账户有旧库读写权限，在隔离目录复现了同一错误，未在用户库上注入故障或更改权限。
- Windows 便携版使用 `%LOCALAPPDATA%\io.github.9jianxian.feedlearn\library\`。首次启动在临时目录校验迁移副本，保留原库。后续只用本机库，切回旧程序不会带回新的改动。详见[恢复说明](docs/03-数据库设计.md)。
- 启动失败时显示错误与数据目录，停止阅读和自动刷新。备份面板显示当前路径。[签名脚本](scripts/sign.ps1)默认只核对输入包，正式签名、时间戳和验签尚待发布证书与授权。预览包可能触发 SmartScreen。

## 本地便携包

执行 `verify.ps1 release`，日志见 `.tools/verify/20261220-174519-176/`。61 项 Rust、23 项无头、4 项 Windows 测试通过。连续翻页 6000 次、26 张布局截图、500 次 Windows 代理按键、万张卡片更新通过。人工核对备份与迁移面板，签名前检查通过，错误的包哈希被拒绝。

两个包均单独解压并核对资源和版本，用隔离资料启动，核对数据库完整性、版本 6 和六张示例卡。另在旧目录禁止创建文件时迁移合成数据，核对笔记、收藏和原库哈希。隐藏窗口无可关闭句柄时由脚本停止对应测试进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.5.2-windows.zip | 36.52 MiB | 87.80 MiB | 66.26 MiB | `EFE632A461AEB5DA1AC706276587696DFA381DCD9490B3ACE649A507AA24821E` |
| FeedLearn-0.5.2-windows-compact.zip | 10.71 MiB | 21.34 MiB | 21.24 MiB | `00C45292E248963F14A6C5D20A3DDADA0D6D8896870B2FA383665527AB08094B` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M6-01](docs/tasks/README.md)，先设计 WebDAV 手动备份、凭据存储和失败恢复，不自动同步或覆盖远端。

## 已保留的历史成果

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
